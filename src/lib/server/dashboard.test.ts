import { describe, expect, it } from 'vitest';
import { recentActivity, siteHealth } from './dashboard';
import { memoryD1 } from '../../test/memory-d1';
import type { Page } from '#lib/types/index.js';
import type { Post } from '#lib/supabase/posts.js';
import type { SiteDomain } from '#lib/types/domains.js';

const NOW = new Date('2026-10-31T10:00:00Z');

function seed() {
	return memoryD1(['0001_init.sql', '0012_seo.sql', '0014_speed_audits.sql', '0015_security.sql', '0016_domains.sql']);
}

function page(slug: string, overrides: Partial<Page> = {}): Page {
	return {
		id: `page-${slug}`,
		site_id: 's1',
		title: slug,
		slug,
		content: { blocks: [] },
		seo: {},
		is_homepage: false,
		status: 'published',
		created_at: '2026-10-01T00:00:00Z',
		updated_at: '2026-10-01T00:00:00Z',
		...overrides
	} as Page;
}

function post(id: string, updatedAt: string): Post {
	return { id, site_id: 's1', title: id, slug: id, status: 'draft', updated_at: updatedAt } as Post;
}

const outOfFleet = async () => ({ installed: '1.4.0', inFleet: false, latest: null });
const fromTable = (db: ReturnType<typeof seed>) => async () => {
	const row = db.raw.prepare('SELECT hostname, phase, watch FROM site_domains WHERE site_id = ?').get('s1') as
		| { hostname: string; phase: SiteDomain['phase']; watch: string }
		| undefined;
	return row ? ({ hostname: row.hostname, phase: row.phase, watch: JSON.parse(row.watch) } as SiteDomain) : null;
};

describe('santé du site', () => {
	it('ne montre à un éditeur que la vitesse et les adresses introuvables', async () => {
		const db = seed();
		const checks = await siteHealth({ content: db, security: db, siteId: 's1', role: 'editor', pages: [], artworks: [], now: NOW, readDomain: fromTable(db), readRelease: outOfFleet });
		expect(checks.map((check) => [check.id, check.status])).toEqual([
			['speed', 'unknown'],
			['notFound', 'ok']
		]);
	});

	it('note la vitesse de l’accueil et ne compte pas une adresse devenue une vraie page', async () => {
		const db = seed();
		db.raw
			.prepare("INSERT INTO speed_audits (id, site_id, path, strategy, performance, created_at) VALUES (?, 's1', '/', 'mobile', ?, ?)")
			.run('a1', 95, '2026-10-20T08:00:00Z');
		db.raw
			.prepare("INSERT INTO speed_audits (id, site_id, path, strategy, performance, created_at) VALUES (?, 's1', '/', 'mobile', ?, ?)")
			.run('a2', 72, '2026-10-30T08:00:00Z');
		const seen = '2026-10-30T09:00:00Z';
		const insert = db.raw.prepare(
			"INSERT INTO not_found_paths (site_id, path, hits, first_seen_at, last_seen_at) VALUES ('s1', ?, ?, ?, ?)"
		);
		insert.run('/ancienne-expo', 5, seen, seen);
		insert.run('/contact', 2, seen, seen);

		const checks = await siteHealth({
			content: db,
			security: null,
			siteId: 's1',
			role: 'editor',
			pages: [page('contact')],
			artworks: [],
			now: NOW,
			readDomain: fromTable(db),
			readRelease: outOfFleet
		});
		expect(checks[0]).toMatchObject({ status: 'warning', detail: 'Accueil sur mobile : 72/100, le 30 octobre 2026.' });
		expect(checks[1]).toMatchObject({ status: 'warning', detail: '1 adresse sans page (5 visites) : redirigez-la.' });
	});

	it('signale au propriétaire un domaine qui ne répond plus, un problème de sécurité grave et une instance hors flotte', async () => {
		const db = seed();
		db.raw
			.prepare(
				"INSERT INTO site_domains (site_id, hostname, method, phase, watch, created_at, updated_at) VALUES ('s1', 'galerie-exemple.fr', 'nameservers', 'live', ?, ?, ?)"
			)
			.run(JSON.stringify({ failures: 3 }), '2026-10-01T00:00:00Z', '2026-10-01T00:00:00Z');
		db.raw
			.prepare("INSERT INTO security_scans (id, site_id, source, findings, created_at) VALUES ('sc1', 's1', 'schedule', ?, ?)")
			.run(JSON.stringify([{ key: 'k', level: 'critical', title: 't', detail: 'd' }]), '2026-10-31T06:00:00Z');

		const checks = await siteHealth({ content: db, security: db, siteId: 's1', role: 'owner', pages: [], artworks: [], now: NOW, readDomain: fromTable(db), readRelease: outOfFleet });
		expect(Object.fromEntries(checks.map((check) => [check.id, check.status]))).toEqual({
			speed: 'unknown',
			security: 'error',
			notFound: 'ok',
			domain: 'error',
			updates: 'unknown'
		});
		expect(checks.find((check) => check.id === 'domain')?.detail).toBe('galerie-exemple.fr ne répond plus (3 contrôles d’affilée).');
	});

	it('prévient avant l’expiration du domaine', async () => {
		const db = seed();
		db.raw
			.prepare(
				"INSERT INTO site_domains (site_id, hostname, method, phase, watch, created_at, updated_at) VALUES ('s1', 'galerie-exemple.fr', 'nameservers', 'live', ?, ?, ?)"
			)
			.run(JSON.stringify({ expiresAt: '2026-11-15T00:00:00Z' }), '2026-10-01T00:00:00Z', '2026-10-01T00:00:00Z');
		const checks = await siteHealth({ content: db, security: null, siteId: 's1', role: 'owner', pages: [], artworks: [], now: NOW, readDomain: fromTable(db), readRelease: outOfFleet });
		expect(checks.find((check) => check.id === 'domain')).toMatchObject({
			status: 'warning',
			detail: 'galerie-exemple.fr expire le 15 novembre 2026 : renouvelez-le.'
		});
	});
});

describe('activité récente', () => {
	it('mêle pages et articles, du plus récent au plus ancien, sans les modèles', () => {
		const items = recentActivity(
			[page('accueil', { updated_at: '2026-10-29T00:00:00Z' }), page('_templates/post', { updated_at: '2026-10-31T00:00:00Z' })],
			[post('vernissage', '2026-10-30T00:00:00Z'), post('ancien', '2026-09-01T00:00:00Z')]
		);
		expect(items.map((item) => `${item.kind}:${item.id}`)).toEqual(['post:vernissage', 'page:page-accueil', 'post:ancien']);
	});
});
