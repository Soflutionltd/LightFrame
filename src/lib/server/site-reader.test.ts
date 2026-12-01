/**
 * Lecture d'un site à reprendre : plan d'une page, plan du site, liens internes.
 */
import { describe, expect, it } from 'vitest';
import { decodeHtml, outlinePage, pagesOfSite, parseSitemap, sameSiteUrls, sitemapsOfRobots } from './site-reader.js';

const PAGE = `<!doctype html>
<html lang="fr">
<head>
	<title>  Galerie Exemple —  Accueil </title>
	<meta name="description" content="Art contemporain à Lyon.">
	<meta property="og:image" content="/partage.jpg">
	<style>.x { color: red }</style>
	<script>window.piege = "<h1>Faux titre</h1>";</script>
</head>
<body>
	<header>
		<a href="/"><img src="/logo.svg" alt="Galerie Exemple" width="120" height="40"></a>
		<nav><a href="/artistes">Artistes</a> <a href="/contact">Contact</a> <a href="/artistes">Artistes</a></nav>
	</header>
	<main>
		<h1>L’art <em>à ciel</em> ouvert</h1>
		<p>Perchée au-dessus de la ville, la galerie expose <a href="artistes/ange">Ange Dupont</a> et d’autres.</p>
		<img srcset="/petit.jpg 400w, /grand.jpg 1600w" src="/petit.jpg" alt="Vue de la salle" width="1600" height="900">
		<img src="/pixel.gif" width="1" height="1" alt="">
		<img src="data:image/png;base64,AAAA" alt="en ligne">
		<h2>Horaires</h2>
		<ul><li>Mardi : 10 h</li><li>Samedi : <strong>14 h</strong></li></ul>
		<blockquote><p>Un lieu rare.</p></blockquote>
		<iframe src="https://www.youtube.com/embed/abc123"></iframe>
		<iframe src="https://traceur.example/pub"></iframe>
		<form action="/envoi"><input name="email"><button>Envoyer</button></form>
	</main>
	<footer><p>Mentions</p><a href="/mentions-legales">Mentions légales</a></footer>
</body>
</html>`;

describe('plan d’une page', () => {
	const outline = outlinePage(PAGE, 'https://galerie.example/accueil/');

	it('lit le titre, la description, la langue et l’image de partage', () => {
		expect(outline).toMatchObject({
			title: 'Galerie Exemple — Accueil',
			description: 'Art contemporain à Lyon.',
			lang: 'fr',
			shareImage: 'https://galerie.example/partage.jpg'
		});
	});

	it('met à part le logo, le menu sans doublon et les liens du pied de page', () => {
		expect(outline.logo).toBe('https://galerie.example/logo.svg');
		expect(outline.menu).toEqual([
			{ text: 'Artistes', url: 'https://galerie.example/artistes' },
			{ text: 'Contact', url: 'https://galerie.example/contact' }
		]);
		expect(outline.footerLinks).toEqual([{ text: 'Mentions légales', url: 'https://galerie.example/mentions-legales' }]);
		expect(outline.footerText).toEqual(['Mentions', 'Mentions légales']);
	});

	it('rend le contenu dans l’ordre, liens gardés dans leur phrase, adresses absolues', () => {
		expect(outline.content).toEqual([
			{ kind: 'heading', level: 1, text: 'L’art à ciel ouvert' },
			{
				kind: 'text',
				text: 'Perchée au-dessus de la ville, la galerie expose [Ange Dupont](https://galerie.example/accueil/artistes/ange) et d’autres.'
			},
			{ kind: 'image', url: 'https://galerie.example/grand.jpg', alt: 'Vue de la salle', width: 1600, height: 900 },
			{ kind: 'heading', level: 2, text: 'Horaires' },
			{ kind: 'list', items: ['Mardi : 10 h', 'Samedi : 14 h'] },
			{ kind: 'quote', text: 'Un lieu rare.' },
			{ kind: 'video', url: 'https://www.youtube.com/embed/abc123' },
			{ kind: 'form' }
		]);
		expect(outline.truncated).toBe(false);
	});

	it('ignore les scripts, les styles, les pixels de mesure et les images en ligne', () => {
		const text = JSON.stringify(outline);
		expect(text).not.toContain('Faux titre');
		expect(text).not.toContain('color: red');
		expect(text).not.toContain('pixel.gif');
		expect(text).not.toContain('data:image');
		expect(text).not.toContain('traceur.example');
	});

	it('sans <main>, garde le corps hors en-tête, menu et pied de page', () => {
		const plain = outlinePage(
			'<body><header><a href="/a">Menu</a></header><div><h1>Titre</h1><p>Texte</p></div><footer><p>Pied</p></footer></body>',
			'https://galerie.example/'
		);
		expect(plain.content).toEqual([
			{ kind: 'heading', level: 1, text: 'Titre' },
			{ kind: 'text', text: 'Texte' }
		]);
	});

	it('dit qu’une page bâtie par JavaScript n’a pas de contenu lisible', () => {
		expect(outlinePage('<body><div id="app"></div><script>render()</script></body>', 'https://galerie.example/').content).toEqual([]);
	});

	it('coupe une page démesurée et le signale', () => {
		const long = `<main>${'<p>Paragraphe de remplissage assez long pour compter.</p>'.repeat(5000)}</main>`;
		const cut = outlinePage(long, 'https://galerie.example/');
		expect(cut.truncated).toBe(true);
		expect(cut.content.length).toBeLessThanOrEqual(400);
	});
});

describe('cas de mise en page courants', () => {
	const read = (html: string) => outlinePage(html, 'https://galerie.example/');

	it('garde le lien d’une carte cliquable, sur son titre et sur son image', () => {
		expect(read('<main><a href="/ange"><img src="/ange.jpg" alt="Ange" width="400" height="300"><h3>Ange Dupont</h3><p>Peintre</p></a></main>').content).toEqual([
			{ kind: 'image', url: 'https://galerie.example/ange.jpg', alt: 'Ange', width: 400, height: 300, link: 'https://galerie.example/ange' },
			{ kind: 'heading', level: 3, text: 'Ange Dupont', link: 'https://galerie.example/ange' },
			{ kind: 'text', text: '[Peintre](https://galerie.example/ange)' }
		]);
	});

	it('lit une entrée de menu dont le libellé est dans un bloc, et un bouton posé dans un lien', () => {
		expect(read('<nav><a href="/contact"><div>Nous écrire</div></a></nav><main><a href="/rdv"><button>Prendre rendez-vous</button></a></main>')).toMatchObject({
			menu: [{ text: 'Nous écrire', url: 'https://galerie.example/contact' }],
			content: [{ kind: 'text', text: '[Prendre rendez-vous](https://galerie.example/rdv)' }]
		});
	});

	it('reconnaît un lien en forme de bouton, avec ou sans adresse', () => {
		expect(read('<main><div class="wp-block-button"><a class="wp-block-button__link wp-element-button">About us</a></div><p><a class="btn btn-primary" href="/contact">Nous écrire</a></p><p>Voir <a class="btn" href="/x">la suite</a> ici, dans une phrase assez longue pour rester un texte.</p></main>').content).toEqual([
			{ kind: 'button', text: 'About us' },
			{ kind: 'button', text: 'Nous écrire', url: 'https://galerie.example/contact' },
			{ kind: 'text', text: 'Voir [la suite](https://galerie.example/x) ici, dans une phrase assez longue pour rester un texte.' }
		]);
	});

	it('ne prend pas pour un bouton un lien de texte, un groupe, une carte cliquable ou une entrée de liste', () => {
		const kinds = (html: string) => read(`<main>${html}</main>`).content.map((item) => item.kind);
		expect(kinds('<p><a class="btn-link" href="/a">Lire la suite de cet article</a></p>')).toEqual(['text']);
		expect(kinds('<p><a class="button-group" href="/a">Voir toutes les expositions</a></p>')).toEqual(['text']);
		expect(kinds('<p><a class="cta-section-link" href="/a">Découvrir la collection</a></p>')).toEqual(['text']);
		expect(kinds('<a class="btn" href="/a"><span>Titre de la carte, assez long</span><p>Une description de carte.</p><span>Plus</span></a>')).not.toContain('button');
		expect(kinds('<ul><li><a class="button" href="/a">Peinture</a></li><li><a class="button" href="/b">Sculpture</a></li></ul>')).toEqual(['list']);
		expect(kinds('<p><a class="btn btn-primary" href="/a">Réserver</a></p><p><a class="hero-cta" href="/b">Essayer</a></p>')).toEqual(['button', 'button']);
	});

	it('laisse à part les textes courts qui ne sont pas des miettes : cartes, prix, adresse', () => {
		expect(read('<main><div>Chambre Deluxe</div><div>Vue sur mer</div><div>Menu midi 24 €</div><div>Menu soir 38 €</div><p>12 rue des Lilas</p><p>75011 Paris</p></main>').content).toEqual([
			{ kind: 'text', text: 'Chambre Deluxe' },
			{ kind: 'text', text: 'Vue sur mer' },
			{ kind: 'text', text: 'Menu midi 24 €' },
			{ kind: 'text', text: 'Menu soir 38 €' },
			{ kind: 'text', text: '12 rue des Lilas' },
			{ kind: 'text', text: '75011 Paris' }
		]);
	});

	it('recolle les miettes d’une même ligne, sans toucher aux vrais paragraphes', () => {
		const page = read(
			'<main><div><a href="/2023/08/14/article/"><time>Aug 14, 2023</time></a></div><p>—</p><div><p>by</p><div><a href="/author/joan/">Joan Smith</a></div></div><div><p>in</p><div><a href="/category/architecture/">Architecture</a></div></div><p>Un vrai paragraphe, assez long pour ne pas être pris pour une miette de ligne.</p><p>Un second paragraphe du même genre, qui reste lui aussi à part du premier.</p></main>'
		);
		expect(page.content).toEqual([
			{
				kind: 'text',
				text: '[Aug 14, 2023](https://galerie.example/2023/08/14/article/) — by [Joan Smith](https://galerie.example/author/joan/) in [Architecture](https://galerie.example/category/architecture/)'
			},
			{ kind: 'text', text: 'Un vrai paragraphe, assez long pour ne pas être pris pour une miette de ligne.' },
			{ kind: 'text', text: 'Un second paragraphe du même genre, qui reste lui aussi à part du premier.' }
		]);
	});

	it('garde les adresses e-mail et les numéros de téléphone', () => {
		expect(read('<main><p><a href="mailto:bonjour@galerie.example">Écrivez-nous</a> ou <a href="tel:+33400000000">appelez</a></p></main>').content).toEqual([
			{ kind: 'text', text: '[Écrivez-nous](mailto:bonjour@galerie.example) ou [appelez](tel:+33400000000)' }
		]);
	});

	it('prend l’image réelle d’un chargement différé, et la plus grande d’un srcset à virgules', () => {
		expect(read('<main><img src="data:image/gif;base64,R0lGOD" data-src="/reelle.jpg" alt=""><img srcset="https://cdn.example/w_400,c_fill/a.jpg 400w, https://cdn.example/w_900,c_fill/a.jpg 900w" alt=""><img src="/large.jpg" width="50%" alt=""></main>').content).toEqual([
			{ kind: 'image', url: 'https://galerie.example/reelle.jpg', alt: '' },
			{ kind: 'image', url: 'https://cdn.example/w_900,c_fill/a.jpg', alt: '' },
			{ kind: 'image', url: 'https://galerie.example/large.jpg', alt: '' }
		]);
	});

	it('garde l’ordre de lecture des cartes rangées dans une liste', () => {
		expect(read('<main><ul><li><h3>Un</h3><p>Premier</p></li><li><h3>Deux</h3><p>Second</p></li></ul><ul><li>a</li><li>b</li></ul></main>').content).toEqual([
			{ kind: 'heading', level: 3, text: 'Un' },
			{ kind: 'text', text: 'Premier' },
			{ kind: 'heading', level: 3, text: 'Deux' },
			{ kind: 'text', text: 'Second' },
			{ kind: 'list', items: ['a', 'b'] }
		]);
	});

	it('garde le titre principal d’un bandeau, le contenu d’un en-tête de section, et le texte du pied de page', () => {
		const page = read('<header><h1>Galerie Exemple</h1><p>Slogan du bandeau</p></header><section><header><h2>Expositions</h2><p>Cette saison</p></header></section><footer><p>12 rue des Arts, Lyon</p></footer>');
		expect(page.content).toEqual([
			{ kind: 'heading', level: 1, text: 'Galerie Exemple' },
			{ kind: 'heading', level: 2, text: 'Expositions' },
			{ kind: 'text', text: 'Cette saison' }
		]);
		expect(page.footerText).toEqual(['12 rue des Arts, Lyon']);
	});

	it('joint les cellules d’une ligne de tableau, ne compte un film qu’une fois, ignore ce qui est caché', () => {
		expect(read('<main><table><tr><td>Lundi</td><td>9 h</td></tr></table><video><source src="/film.mp4" type="video/mp4"><source src="/film.webm" type="video/webm"></video><div hidden>Bandeau caché</div><p style="display:none">Menu mobile</p></main>').content).toEqual([
			{ kind: 'text', text: 'Lundi | 9 h' },
			{ kind: 'video', url: 'https://galerie.example/film.mp4' }
		]);
	});

	it('lit une page annoncée en latin-1, par son en-tête ou par sa balise', () => {
		const bytes = new Uint8Array([...'<meta charset="iso-8859-1"><p>caf'].map((char) => char.charCodeAt(0)).concat([0xe9, 0x3c, 0x2f, 0x70, 0x3e]));
		expect(decodeHtml(bytes, null)).toContain('café');
		expect(decodeHtml(bytes.subarray(27), 'text/html; charset=windows-1252')).toContain('café');
		expect(decodeHtml(new TextEncoder().encode('<p>café</p>'), 'text/html; charset=inconnu-9')).toContain('café');
	});
});

describe('plan du site et liens', () => {
	it('lit un plan de site, entités décodées, et reconnaît un index', () => {
		expect(parseSitemap('<urlset><url><loc>https://galerie.example/a?x=1&amp;y=2</loc></url><url><loc> https://galerie.example/b </loc></url></urlset>')).toEqual({
			index: false,
			urls: ['https://galerie.example/a?x=1&y=2', 'https://galerie.example/b']
		});
		expect(parseSitemap('<sitemapindex><sitemap><loc><![CDATA[https://galerie.example/pages.xml]]></loc></sitemap></sitemapindex>')).toEqual({
			index: true,
			urls: ['https://galerie.example/pages.xml']
		});
	});

	it('lit un plan de site hostile sans s’y attarder', () => {
		const started = performance.now();
		expect(parseSitemap(`<urlset><loc>${' '.repeat(400_000)}`).urls).toEqual([]);
		expect(performance.now() - started).toBeLessThan(500);
	});

	it('trouve les plans annoncés par robots.txt', () => {
		expect(sitemapsOfRobots('User-agent: *\nDisallow: /prive\nSitemap: https://galerie.example/wp-sitemap.xml\n sitemap:https://galerie.example/pages.xml')).toEqual([
			'https://galerie.example/wp-sitemap.xml',
			'https://galerie.example/pages.xml'
		]);
	});

	it('garde les plans enfants d’un index, qui sont des fichiers .xml du même site', () => {
		expect(sameSiteUrls(['http://www.galerie.example/post-sitemap.xml', 'https://ailleurs.example/x.xml', 'https://galerie.example/page-sitemap.xml'], 'https://galerie.example/', 4)).toEqual([
			'https://www.galerie.example/post-sitemap.xml',
			'https://galerie.example/page-sitemap.xml'
		]);
	});

	it('relève les adresses citées par la page, pour trouver les autres pages du site', () => {
		const html = '<base href="https://galerie.example/dossier/"><a href="/a#haut">A</a><a href="b?page=2">B</a><a href="https://ailleurs.example/c">C</a><a href="/doc.pdf">PDF</a><a href="mailto:x@galerie.example">Mail</a>';
		const links = outlinePage(html, 'https://galerie.example/dossier/').links;
		expect(pagesOfSite(links, 'https://galerie.example/', 10)).toEqual(['https://galerie.example/a', 'https://galerie.example/dossier/b?page=2']);
	});

	it('réunit les adresses du site, une fois chacune avec ou sans www, plafonnées', () => {
		const pages = pagesOfSite(
			['https://www.galerie.example/b', 'https://galerie.example/', 'https://galerie.example/b#x', 'https://ailleurs.example/', 'pas une adresse', 'https://galerie.example/photo.jpg'],
			'https://galerie.example/',
			10
		);
		expect(pages).toEqual(['https://galerie.example/', 'https://www.galerie.example/b']);
		expect(pagesOfSite(['http://galerie.example/ancienne'], 'https://galerie.example/', 10)).toEqual(['https://galerie.example/ancienne']);
		expect(pagesOfSite(['https://galerie.example/a', 'https://galerie.example/b'], 'https://galerie.example/', 1)).toHaveLength(1);
	});
});
