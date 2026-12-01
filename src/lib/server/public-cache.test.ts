import { describe, expect, it, vi } from 'vitest';
import {
	CACHE_TAG,
	cacheKey,
	changesPublicContent,
	forCache,
	forVisitor,
	isCacheableRequest,
	publicCacheConfig,
	purgePublicCache
} from './public-cache.js';

const request = (url: string, init: { method?: string; headers?: Record<string, string> } = {}) =>
	new Request(url, { method: init.method ?? 'GET', headers: { accept: 'text/html', ...init.headers } });

describe('publicCacheConfig', () => {
	it('reste inactif sans zone ou sans jeton de purge', () => {
		expect(publicCacheConfig({})).toBeNull();
		expect(publicCacheConfig({ CF_ZONE_ID: 'zone' })).toBeNull();
		expect(publicCacheConfig({ CF_PURGE_TOKEN: 'jeton' })).toBeNull();
		expect(publicCacheConfig({ CF_ZONE_ID: ' zone ', CF_PURGE_TOKEN: 'jeton' })).toEqual({ zoneId: 'zone', token: 'jeton' });
	});
});

describe('isCacheableRequest', () => {
	const check = (url: string, init?: Parameters<typeof request>[1]) => isCacheableRequest(request(url, init), new URL(url));

	it('accepte la page HTML d’un visiteur', () => {
		expect(check('https://site.example/a-propos')).toBe(true);
	});

	it('refuse un membre connecté, quel que soit le préfixe du cookie', () => {
		expect(check('https://site.example/', { headers: { cookie: 'better-auth.session_token=abc' } })).toBe(false);
		expect(check('https://site.example/', { headers: { cookie: 'a=1; __Secure-better-auth.session_token=abc' } })).toBe(false);
	});

	it('refuse le destinataire d’un lien d’aperçu partagé', () => {
		expect(check('https://site.example/', { headers: { cookie: 'lf_preview=jeton' } })).toBe(false);
	});

	it('refuse tout paramètre d’adresse (aperçu, édition, recherche)', () => {
		expect(check('https://site.example/?lf-preview=jeton')).toBe(false);
		expect(check('https://site.example/search?q=peinture')).toBe(false);
	});

	it('refuse ce qui n’est pas une lecture de page', () => {
		expect(check('https://site.example/', { method: 'POST' })).toBe(false);
		expect(check('https://site.example/', { headers: { accept: 'application/json' } })).toBe(false);
	});
});

describe('clé et copies', () => {
	it('la clé dépend de l’adresse et de la version du build', () => {
		const url = new URL('https://site.example/blog');
		expect(cacheKey(url, '1').url).not.toBe(cacheKey(url, '2').url);
		expect(cacheKey(url, '1').url).not.toBe(cacheKey(new URL('https://autre.example/blog'), '1').url);
	});

	it('la copie rangée porte l’étiquette de purge et une durée bornée', () => {
		const stored = forCache(new Response('page', { headers: { 'content-type': 'text/html' } }));
		expect(stored.headers.get('cache-tag')).toBe(CACHE_TAG);
		expect(stored.headers.get('cache-control')).toBe('public, s-maxage=300');
	});

	it('la copie envoyée au visiteur n’est jamais gardée par son navigateur', () => {
		const sent = forVisitor(forCache(new Response('page')), 'HIT');
		expect(sent.headers.get('cache-control')).toBe('public, max-age=0, must-revalidate');
		expect(sent.headers.get('x-lf-cache')).toBe('HIT');
		expect(sent.headers.has('cache-tag')).toBe(false);
	});
});

describe('changesPublicContent', () => {
	it('ignore les lectures et les tables sans rendu public', () => {
		expect(changesPublicContent('SELECT * FROM pages WHERE id = ?')).toBe(false);
		expect(changesPublicContent('INSERT INTO analytics_events (id) VALUES (?)')).toBe(false);
		expect(changesPublicContent('UPDATE user SET locale = ? WHERE id = ?')).toBe(false);
	});

	it('ignore l’enregistrement d’un brouillon de page ou d’article', () => {
		expect(changesPublicContent('UPDATE pages SET content = ?, updated_at = ?, revision = revision + 1 WHERE id = ?')).toBe(false);
		expect(changesPublicContent("UPDATE pages SET content = ?, updated_at = ?, unpublished_editors = ?, draft_editors = '[]', revision = revision + 1 WHERE id = ?")).toBe(false);
		expect(changesPublicContent('UPDATE posts SET draft = ?1, revision = revision + 1 WHERE id = ?2 AND revision = ?3')).toBe(false);
		expect(changesPublicContent('UPDATE pages SET publish_at = ?1, publish_by = ?2 WHERE id = ?3')).toBe(false);
	});

	it('ignore les compteurs de redirection et le suivi technique du domaine', () => {
		expect(changesPublicContent('UPDATE redirects SET hits = hits + 1, last_hit_at = ? WHERE id = ?')).toBe(false);
		expect(changesPublicContent('UPDATE site_domains SET watch = ?, last_error = ?, checked_at = ? WHERE site_id = ?')).toBe(false);
		expect(changesPublicContent('UPDATE redirects SET to_path = ? WHERE site_id = ? AND to_path = ?')).toBe(true);
		expect(changesPublicContent("UPDATE site_domains SET phase = 'live' WHERE site_id = ?")).toBe(true);
	});

	it('repère une publication, une dépublication et un changement d’adresse', () => {
		expect(changesPublicContent("UPDATE pages SET published_content = ?, status = 'published', updated_at = ? WHERE id = ?")).toBe(true);
		expect(changesPublicContent("UPDATE pages SET status = 'draft', updated_at = ? WHERE id = ?")).toBe(true);
		expect(changesPublicContent('UPDATE pages SET slug = ?, updated_at = ? WHERE id = ?')).toBe(true);
		expect(changesPublicContent('UPDATE posts SET title = ?, status = ? WHERE id = ?')).toBe(true);
	});

	it('repère les autres écritures de contenu', () => {
		expect(changesPublicContent('UPDATE menus SET published_items = COALESCE(published_items, items), items = ?, updated_at = ? WHERE id = ?')).toBe(true);
		expect(changesPublicContent('DELETE FROM pages WHERE id = ?')).toBe(true);
		expect(changesPublicContent('INSERT OR REPLACE INTO content_translations (site_id) VALUES (?)')).toBe(true);
		expect(changesPublicContent('  update sites set settings = ? where id = ?')).toBe(true);
	});
});

describe('purgePublicCache', () => {
	it('purge par étiquette, sans jamais écrire le jeton ailleurs que dans l’en-tête', async () => {
		const fetcher = vi.fn(async () => new Response('{}', { status: 200 }));
		const ok = await purgePublicCache({ zoneId: 'zone1', token: 'jeton' }, fetcher as unknown as typeof fetch);
		expect(ok).toBe(true);
		const [url, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit];
		expect(url).toBe('https://api.cloudflare.com/client/v4/zones/zone1/purge_cache');
		expect(init.body).toBe(JSON.stringify({ tags: [CACHE_TAG] }));
		expect(url).not.toContain('jeton');
	});

	it('signale un refus de Cloudflare', async () => {
		const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
		const fetcher = vi.fn(async () => new Response('{}', { status: 403 }));
		expect(await purgePublicCache({ zoneId: 'z', token: 't' }, fetcher as unknown as typeof fetch)).toBe(false);
		expect(logged).toHaveBeenCalled();
		logged.mockRestore();
	});
});
