import { describe, expect, it } from 'vitest';
import { checkPage, isValidLang, robotsAllows, robotsErrors, type PageContext } from './speed-checks';
import type { SpeedCheckId } from '#lib/types/speed.js';

const PAGE = 'https://www.example.com/galerie';

const CONTEXT: PageContext = {
	contentType: 'text/html; charset=utf-8',
	robotsHeader: null,
	robots: { status: 200, content: 'User-agent: *\nAllow: /\nSitemap: https://www.example.com/sitemap.xml' },
	httpRedirects: true
};

function page(body: string, head = ''): string {
	return `<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><title>Galerie</title>
		<meta name="description" content="Les œuvres">${head}</head>
		<body><main><h1>Galerie</h1>${body}</main></body></html>`;
}

/** Contrôles en échec, avec les ressources relevées. */
function failures(html: string, context: PageContext | null = CONTEXT, url = PAGE) {
	return Object.fromEntries(
		checkPage(html, url, context)
			.filter((check) => !check.passed)
			.map((check) => [check.id, check.resources])
	);
}

function applied(html: string, context: PageContext | null = CONTEXT): SpeedCheckId[] {
	return checkPage(html, PAGE, context).map((check) => check.id);
}

describe('checkPage', () => {
	it('ne relève rien sur une page saine', () => {
		const html = page(`
			<img src="/a.webp" alt="Un paysage">
			<a href="/contact">Nous écrire</a>
			<label>Nom <input name="nom"></label>
			<button type="submit">Envoyer</button>`);
		expect(failures(html)).toEqual({});
		// Les contrôles sans objet (vidéo, iframe…) ne sont pas rendus.
		expect(applied(html)).not.toContain('video-caption');
		expect(applied(html)).toContain('image-alt');
	});

	it('image sans texte alternatif ; décorative, `alt` vide ou rôle de présentation, c’est voulu', () => {
		const html = page(`<img src="/a.webp"><img src="/b.webp" alt=""><img src="/c.webp" role="presentation"><div hidden><img src="/d.webp"></div>`);
		expect(failures(html)).toEqual({ 'image-alt': [{ url: 'https://www.example.com/a.webp', label: null }] });
	});

	it('lien et bouton sans nom ; une image ou un aria-label leur en donnent un', () => {
		const html = page(`
			<a href="/a"><svg aria-hidden="true"><path d="M0"/></svg></a>
			<a href="/b"><img src="/b.webp" alt="Accueil"></a>
			<a href="/c" aria-label="Menu"></a>
			<button class="burger"></button>
			<button><span>Ouvrir</span></button>`);
		const failed = failures(html);
		expect(failed['link-name']).toEqual([{ url: 'https://www.example.com/a', label: '<a>' }]);
		expect(failed['button-name']).toEqual([{ url: '', label: '<button class="burger">' }]);
	});

	it('champ sans étiquette ; étiquette liée, englobante, aria-label ou placeholder suffisent', () => {
		const html = page(`
			<input id="email" type="email"><label for="email">Courriel</label>
			<input name="ville">
			<input placeholder="Recherche">
			<select name="pays"></select>
			<input type="hidden" name="jeton">`);
		const failed = failures(html);
		expect(failed.label).toEqual([{ url: '', label: '<input name="ville">' }]);
		expect(failed['select-name']).toEqual([{ url: '', label: '<select name="pays">' }]);
	});

	it('langue absente ou invalide', () => {
		expect(Object.keys(failures('<!DOCTYPE html><html><head><title>T</title></head><body><main></main></body></html>'))).toEqual(
			expect.arrayContaining(['html-has-lang', 'meta-description'])
		);
		expect(failures(page('', '').replace('lang="fr"', 'lang="français"'))['html-lang-valid']).toBeDefined();
		expect(isValidLang('fr-FR')).toBe(true);
		expect(isValidLang('pt-PT')).toBe(true);
		expect(isValidLang('fr_FR')).toBe(false);
	});

	it('zoom bloqué et rechargement automatique', () => {
		const failed = failures(page('', '<meta name="viewport" content="width=device-width, user-scalable=no"><meta http-equiv="refresh" content="5">'));
		expect(Object.keys(failed).sort()).toEqual(['meta-refresh', 'meta-viewport']);
		expect(failures(page('', '<meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="refresh" content="0; url=/">'))).toEqual({});
	});

	it('titres qui sautent un niveau, listes mal formées', () => {
		const failed = failures(page('<h3>Détail</h3><ul><div>x</div><li>a</li></ul><li>seul</li><dl><p>x</p></dl><dt>t</dt>'));
		expect(Object.keys(failed).sort()).toEqual(['definition-list', 'dlitem', 'heading-order', 'list', 'listitem']);
	});

	it('vidéo sans sous-titres, sauf muette', () => {
		const failed = failures(page('<video src="/a.mp4" controls></video><video src="/b.mp4" muted autoplay></video><video src="/c.mp4"><track kind="captions" src="c.vtt"></video>'));
		expect(failed['video-caption']).toEqual([{ url: 'https://www.example.com/a.mp4', label: null }]);
	});

	it('identifiants en double cités par une étiquette, tabindex positif, rôle inconnu, cadre sans titre', () => {
		const failed = failures(page('<label for="x">X</label><input id="x"><span id="x"></span><div tabindex="3">a</div><div role="bouton">b</div><iframe src="/carte"></iframe>'));
		expect(Object.keys(failed).sort()).toEqual(['aria-roles', 'duplicate-id-aria', 'frame-title', 'tabindex']);
	});

	it('lien d’évitement vers une cible absente', () => {
		expect(failures(page('<a href="#contenu">Aller au contenu</a>'))['skip-link']).toBeDefined();
		expect(failures(page('<a href="#galerie-1">Galerie</a><section id="galerie-1"></section>'))['skip-link']).toBeUndefined();
		// Après un autre lien, une ancre n'est plus un lien d'évitement : axe ne la contrôle pas.
		expect(applied(page('<a href="/contact">Contact</a><a href="#section">Section</a>'))).not.toContain('skip-link');
	});

	it('pas de page principale ni de titre : landmark-one-main et bypass', () => {
		const html = '<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><title>T</title><meta name="description" content="d"></head><body><p>x</p></body></html>';
		expect(Object.keys(failures(html)).sort()).toEqual(['bypass', 'landmark-one-main']);
	});

	it('bonnes pratiques : doctype, encodage, contenu mixte, page en clair', () => {
		const html = '<html lang="fr"><head><title>T</title><meta name="description" content="d"></head><body><main><img src="http://cdn.example.org/a.webp" alt="a"></main></body></html>';
		const failed = failures(html, { ...CONTEXT, contentType: 'text/html' });
		expect(Object.keys(failed).sort()).toEqual(['charset', 'doctype', 'is-on-https']);
		expect(failed['is-on-https']).toEqual([{ url: 'http://cdn.example.org/a.webp', label: null }]);
		expect(failures(page(''), CONTEXT, 'http://www.example.com/')['is-on-https']).toBeDefined();
		expect(failures(page(''), CONTEXT, 'http://localhost:5173/')['is-on-https']).toBeUndefined();
		// L'encodage annoncé par l'en-tête suffit.
		expect(failures(html.replace('<html', '<!DOCTYPE html><html'), { ...CONTEXT, contentType: 'text/html; charset=utf-8' })['charset']).toBeUndefined();
	});

	it('SEO : textes de lien sans information, liens que les robots ne suivent pas', () => {
		const html = page('<a href="/a">click here</a><a href="javascript:void(0)">Ouvrir</a><a onclick="go()">Aller</a><a href="mailto:a@b.c">here</a><a href="#galerie">more</a>').replace('lang="fr"', 'lang="en"');
		const failed = failures(html);
		expect(failed['link-text']).toEqual([{ url: 'https://www.example.com/a', label: 'click here' }]);
		expect(failed['crawlable-anchors']).toHaveLength(2);
	});

	it('SEO : canonical relative, vers l’accueil, ou en double', () => {
		expect(failures(page('', '<link rel="canonical" href="/galerie">')).canonical).toBeDefined();
		expect(failures(page('', '<link rel="canonical" href="https://www.example.com/">')).canonical).toBeDefined();
		expect(failures(page('', '<link rel="canonical" href="https://www.example.com/a"><link rel="canonical" href="https://www.example.com/b">')).canonical).toBeDefined();
		expect(failures(page('', '<link rel="canonical" href="https://www.example.com/galerie">'))).toEqual({});
		expect(applied(page(''))).not.toContain('canonical');
	});

	it('SEO : hreflang invalide ou relatif', () => {
		const failed = failures(page('', '<link rel="alternate" hreflang="en" href="https://www.example.com/en/galerie"><link rel="alternate" hreflang="english" href="https://www.example.com/en"><link rel="alternate" hreflang="de" href="/de/galerie"><link rel="alternate" hreflang="x-default" href="https://www.example.com/">'));
		expect(failed.hreflang).toHaveLength(2);
	});

	it('SEO : page bloquée par la balise robots, l’en-tête ou le robots.txt', () => {
		expect(failures(page('', '<meta name="robots" content="noindex, follow">'))['is-crawlable']).toBeDefined();
		// Googlebot explicitement permis : la page reste indexable, comme chez Lighthouse.
		expect(failures(page('', '<meta name="robots" content="noindex"><meta name="googlebot" content="index">'))['is-crawlable']).toBeUndefined();
		expect(failures(page(''), { ...CONTEXT, robotsHeader: 'noindex' })['is-crawlable']).toBeDefined();
		expect(failures(page(''), { ...CONTEXT, robotsHeader: 'otherbot: noindex' })['is-crawlable']).toBeUndefined();
		expect(failures(page(''), { ...CONTEXT, robots: { status: 200, content: 'User-agent: *\nDisallow: /gal' } })['is-crawlable']).toBeDefined();
	});

	it('SEO : robots.txt illisible, en erreur ou absent', () => {
		expect(failures(page(''), { ...CONTEXT, robots: { status: 200, content: 'Disallow: /admin\nSitemap: sitemap.xml' } })['robots-txt']).toBeDefined();
		expect(failures(page(''), { ...CONTEXT, robots: { status: 503, content: '' } })['robots-txt']).toBeDefined();
		expect(applied(page(''), { ...CONTEXT, robots: { status: 404, content: '' } })).not.toContain('robots-txt');
	});

	it('redirection de http vers https, vérifiée seulement avec le contexte', () => {
		expect(failures(page(''), { ...CONTEXT, httpRedirects: false })['redirects-http']).toBeDefined();
		expect(applied(page(''), null)).not.toContain('redirects-http');
		expect(applied(page(''), null)).not.toContain('robots-txt');
	});
});

describe('robots.txt', () => {
	const content = 'User-agent: *\nDisallow: /admin\nAllow: /admin/public$\nDisallow: /*.pdf$\n\nUser-agent: Googlebot\nDisallow: /';
	it('règle la plus longue, motifs et groupe propre à un robot', () => {
		expect(robotsAllows(content, 'https://e.com/galerie', '*')).toBe(true);
		expect(robotsAllows(content, 'https://e.com/admin/x', '*')).toBe(false);
		expect(robotsAllows(content, 'https://e.com/admin/public', '*')).toBe(true);
		expect(robotsAllows(content, 'https://e.com/doc.pdf', '*')).toBe(false);
		expect(robotsAllows(content, 'https://e.com/galerie', 'googlebot')).toBe(false);
	});

	it('erreurs de syntaxe comptées comme Lighthouse', () => {
		expect(robotsErrors(content)).toBe(0);
		expect(robotsErrors('Disallow: /\nUser-agent: *\nFoo: bar\nAllow: admin\nSitemap: /plan.xml\nsans deux-points')).toBe(5);
	});
});
