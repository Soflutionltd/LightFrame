import { describe, expect, it } from 'vitest';
import { buildRss } from './feed';

describe('flux RSS', () => {
	it('décrit le site et ses articles, adresses absolues dans la langue du flux', () => {
		const xml = buildRss({
			title: 'Galerie & Cie',
			description: '',
			origin: 'https://galerie.example',
			prefix: '/en',
			lang: 'en',
			items: [
				{ title: 'Opening <night>', path: '/en/blog/opening', summary: 'Join us\u0007 on Friday.', category: 'News', dateIso: '2026-11-10T18:00:00.000Z' },
				{ title: 'Sans date', path: '/en/blog/old', summary: '', category: '', dateIso: 'pas une date' }
			]
		});
		expect(xml).toContain('<title>Galerie &amp; Cie</title>');
		expect(xml).toContain('<description>Galerie &amp; Cie</description>');
		expect(xml).toContain('<link>https://galerie.example/en</link>');
		expect(xml).toContain('<atom:link href="https://galerie.example/en/feed" rel="self" type="application/rss+xml"/>');
		expect(xml).toContain('<language>en</language>');
		expect(xml).toContain('<title>Opening &lt;night&gt;</title>');
		expect(xml).toContain('<guid isPermaLink="true">https://galerie.example/en/blog/opening</guid>');
		expect(xml).toContain('<pubDate>Tue, 10 Nov 2026 18:00:00 GMT</pubDate>');
		expect(xml).toContain('<lastBuildDate>Tue, 10 Nov 2026 18:00:00 GMT</lastBuildDate>');
		expect(xml).toContain('<description>Join us on Friday.</description>');
		expect(xml).not.toContain('\u0007');
		expect(xml.match(/<item>/g)).toHaveLength(2);
	});

	it('reste valide sans article', () => {
		const xml = buildRss({ title: 'Site', description: 'Un site', origin: 'https://s.example', prefix: '', lang: 'fr', items: [] });
		expect(xml).toContain('<link>https://s.example/</link>');
		expect(xml).not.toContain('<item>');
		expect(xml).not.toContain('lastBuildDate');
	});
});
