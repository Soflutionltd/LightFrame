/**
 * Integration-style tests for page draft/publish/revert + media replace
 * against an in-memory D1 (no Cloudflare runtime).
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { createD1DatabaseAdapter } from './d1-adapter';
import { MemoryD1, seedPublishedPage } from './memory-d1';
import { R2StorageAdapter } from './r2-adapter';
import { publicPageContent } from '#lib/utils/page-content.js';

describe('D1 page lifecycle', () => {
  let mem: MemoryD1;
  let db: ReturnType<typeof createD1DatabaseAdapter>;

  beforeEach(() => {
    mem = new MemoryD1();
    db = createD1DatabaseAdapter(mem);
  });

  it('create → edit draft → publish does not expose draft until publish', async () => {
    const page = await db.createPage({
      site_id: 'site-1',
      title: 'About',
      slug: '/about',
      content: { blocks: [{ id: '1', component: 'Text', props: { text: 'v1' } }] as never },
      status: 'draft'
    });

    expect(page.status).toBe('draft');
    expect(page.published_content).toBeNull();
    expect(publicPageContent(page).blocks).toEqual([]);

    await db.updatePage(page.id, {
      content: { blocks: [{ id: '1', component: 'Text', props: { text: 'v2-draft' } }] as never }
    });

    const afterDraft = await db.getPage(page.id);
    expect(afterDraft?.content.blocks[0]).toMatchObject({ props: { text: 'v2-draft' } });
    expect(afterDraft?.published_content).toBeNull();
    expect(publicPageContent(afterDraft!).blocks).toEqual([]);

    const published = await db.publishPage(page.id);
    expect(published.status).toBe('published');
    expect(published.published_content?.blocks[0]).toMatchObject({ props: { text: 'v2-draft' } });
    expect(publicPageContent(published).blocks[0]).toMatchObject({ props: { text: 'v2-draft' } });
  });

  it('publish snapshots previous live into page_versions; revert restores it into the draft only', async () => {
    const id = seedPublishedPage(mem, {
      content: JSON.stringify({ blocks: [{ id: '1', component: 'Text', props: { text: 'live-v1' } }] }),
      published_content: JSON.stringify({
        blocks: [{ id: '1', component: 'Text', props: { text: 'live-v1' } }]
      })
    });

    await db.updatePage(id, {
      content: { blocks: [{ id: '1', component: 'Text', props: { text: 'live-v2' } }] as never }
    });
    await db.publishPage(id);

    const versions = await db.listPageVersions(id);
    expect(versions.length).toBe(1);
    expect(versions[0].content.blocks[0]).toMatchObject({ props: { text: 'live-v1' } });

    const live = await db.getPage(id);
    expect(publicPageContent(live!).blocks[0]).toMatchObject({ props: { text: 'live-v2' } });

    const reverted = await db.revertPage(id);
    expect(reverted.content.blocks[0]).toMatchObject({ props: { text: 'live-v1' } });
    expect(publicPageContent(reverted).blocks[0]).toMatchObject({ props: { text: 'live-v2' } });
    expect(reverted.status).toBe('published');

    await db.publishPage(id);
    const republished = await db.getPage(id);
    expect(publicPageContent(republished!).blocks[0]).toMatchObject({ props: { text: 'live-v1' } });
  });

  it('revert keeps an unpublished draft as a version before replacing it', async () => {
    const id = seedPublishedPage(mem, {
      content: JSON.stringify({ blocks: [{ id: '1', component: 'Text', props: { text: 'v1' } }] }),
      published_content: JSON.stringify({ blocks: [{ id: '1', component: 'Text', props: { text: 'v1' } }] })
    });
    await db.updatePage(id, {
      content: { blocks: [{ id: '1', component: 'Text', props: { text: 'v2' } }] as never }
    });
    await db.publishPage(id);
    await db.updatePage(id, {
      content: { blocks: [{ id: '1', component: 'Text', props: { text: 'work in progress' } }] as never }
    });

    const [published] = await db.listPageVersions(id);
    await db.revertPage(id, published.id);

    const versions = await db.listPageVersions(id);
    const kept = versions.find((v) => v.version_name?.startsWith('pre-restore-'));
    expect(kept?.content.blocks[0]).toMatchObject({ props: { text: 'work in progress' } });
  });

  it('does not keep the draft again when it only differs from the live content by key order', async () => {
    const id = seedPublishedPage(mem, {
      content: '{"blocks":[{"component":"Text","id":"1","props":{"text":"v1"}}]}',
      published_content: '{ "blocks": [{ "id": "1", "component": "Text", "props": { "text": "v1" } }] }'
    });
    mem.page_versions.set('older', {
      id: 'older',
      page_id: id,
      content: JSON.stringify({ blocks: [{ id: '1', component: 'Text', props: { text: 'v0' } }] }),
      version_name: 'publish-older',
      created_by: null,
      created_at: '2020-01-01T00:00:00.000Z'
    });

    await db.revertPage(id, 'older');

    const versions = await db.listPageVersions(id);
    expect(versions.some((v) => v.version_name?.startsWith('pre-restore-'))).toBe(false);
  });

  it('keeps only the 50 most recent versions of a page', async () => {
    const id = seedPublishedPage(mem, {
      content: JSON.stringify({ blocks: [] }),
      published_content: JSON.stringify({ blocks: [] })
    });
    for (let n = 0; n < 53; n++) {
      mem.page_versions.set(`old-${n}`, {
        id: `old-${n}`,
        page_id: id,
        content: JSON.stringify({ blocks: [] }),
        version_name: null,
        created_by: null,
        created_at: new Date(Date.UTC(2026, 0, 1, 0, n)).toISOString()
      });
    }
    await db.updatePage(id, {
      content: { blocks: [{ id: '1', component: 'Text', props: { text: 'new' } }] as never }
    });
    await db.publishPage(id);

    const versions = await db.listPageVersions(id);
    expect(versions.length).toBe(50);
    expect(versions.some((v) => v.id === 'old-0')).toBe(false);
    expect(versions.some((v) => v.id === 'old-52')).toBe(true);
  });

  it('draft edits after publish do not change public content', async () => {
    const page = await db.createPage({
      site_id: 'site-1',
      title: 'Home',
      slug: '/',
      content: { blocks: [{ id: '1', component: 'Text', props: { text: 'live' } }] as never },
      status: 'published'
    });

    await db.updatePage(page.id, {
      content: { blocks: [{ id: '1', component: 'Text', props: { text: 'secret-draft' } }] as never }
    });

    const again = await db.getPage(page.id);
    expect(again?.content.blocks[0]).toMatchObject({ props: { text: 'secret-draft' } });
    expect(publicPageContent(again!).blocks[0]).toMatchObject({ props: { text: 'live' } });
  });
});

describe('R2 media replace', () => {
  it('keeps id and url while updating binary metadata', async () => {
    const mem = new MemoryD1();
    const puts: Array<{ key: string; size: number }> = [];
    const r2 = {
      put: async (key: string, body: ArrayBuffer) => {
        puts.push({ key, size: body.byteLength });
      },
      delete: async () => {},
      list: async () => ({ objects: [] })
    };

    const storage = new R2StorageAdapter(r2, mem, '/r2');
    const uploaded = await storage.upload(
      'site-1',
      new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])], 'a.png', { type: 'image/png' })
    );

    const replaced = await storage.replace(
      uploaded.id,
      new File([new Uint8Array([0xff, 0xd8, 0xff, 0xe0])], 'b.jpg', { type: 'image/jpeg' })
    );

    expect(replaced.id).toBe(uploaded.id);
    expect(replaced.url).toBe(uploaded.url);
    expect(replaced.filename).toBe(uploaded.filename);
    expect(replaced.original_name).toBe('b.jpg');
    expect(replaced.type).toBe('image/jpeg');
    expect(replaced.size).toBe(4);
    expect(puts.length).toBe(2);
    expect(puts[0].key).toBe(puts[1].key);
  });

  it('enregistre les tailles réduites d’une image, puis les supprime avec elle', async () => {
    const stored = new Set<string>();
    const r2 = {
      put: async (key: string) => void stored.add(key),
      delete: async (keys: string | string[]) => {
        for (const key of Array.isArray(keys) ? keys : [keys]) stored.delete(key);
      },
      list: async () => ({ objects: [] })
    };
    const webp = () =>
      new File([new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50])], 'a.webp', { type: 'image/webp' });
    const storage = new R2StorageAdapter(r2, new MemoryD1(), '/r2');
    const uploaded = await storage.upload('site-1', webp());

    const sized = await storage.setVariants('site-1', uploaded.id, {
      width: 1800,
      height: 1200,
      variants: [
        { width: 800, file: webp() },
        { width: 400, file: webp() }
      ]
    });
    const base = uploaded.filename.replace(/\.webp$/, '');
    expect(sized?.dimensions).toEqual({ width: 1800, height: 1200, ladder: 2 });
    expect(sized?.variants?.map((variant) => variant.width)).toEqual([400, 800]);
    expect(sized?.variants?.[0].url.startsWith(`/r2/${base}.w400.`)).toBe(true);
    expect(sized?.variants?.[0].url.endsWith('.webp')).toBe(true);
    expect(stored.size).toBe(3);

    // Refaire les tailles donne de nouvelles adresses (cache d'un an) et retire les anciennes.
    const again = await storage.setVariants('site-1', uploaded.id, { width: 1800, height: 1200, variants: [{ width: 400, file: webp() }] });
    expect(again?.variants?.[0].url).not.toBe(sized?.variants?.[0].url);
    expect(stored.size).toBe(2);

    // Un fichier refusé parmi les tailles : rien n'est écrit, les tailles en place restent.
    const text = new File([new TextEncoder().encode('<html></html>')], 'x.webp', { type: 'image/webp' });
    await expect(
      storage.setVariants('site-1', uploaded.id, { width: 1800, height: 1200, variants: [{ width: 400, file: webp() }, { width: 800, file: text }] })
    ).rejects.toMatchObject({ status: 415 });
    expect(stored.size).toBe(2);
    expect((await storage.list('site-1'))[0].variants).toEqual(again?.variants);

    // Un autre site ne peut pas écrire sur ce média.
    expect(await storage.setVariants('site-2', uploaded.id, { width: 1800, height: 1200, variants: [] })).toBeNull();
    // Largeur hors liste, ou pas plus étroite que l'original : refus.
    await expect(
      storage.setVariants('site-1', uploaded.id, { width: 1800, height: 1200, variants: [{ width: 500, file: webp() }] })
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      storage.setVariants('site-1', uploaded.id, { width: 400, height: 300, variants: [{ width: 400, file: webp() }] })
    ).rejects.toMatchObject({ status: 400 });

    // Remplacer l'image retire ses tailles réduites : elles montraient l'ancienne.
    const replaced = await storage.replace(uploaded.id, webp());
    expect(replaced.variants).toBeNull();
    expect([...stored]).toEqual([uploaded.filename]);

    await storage.setVariants('site-1', uploaded.id, { width: 1800, height: 1200, variants: [{ width: 400, file: webp() }] });
    await storage.delete(uploaded.id, uploaded.filename);
    expect(stored.size).toBe(0);
  });

  it('refuse un fichier dont le contenu n’est pas un média, même annoncé comme image', async () => {
    const puts: string[] = [];
    const r2 = { put: async (key: string) => void puts.push(key), delete: async () => {}, list: async () => ({ objects: [] }) };
    const storage = new R2StorageAdapter(r2, new MemoryD1(), '/r2');
    const html = new File(['<!doctype html><script>fetch("/api/keys")</script>'], 'photo.png', { type: 'image/png' });

    await expect(storage.upload('site-1', html)).rejects.toMatchObject({ status: 415 });
    expect(puts).toEqual([]);
  });

  it('enregistre le type lu dans le fichier, pas celui annoncé', async () => {
    const storage = new R2StorageAdapter(
      { put: async () => {}, delete: async () => {}, list: async () => ({ objects: [] }) },
      new MemoryD1(),
      '/r2'
    );
    const svg = new File(['<svg xmlns="http://www.w3.org/2000/svg"/>'], 'logo.html', { type: 'text/html' });

    const record = await storage.upload('site-1', svg);
    expect(record.type).toBe('image/svg+xml');
    expect(record.filename).toMatch(/^site-1\/[0-9a-f-]+\.svg$/);
  });
});
