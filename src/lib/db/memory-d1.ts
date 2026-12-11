/**
 * Minimal in-memory D1 for integration tests (no Cloudflare runtime).
 */

import type { D1Like } from './d1-adapter';

type Row = Record<string, unknown>;
type Statement = ReturnType<D1Like['prepare']>;

function nowIso() {
  return new Date().toISOString();
}

export class MemoryD1 {
  pages = new Map<string, Row>();
  page_versions = new Map<string, Row>();
  media = new Map<string, Row>();

  prepare(sql: string): Statement {
    const q = sql.replace(/\s+/g, ' ').trim();
    const self = this;

    const statement = (values: unknown[]): Statement => ({
      bind(...next: unknown[]) {
        return statement(next);
      },
      async first<T = Row>(): Promise<T | null> {
        return self.first(q, values) as T | null;
      },
      async all<T = Row>(): Promise<{ results?: T[] }> {
        return { results: self.all(q, values) as T[] };
      },
      async run(): Promise<unknown> {
        self.run(q, values);
        return { success: true };
      }
    });

    return statement([]);
  }

  private first(q: string, values: unknown[]): Row | null {
    const rows = this.all(q, values);
    return rows[0] ?? null;
  }

  private all(q: string, values: unknown[]): Row[] {
    if (q.startsWith('SELECT * FROM pages WHERE id = ?')) {
      const row = this.pages.get(values[0] as string);
      return row ? [row] : [];
    }
    if (
      q.startsWith('SELECT * FROM pages WHERE site_id = ? ORDER BY') ||
      q.startsWith('SELECT id, site_id, title, slug, seo, is_homepage')
    ) {
      return [...this.pages.values()]
        .filter((p) => p.site_id === values[0])
        .sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)));
    }
    if (q.startsWith('SELECT published_content FROM pages WHERE id = ?')) {
      const row = this.pages.get(values[0] as string);
      return row ? [{ published_content: row.published_content }] : [];
    }
    if (q.startsWith('SELECT id, slug, is_homepage, parent_id, status FROM pages WHERE site_id = ?')) {
      return [...this.pages.values()].filter((r) => r.site_id === values[0]);
    }
    if (q.startsWith('SELECT id FROM pages WHERE parent_id = ?')) {
      return [...this.pages.values()].filter((r) => r.parent_id === values[0]);
    }
    if (q.startsWith('SELECT * FROM page_versions WHERE page_id = ?')) {
      return [...this.page_versions.values()]
        .filter((v) => v.page_id === values[0])
        .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
    }
    if (q.startsWith('SELECT * FROM media WHERE id = ?')) {
      const row = this.media.get(values[0] as string);
      return row ? [row] : [];
    }
    if (q.startsWith('SELECT * FROM media WHERE site_id = ?')) {
      return [...this.media.values()].filter((m) => m.site_id === values[0]);
    }
    return [];
  }

  private run(q: string, values: unknown[]) {
    if (q.startsWith('INSERT INTO pages')) {
      // id, site_id, title, slug, content, published_content, seo, is_homepage, parent_id, status, created_at, updated_at
      const [
        id,
        site_id,
        title,
        slug,
        content,
        published_content,
        seo,
        is_homepage,
        parent_id,
        status,
        created_at,
        updated_at
      ] = values;
      this.pages.set(id as string, {
        id,
        site_id,
        title,
        slug,
        content,
        published_content,
        seo,
        is_homepage,
        parent_id,
        status,
        created_at,
        updated_at
      });
      return;
    }
    if (q.startsWith('UPDATE pages SET')) {
      // Parse SET cols — avoid matching "content" inside "published_content"
      const setPart = q.slice(q.indexOf('SET ') + 4, q.indexOf(' WHERE'));
      const cols = setPart.split(', ').map((c) => c.replace(/ = \?$/, '').replace(/ = 'published'/, '').trim()).filter(Boolean);
      const id = values[values.length - 1] as string;
      const row = this.pages.get(id);
      if (!row) return;

      let vi = 0;
      for (const raw of setPart.split(', ')) {
        const col = raw.split(' = ')[0].trim();
        const rhs = raw.split(' = ').slice(1).join(' = ').trim();
        if (rhs === '?') {
          row[col] = values[vi++];
        } else if (rhs.startsWith("'") && rhs.endsWith("'")) {
          row[col] = rhs.slice(1, -1);
        }
      }
      return;
    }
    if (q.startsWith('INSERT INTO page_versions')) {
      const [id, page_id, content, version_name, created_by, created_at] = values;
      this.page_versions.set(id as string, {
        id,
        page_id,
        content,
        version_name,
        created_by,
        created_at
      });
      return;
    }
    if (q.startsWith('DELETE FROM page_versions WHERE page_id = ? AND id NOT IN')) {
      const [pageId, , keep] = values;
      const kept = new Set(
        [...this.page_versions.values()]
          .filter((r) => r.page_id === pageId)
          .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))
          .slice(0, Number(keep))
          .map((r) => r.id)
      );
      for (const [id, row] of this.page_versions) {
        if (row.page_id === pageId && !kept.has(id)) this.page_versions.delete(id);
      }
      return;
    }
    if (q.startsWith('DELETE FROM page_versions WHERE page_id = ?')) {
      for (const [id, row] of this.page_versions) {
        if (row.page_id === values[0]) this.page_versions.delete(id);
      }
      return;
    }
    if (q.startsWith('DELETE FROM pages WHERE id = ?')) {
      this.pages.delete(values[0] as string);
      return;
    }
    if (q.startsWith('INSERT INTO media')) {
      const [id, site_id, filename, original_name, url, type, size, alt_text, created_at] = values;
      this.media.set(id as string, {
        id,
        site_id,
        filename,
        original_name,
        url,
        type,
        size,
        alt_text,
        created_at,
        dimensions: null,
        variants: null
      });
      return;
    }
    if (q.startsWith('UPDATE media SET dimensions')) {
      const [dimensions, variants, id] = values;
      const row = this.media.get(id as string);
      if (!row) return;
      row.dimensions = dimensions;
      row.variants = variants;
      return;
    }
    if (q.startsWith('UPDATE media SET original_name')) {
      const [original_name, type, size, id] = values;
      const row = this.media.get(id as string);
      if (!row) return;
      row.original_name = original_name;
      row.type = type;
      row.size = size;
      row.dimensions = null;
      row.variants = null;
      return;
    }
    if (q.startsWith('UPDATE media SET alt_text')) {
      const [alt_text, id] = values;
      const row = this.media.get(id as string);
      if (row) row.alt_text = alt_text;
      return;
    }
    if (q.startsWith('DELETE FROM media WHERE id = ?')) {
      this.media.delete(values[0] as string);
    }
  }

}

export function seedPublishedPage(db: MemoryD1, overrides: Partial<Row> = {}) {
  const id = (overrides.id as string) || crypto.randomUUID();
  const content = (overrides.content as string) || JSON.stringify({ blocks: [{ id: 'b1', component: 'Heading', props: { text: 'Hello' } }] });
  const ts = nowIso();
  db.pages.set(id, {
    id,
    site_id: overrides.site_id ?? 'site-1',
    title: overrides.title ?? 'Home',
    slug: overrides.slug ?? '/',
    content,
    published_content: overrides.published_content ?? content,
    seo: '{}',
    is_homepage: 1,
    status: 'published',
    created_at: ts,
    updated_at: ts,
    ...overrides
  });
  return id;
}
