/**
 * LIGHTFRAME — Composants synchronisés réutilisables par site (`reusable_components`).
 *
 * Un composant sauvegardé stocke un arbre de blocs JSON réutilisable sur plusieurs pages
 * via le bloc `SyncedPart`. Modifier le composant met à jour toutes les instances.
 */
import type { D1Like } from '#lib/db/d1-adapter.js';
import type { Block } from '#lib/types/index.js';

export interface ReusableComponent {
	id: string;
	site_id: string;
	slug: string;
	name: string;
	blocks: Block[];
	created_at: string;
	updated_at: string;
}

interface RawRow {
	id: string;
	site_id: string;
	slug: string;
	name: string;
	content: string;
	created_at: string;
	updated_at: string;
}

export function normalizeComponentSlug(raw: string): string {
	return raw
		.toLowerCase()
		.normalize('NFD')
		.replace(/[\u0300-\u036f]/g, '')
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-+|-+$/g, '')
		.slice(0, 64);
}

function parseRow(row: RawRow): ReusableComponent {
	let blocks: Block[] = [];
	try {
		const parsed = JSON.parse(row.content) as { blocks?: Block[] };
		if (Array.isArray(parsed?.blocks)) blocks = parsed.blocks;
	} catch {
		blocks = [];
	}
	return {
		id: row.id,
		site_id: row.site_id,
		slug: row.slug,
		name: row.name,
		blocks,
		created_at: row.created_at,
		updated_at: row.updated_at
	};
}

export async function listReusableComponents(db: D1Like, siteId: string): Promise<ReusableComponent[]> {
	try {
		const res = await db
			.prepare(
				'SELECT id, site_id, slug, name, content, created_at, updated_at FROM reusable_components WHERE site_id = ? ORDER BY name ASC'
			)
			.bind(siteId)
			.all<RawRow>();
		return (res.results ?? []).map(parseRow);
	} catch {
		return [];
	}
}

export async function listReusableComponentsMap(
	db: D1Like,
	siteId: string
): Promise<Record<string, Block[]>> {
	const list = await listReusableComponents(db, siteId);
	const map: Record<string, Block[]> = {};
	for (const item of list) {
		map[item.slug] = item.blocks;
	}
	return map;
}

export async function upsertReusableComponent(
	db: D1Like,
	siteId: string,
	input: { name: string; slug?: string; blocks: Block[] }
): Promise<ReusableComponent> {
	const name = input.name.trim().slice(0, 80);
	if (!name) throw new Error('Component name is required');
	const slug = normalizeComponentSlug(input.slug || name);
	if (!slug) throw new Error('Component slug is required');

	const now = new Date().toISOString();
	const content = JSON.stringify({ blocks: input.blocks });
	const existing = await db
		.prepare('SELECT id, created_at FROM reusable_components WHERE site_id = ? AND slug = ?')
		.bind(siteId, slug)
		.first<{ id: string; created_at: string }>();

	if (existing) {
		await db
			.prepare(
				'UPDATE reusable_components SET name = ?, content = ?, updated_at = ? WHERE id = ? AND site_id = ?'
			)
			.bind(name, content, now, existing.id, siteId)
			.run();
		return {
			id: existing.id,
			site_id: siteId,
			slug,
			name,
			blocks: input.blocks,
			created_at: existing.created_at,
			updated_at: now
		};
	}

	const id = crypto.randomUUID();
	await db
		.prepare(
			'INSERT INTO reusable_components (id, site_id, slug, name, content, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
		)
		.bind(id, siteId, slug, name, content, now, now)
		.run();
	return {
		id,
		site_id: siteId,
		slug,
		name,
		blocks: input.blocks,
		created_at: now,
		updated_at: now
	};
}

export async function deleteReusableComponent(
	db: D1Like,
	siteId: string,
	componentId: string
): Promise<void> {
	await db
		.prepare('DELETE FROM reusable_components WHERE id = ? AND site_id = ?')
		.bind(componentId, siteId)
		.run();
}
