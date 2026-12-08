import { describe, expect, it } from 'vitest';
import { gallerySitemapEntries } from '#lib/extensions/gallery/server.js';
import { buildRobotsTxt, buildSitemapXml, publicPagePath, siteSitemapEntries } from './seo';
import { serializeJsonLd } from '#lib/utils/json-ld.js';
import type { Page } from '#lib/types/index.js';

const page = (over: Partial<Page>): Page =>
	({
		id: 'p',
		site_id: 's',
		title: 'T',
		slug: '/a-propos',
		content: { blocks: [] },
		seo: {},
		is_homepage: false,
		status: 'published',
		created_at: '2026-01-01T00:00:00.000Z',
		updated_at: '2026-02-01T00:00:00.000Z',
		...over
	}) as Page;

describe('robots.txt', () => {
	it('ouvre le site et ferme l’admin', () => {
		const txt = buildRobotsTxt({ seo_defaults: {} }, 'https://ex.com');
		expect(txt).toContain('User-agent: *\nAllow: /');
		expect(txt).toContain('Disallow: /admin');
		// Les liens à jeton (aperçu, comparaison de vitesse partagée) ne sont pas à explorer.
		expect(txt).toContain('Disallow: /lf-preview/');
		expect(txt).toContain('Disallow: /lf-speed/');
		expect(txt).toContain('Sitemap: https://ex.com/sitemap.xml');
		expect(txt).not.toContain('Content-Signal');
		expect(txt).not.toContain('GPTBot');
	});

	it('ferme tout sur une adresse provisoire workers.dev ou pages.dev', () => {
		for (const origin of ['https://galerie-exemple.exemple.workers.dev', 'https://galerie-exemple.pages.dev']) {
			const txt = buildRobotsTxt({ seo_defaults: {} }, origin);
			expect(txt).toBe('User-agent: *\nDisallow: /\n');
		}
	});

	it('refuse l’entraînement des IA dans un seul groupe *', () => {
		const txt = buildRobotsTxt({ seo_defaults: { disallowAiTraining: true } }, 'https://ex.com');
		expect(txt.match(/User-agent: \*/g)).toHaveLength(1);
		expect(txt).toContain('Content-Signal: search=yes, ai-train=no');
		expect(txt).toContain('User-agent: GPTBot\nDisallow: /');
		expect(txt).toContain('User-agent: ClaudeBot\nDisallow: /');
	});
});

describe('sitemap', () => {
	it('garde les pages publiées et indexables seulement', () => {
		expect(publicPagePath(page({ is_homepage: true, slug: '' }))).toBe('/');
		expect(publicPagePath(page({}))).toBe('/a-propos');
		expect(publicPagePath(page({ status: 'draft' }))).toBeNull();
		expect(publicPagePath(page({ seo: { noindex: true } }))).toBeNull();
		expect(publicPagePath(page({ slug: '_templates/artwork' }))).toBeNull();
	});

	it('liste pages et œuvres, sans doublon, XML échappé', () => {
		const entries = siteSitemapEntries(
			[page({ is_homepage: true, slug: '' }), page({}), page({ id: 'q', slug: 'a-propos' })],
			gallerySitemapEntries([{ title: 'X', artist: '', year: '', medium: '', image: '', status: 'published', slug: 'nu & bleu' }])
		);
		expect(entries.map((e) => e.path)).toEqual(['/', '/a-propos', '/oeuvres/nu%20%26%20bleu']);
		const xml = buildSitemapXml('https://ex.com', [{ path: '/a?b=1&c=2' }]);
		expect(xml).toContain('<loc>https://ex.com/a?b=1&amp;c=2</loc>');
	});
});

describe('plan du site : articles', () => {
	it('ajoute la liste /blog et chaque article, sans doublonner une page blog du CMS', () => {
		const posts = [
			{ slug: 'vernissage', updated_at: '2026-03-02T10:00:00.000Z' },
			{ slug: 'été 2026', updated_at: '2026-04-01T10:00:00.000Z' }
		];
		expect(siteSitemapEntries([], [], posts)).toEqual([
			{ path: '/blog', lastmod: '2026-04-01T10:00:00.000Z' },
			{ path: '/blog/vernissage', lastmod: '2026-03-02T10:00:00.000Z' },
			{ path: '/blog/%C3%A9t%C3%A9%202026', lastmod: '2026-04-01T10:00:00.000Z' }
		]);
		const withCmsPage = siteSitemapEntries([page({ slug: 'blog' })], [], posts).map((e) => e.path);
		expect(withCmsPage.filter((path) => path === '/blog')).toHaveLength(1);
		expect(siteSitemapEntries([], [], [])).toEqual([]);
	});
});

describe('JSON-LD', () => {
	it('ne peut pas refermer la balise script', () => {
		expect(serializeJsonLd({ name: '</script><script>alert(1)</script>' })).not.toContain('</script>');
	});

	it('lie les versions de chaque langue dans le plan du site', () => {
		const alternates = [
			{ lang: 'fr', path: '/a-propos' },
			{ lang: 'en', path: '/en/about' }
		];
		const xml = buildSitemapXml('https://ex.com', alternates.map((alternate) => ({ path: alternate.path, alternates })));
		expect(xml).toContain('xmlns:xhtml="http://www.w3.org/1999/xhtml"');
		expect(xml).toContain('<loc>https://ex.com/en/about</loc><xhtml:link rel="alternate" hreflang="fr" href="https://ex.com/a-propos"/><xhtml:link rel="alternate" hreflang="en" href="https://ex.com/en/about"/>');
		expect(buildSitemapXml('https://ex.com', [{ path: '/' }])).not.toContain('xhtml');
	});
});
