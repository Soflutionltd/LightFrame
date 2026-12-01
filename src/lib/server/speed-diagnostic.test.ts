import { describe, expect, it } from 'vitest';
import { issueCount, scanPageHtml } from './speed-diagnostic';

const PAGE = 'https://www.example.com/galerie';

function rules(html: string) {
	return Object.fromEntries(scanPageHtml(html, PAGE).issues.map((issue) => [issue.rule, issue.resources.map((resource) => resource.url)]));
}

describe('scanPageHtml', () => {
	it('ne relève rien sur une page saine', () => {
		const html = `<html><head>
			<link rel="stylesheet" href="/a.css">
			<link rel="preload" as="font" href="/f.woff2" crossorigin>
			<script type="module" src="/app.js"></script>
		</head><body><main>
			<img src="/r2/s/a.webp" srcset="/r2/s/a.w800.x.avif 800w" width="1200" height="800" alt="Un paysage">
			<img src="/logo.svg" width="120" height="40" alt="Logo">
		</main></body></html>`;
		const scan = scanPageHtml(html, PAGE);
		expect(scan.issues).toEqual([]);
		expect(scan).toMatchObject({ images: 2, scripts: 1, stylesheets: 1 });
		expect(scan.htmlBytes).toBe(new TextEncoder().encode(html).length);
	});

	it('image sans dimensions, avec son texte alternatif', () => {
		const scan = scanPageHtml('<img src="a.webp" srcset="a 1w" alt="  Un   portrait ">', PAGE);
		expect(scan.issues).toEqual([{ rule: 'image-unsized', resources: [{ url: 'https://www.example.com/a.webp', label: 'Un portrait' }] }]);
	});

	it('image sans consigne de chargement au-delà des trois premières ; différée, immédiate ou prioritaire, c’est un choix', () => {
		const img = (name: string, extra = '') => `<img src="/${name}.webp" srcset="x 1w" width="10" height="10" ${extra}>`;
		const html = [img('a'), img('b'), img('c'), img('d'), img('e', 'loading="lazy"'), img('f', 'fetchpriority="high"'), img('g', 'loading="eager"')].join('');
		expect(rules(html)).toEqual({ 'image-eager': ['https://www.example.com/d.webp'] });
	});

	it('image large sans tailles réduites, sauf vectorielle, étroite ou dans <picture>', () => {
		const html = `
			<img src="/large.webp" width="1200" height="800">
			<img src="/inconnue.webp" width="auto" height="800" loading="lazy">
			<img src="/etroite.webp" width="300" height="200">
			<img src="/logo.svg" width="1200" height="800" loading="lazy">
			<picture><source srcset="/p.avif"><img src="/p.webp" width="1200" height="800" loading="lazy"></picture>`;
		// Largeur inconnue : rien ne dit que l'image est grande.
		expect(rules(html)).toEqual({ 'image-no-srcset': ['https://www.example.com/large.webp'] });
	});

	it('format ancien, reconnu malgré les paramètres d’adresse', () => {
		const html = '<img src="/a.JPG?v=2" srcset="x 1w" width="1" height="1"><img src="/b.png" srcset="x 1w" width="1" height="1"><img src="/c.avif" srcset="x 1w" width="1" height="1">';
		expect(rules(html)).toEqual({ 'image-legacy-format': ['https://www.example.com/a.JPG?v=2', 'https://www.example.com/b.png'] });
	});

	it('script bloquant dans l’en-tête seulement, script tiers où qu’il soit', () => {
		const html = `<head>
			<script src="/bloquant.js"></script>
			<script src="/async.js" async></script>
			<script src="/defer.js" defer></script>
			<script src="/module.js" type="module"></script>
			<script>console.info('en ligne')</script>
		</head><body>
			<script src="/bas-de-page.js"></script>
			<script src="https://stats.example.net/t.js" async></script>
			<script src="https://cdn.example.com/meme-site.js" async></script>
			<script src="https://example.com/sans-www.js" async></script>
		</body>`;
		expect(rules(html)).toEqual({
			'script-blocking': ['https://www.example.com/bloquant.js'],
			'script-third-party': ['https://stats.example.net/t.js']
		});
		expect(scanPageHtml(html, PAGE).scripts).toBe(8);
	});

	it('feuilles de style bloquantes signalées au-delà de quatre, hors impression et hors corps', () => {
		const sheet = (name: string, extra = '') => `<link rel="stylesheet" href="/${name}.css" ${extra}>`;
		const conditional = sheet('impression', 'media="print"') + sheet('large', 'media="(min-width: 900px)"') + '<link rel="alternate stylesheet" href="/autre.css">';
		const four = `<head>${['a', 'b', 'c', 'd'].map((name) => sheet(name)).join('')}${conditional}</head><body>${sheet('corps')}</body>`;
		expect(rules(four)).toEqual({});
		const five = `<head>${['a', 'b', 'c', 'd', 'e'].map((name) => sheet(name)).join('')}</head>`;
		expect(rules(five)['style-blocking']).toHaveLength(5);
	});

	it('police préchargée sans crossorigin', () => {
		const html = '<link rel="preload" as="font" href="/a.woff2"><link rel="preload" as="font" href="/b.woff2" crossorigin="anonymous"><link rel="preload" as="image" href="/c.webp">';
		expect(rules(html)).toEqual({ 'font-preload-crossorigin': ['https://www.example.com/a.woff2'] });
	});

	it('ignore le contenu de <noscript>, les images intégrées et les adresses vides', () => {
		const html = '<noscript><img src="/double.jpg"><script src="/x.js"></script></noscript><img src="data:image/png;base64,AAAA"><img src=""><img>';
		expect(scanPageHtml(html, PAGE)).toMatchObject({ images: 0, scripts: 0, issues: [] });
	});

	it('ne compte une même ressource qu’une fois par règle, et borne la liste', () => {
		const twice = '<img src="/a.jpg" srcset="x 1w" width="1" height="1">'.repeat(2);
		expect(rules(twice)['image-legacy-format']).toHaveLength(1);
		const many = Array.from({ length: 60 }, (_, index) => `<img src="/i${index}.jpg" srcset="x 1w" width="1" height="1" loading="lazy">`).join('');
		expect(rules(many)['image-legacy-format']).toHaveLength(40);
	});

	it('lit un HTML mal formé sans erreur', () => {
		expect(() => scanPageHtml('<div><img src="/a.webp" width=1 height=1 srcset=x <p></span></div', PAGE)).not.toThrow();
	});
});

describe('issueCount', () => {
	it('additionne les ressources en défaut', () => {
		const scan = scanPageHtml('<img src="/a.jpg"><img src="/b.webp" width="1200" height="1">', PAGE);
		// a.jpg : sans dimensions, format ancien ; b.webp : sans versions réduites.
		expect(issueCount(scan)).toBe(3);
	});
});
