/**
 * LIGHTFRAME - Cloudflare R2 Storage Adapter
 * Media storage at the edge with CDN, zero egress fees
 */

import { error } from '@sveltejs/kit';
import type { StorageAdapter, MediaItemRecord, MediaVariantsInput } from './types';
import { detectMediaType, type MediaType } from './media-type';
import { parseImageMeta, variantKey, VARIANT_LADDER, VARIANT_WIDTHS } from '#lib/utils/responsive-image.js';
import { scheduleMediaCachePurge } from '#lib/server/media-cache.js';
import { m } from '#lib/paraglide/messages.js';

function verifiedMediaType(buffer: ArrayBuffer): MediaType {
  const detected = detectMediaType(new Uint8Array(buffer, 0, Math.min(buffer.byteLength, 4096)));
  if (!detected) {
    throw error(415, m.media_err_refused());
  }
  return detected;
}

type MediaRow = Omit<MediaItemRecord, 'dimensions' | 'variants'> & { dimensions?: unknown; variants?: unknown };

/** Ligne de la base (texte JSON) rendue en objet : dimensions et tailles réduites lisibles. */
function recordOf(row: MediaRow): MediaItemRecord {
  const meta = parseImageMeta(row.dimensions, row.variants);
  return {
    ...row,
    dimensions: meta ? { width: meta.width, height: meta.height, ...(meta.ladder ? { ladder: meta.ladder } : {}) } : null,
    variants: meta?.variants ?? null
  };
}

const VARIANT_TYPES = new Set(['image/avif', 'image/webp']);
const MAX_EDGE = 20_000;

function validDimension(value: number): boolean {
  return Number.isInteger(value) && value > 0 && value <= MAX_EDGE;
}

export class R2StorageAdapter implements StorageAdapter {
  readonly name = 'r2';
  private r2: any; // R2Bucket binding
  private db: any; // D1 or metadata store for file records
  private publicUrl: string;

  constructor(r2Binding: any, metadataDb: any, publicUrl: string) {
    this.r2 = r2Binding;
    this.db = metadataDb;
    this.publicUrl = publicUrl;
  }

  async upload(siteId: string, file: File): Promise<MediaItemRecord> {
    const arrayBuffer = await file.arrayBuffer();
    const { type, ext } = verifiedMediaType(arrayBuffer);
    const key = `${siteId}/${crypto.randomUUID()}.${ext}`;

    // Upload to R2
    await this.r2.put(key, arrayBuffer, {
      httpMetadata: {
        contentType: type,
        cacheControl: 'public, max-age=31536000, immutable'
      },
      customMetadata: {
        originalName: file.name,
        siteId
      }
    });

    const url = `${this.publicUrl}/${key}`;

    // Save metadata to D1/database
    const record: MediaItemRecord = {
      id: crypto.randomUUID(),
      site_id: siteId,
      filename: key,
      original_name: file.name,
      url,
      type,
      size: file.size,
      dimensions: null,
      alt_text: '',
      created_at: new Date().toISOString()
    };

    if (this.db) {
      await this.db.prepare(`
        INSERT INTO media (id, site_id, filename, original_name, url, type, size, alt_text, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).bind(
        record.id, siteId, key, file.name, url, type, file.size, '', record.created_at
      ).run();
    }

    return record;
  }

  async list(siteId: string): Promise<MediaItemRecord[]> {
    if (this.db) {
      const { results } = await this.db.prepare(
        'SELECT * FROM media WHERE site_id = ? ORDER BY created_at DESC'
      ).bind(siteId).all();
      return ((results || []) as MediaRow[]).map(recordOf);
    }

    // Fallback: list from R2 directly (no metadata)
    const listed = await this.r2.list({ prefix: `${siteId}/` });
    return (listed.objects || []).map((obj: any) => ({
      id: obj.key,
      site_id: siteId,
      filename: obj.key,
      original_name: obj.customMetadata?.originalName || obj.key.split('/').pop(),
      url: `${this.publicUrl}/${obj.key}`,
      type: obj.httpMetadata?.contentType || 'application/octet-stream',
      size: obj.size,
      dimensions: null,
      alt_text: '',
      created_at: obj.uploaded?.toISOString() || ''
    }));
  }

  /** Clés R2 des tailles réduites d'un média, relues depuis la base. */
  private async variantKeys(id: string): Promise<string[]> {
    if (!this.db) return [];
    const row = (await this.db.prepare('SELECT * FROM media WHERE id = ?').bind(id).first()) as MediaRow | null;
    if (!row) return [];
    const prefix = `${this.publicUrl}/`;
    // Seules les clés du dossier du site sont supprimables, quoi que dise la base.
    return (recordOf(row).variants ?? [])
      .filter((variant) => variant.url.startsWith(prefix))
      .map((variant) => variant.url.slice(prefix.length))
      .filter((key) => key.startsWith(`${row.site_id}/`));
  }

  async delete(id: string, filename: string): Promise<void> {
    const variants = await this.variantKeys(id);
    await this.r2.delete(filename);
    if (variants.length) await this.r2.delete(variants);

    if (this.db) {
      await this.db.prepare('DELETE FROM media WHERE id = ?').bind(id).run();
    }
    scheduleMediaCachePurge([filename, ...variants]);
  }

  async updateAlt(id: string, altText: string): Promise<void> {
    if (this.db) {
      await this.db.prepare('UPDATE media SET alt_text = ? WHERE id = ?').bind(altText, id).run();
    }
  }

  async replace(id: string, file: File): Promise<MediaItemRecord> {
    if (!this.db) throw new Error('Media metadata store required for replace');

    const existing = await this.db
      .prepare('SELECT * FROM media WHERE id = ?')
      .bind(id)
      .first() as MediaItemRecord | null;
    if (!existing) throw new Error('Media not found');

    const key = existing.filename;
    const arrayBuffer = await file.arrayBuffer();
    const { type } = verifiedMediaType(arrayBuffer);
    // Les tailles réduites montraient l'ancienne image : elles partent avec elle.
    const staleVariants = await this.variantKeys(id);
    await this.r2.put(key, arrayBuffer, {
      httpMetadata: {
        contentType: type,
        cacheControl: 'public, max-age=31536000'
      },
      customMetadata: {
        originalName: file.name,
        siteId: existing.site_id
      }
    });

    await this.db
      .prepare(
        `UPDATE media SET original_name = ?, type = ?, size = ?, dimensions = NULL, variants = NULL WHERE id = ?`
      )
      .bind(file.name, type, file.size, id)
      .run();
    if (staleVariants.length) await this.r2.delete(staleVariants);
    scheduleMediaCachePurge([key, ...staleVariants]);

    return {
      ...existing,
      original_name: file.name,
      type,
      size: file.size,
      dimensions: null,
      variants: null
    };
  }

  async setVariants(siteId: string, id: string, input: MediaVariantsInput): Promise<MediaItemRecord | null> {
    if (!this.db) throw new Error('Media metadata store required for variants');
    if (!validDimension(input.width) || !validDimension(input.height)) throw error(400, m.media_err_variants());
    const allowed = new Set<number>(VARIANT_WIDTHS);
    const widths = new Set<number>();
    for (const variant of input.variants) {
      if (!allowed.has(variant.width) || variant.width >= input.width || widths.has(variant.width)) {
        throw error(400, m.media_err_variants());
      }
      widths.add(variant.width);
    }

    const row = (await this.db.prepare('SELECT * FROM media WHERE id = ?').bind(id).first()) as MediaRow | null;
    if (!row || row.site_id !== siteId) return null;
    if (!row.type.startsWith('image/')) throw error(400, m.media_err_variants());

    // Tout est vérifié avant la première écriture : un fichier refusé ne laisse rien derrière lui.
    const files: Array<{ width: number; buffer: ArrayBuffer; type: string; ext: string }> = [];
    for (const variant of [...input.variants].sort((a, b) => a.width - b.width)) {
      const buffer = await variant.file.arrayBuffer();
      const { type, ext } = verifiedMediaType(buffer);
      if (!VARIANT_TYPES.has(type)) throw error(415, m.media_err_variants());
      files.push({ width: variant.width, buffer, type, ext });
    }

    const stale = await this.variantKeys(id);
    const stamp = crypto.randomUUID().slice(0, 8);
    const stored: Array<{ width: number; url: string }> = [];
    const written: string[] = [];
    const dimensions = { width: input.width, height: input.height, ladder: VARIANT_LADDER };
    try {
      for (const file of files) {
        const key = variantKey(row.filename, file.width, stamp, file.ext);
        await this.r2.put(key, file.buffer, {
          httpMetadata: { contentType: file.type, cacheControl: 'public, max-age=31536000, immutable' },
          customMetadata: { siteId, variantOf: row.filename }
        });
        written.push(key);
        stored.push({ width: file.width, url: `${this.publicUrl}/${key}` });
      }
      await this.db
        .prepare('UPDATE media SET dimensions = ?, variants = ? WHERE id = ?')
        .bind(JSON.stringify(dimensions), JSON.stringify(stored), id)
        .run();
    } catch (cause) {
      // Écriture interrompue : les fichiers déjà posés ne sont cités nulle part, on les retire.
      if (written.length) await this.r2.delete(written);
      throw cause;
    }
    // Les anciennes tailles ne sont plus citées nulle part.
    if (stale.length) {
      await this.r2.delete(stale);
      scheduleMediaCachePurge(stale);
    }
    return { ...recordOf(row), dimensions, variants: stored };
  }

  getPublicUrl(filename: string): string {
    return `${this.publicUrl}/${filename}`;
  }
}
