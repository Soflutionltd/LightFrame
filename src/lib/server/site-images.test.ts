import { describe, expect, it } from 'vitest';
import { readSiteImages } from './site-images';
import { memoryD1 } from '../../test/memory-d1';

function seed() {
	const db = memoryD1(['0001_init.sql', '0039_media_variants.sql']);
	const add = (id: string, site: string, url: string, dimensions: string | null, variants: string | null) =>
		db.raw
			.prepare(
				`INSERT INTO media (id, site_id, filename, original_name, url, type, size, dimensions, variants)
				 VALUES (?, ?, ?, 'a.webp', ?, 'image/webp', 10, ?, ?)`
			)
			.run(id, site, url.replace('/r2/', ''), url, dimensions, variants);
	add('m1', 's1', '/r2/s1/a.webp', '{"width":1800,"height":1200}', '[{"width":480,"url":"/r2/s1/a.w480.k3.webp"}]');
	add('m2', 's1', '/r2/s1/b.webp', '{"width":400,"height":300}', '[]');
	add('m3', 's1', '/r2/s1/c.webp', null, null);
	add('m4', 's2', '/r2/s2/d.webp', '{"width":900,"height":600}', '[]');
	return db;
}

describe('readSiteImages', () => {
	it('ne rend que les images citées, mesurées, et du site', async () => {
		const data = {
			blocks: [{ props: { src: '/r2/s1/a.webp' } }, { props: { src: 'https://site.test/r2/s1/b.webp' } }, { props: { src: '/r2/s1/c.webp' } }],
			other: '/r2/s2/d.webp'
		};
		expect(await readSiteImages(seed(), 's1', data)).toEqual({
			'/r2/s1/a.webp': { width: 1800, height: 1200, variants: [{ width: 480, url: '/r2/s1/a.w480.k3.webp' }] },
			'https://site.test/r2/s1/b.webp': { width: 400, height: 300, variants: [] }
		});
	});

	it('ne lit rien quand la page ne cite aucune image, et tient au-delà de 90 adresses', async () => {
		expect(await readSiteImages(seed(), 's1', { title: 'sans image' })).toEqual({});
		const many = Array.from({ length: 250 }, (_, i) => `/r2/s1/x${i}.webp`).concat('/r2/s1/a.webp');
		expect(Object.keys(await readSiteImages(seed(), 's1', many))).toEqual(['/r2/s1/a.webp']);
	});
});
