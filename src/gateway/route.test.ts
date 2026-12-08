import { describe, expect, it } from 'vitest';
import { hasPrivateCookie, routeRequest } from './route.js';

const ORIGIN = 'https://exemple.test';

function request(path: string, init: { method?: string; cookie?: string } = {}): Request {
	const headers = new Headers();
	if (init.cookie) headers.set('cookie', init.cookie);
	return new Request(`${ORIGIN}${path}`, { method: init.method ?? 'GET', headers });
}

describe('aiguillage des requêtes', () => {
	it('envoie aux pages les lectures anonymes du site public', () => {
		for (const path of ['/', '/contact', '/en/contact', '/blog/un-article', '/oeuvres/une-oeuvre', '/shop', '/search?q=bleu', '/sitemap.xml', '/robots.txt', '/feed', '/r2/photo.webp', '/favicon.svg']) {
			expect(routeRequest(request(path)), path).toBe('pages');
		}
		expect(routeRequest(request('/contact', { method: 'HEAD' }))).toBe('pages');
	});

	it("envoie à l'application les adresses qui n'existent que chez elle", () => {
		for (const path of ['/admin', '/admin/login', '/app/sites', '/api/collect', '/api/shop/quote', '/mcp', '/.well-known/oauth-authorization-server', '/cart', '/en/cart', '/order/42', '/setup', '/login', '/signup', '/reset-password', '/invitation/abc', '/oauth/consent', '/lf-preview/jeton', '/lf-speed/jeton', '/lf-design', '/download', '/updates', '/sites/x']) {
			expect(routeRequest(request(path)), path).toBe('app');
		}
	});

	it("envoie à l'application tout ce qui n'est pas une lecture", () => {
		for (const method of ['POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']) {
			expect(routeRequest(request('/contact', { method })), method).toBe('app');
		}
	});

	it("envoie à l'application un membre connecté ou un aperçu, même sur une page publique", () => {
		expect(routeRequest(request('/contact', { cookie: '__Secure-better-auth.session_token=abc' }))).toBe('app');
		expect(routeRequest(request('/contact', { cookie: 'better-auth.session_token=abc' }))).toBe('app');
		expect(routeRequest(request('/contact', { cookie: 'lf_locale=fr; lf_preview=jeton' }))).toBe('app');
		expect(routeRequest(request('/_app/version.json', { cookie: 'better-auth.session_token=abc' }))).toBe('app');
	});

	it('ne confond pas un autre cookie avec une session', () => {
		expect(hasPrivateCookie(request('/', { cookie: 'lf_locale=fr; theme=dark' }))).toBe(false);
		expect(hasPrivateCookie(request('/', { cookie: 'pas_un_session_tokenx=1' }))).toBe(false);
		expect(routeRequest(request('/contact', { cookie: 'lf_locale=fr' }))).toBe('pages');
	});

	it('suit la normalisation du chemin faite par URL, sans décoder ni changer la casse', () => {
		// `..` et `.` sont résolus avant l'aiguillage : même adresse que l'application verra.
		expect(routeRequest(request('/admin/../contact'))).toBe('pages');
		expect(routeRequest(request('/contact/../admin/login'))).toBe('app');
		// Variantes qu'aucune route des pages ne sert : au pire une page introuvable, rien d'exposé.
		for (const path of ['/Admin', '/%61dmin', '//admin', '/en/admin', '/en/api/collect', '/en/lf-design']) {
			expect(routeRequest(request(path)), path).toBe('pages');
		}
	});

	it('suit le chemin des données de page et des salles en direct', () => {
		expect(routeRequest(request('/cart/__data.json'))).toBe('app');
		expect(routeRequest(request('/contact/__data.json'))).toBe('pages');
		const socket = new Request(`${ORIGIN}/api/pages/p1/room`, { headers: { upgrade: 'websocket' } });
		expect(routeRequest(socket)).toBe('app');
	});

	it('reconnaît la session sous tout préfixe de cookie, parmi plusieurs cookies', () => {
		expect(hasPrivateCookie(request('/', { cookie: '__Host-better-auth.session_token=abc' }))).toBe(true);
		expect(hasPrivateCookie(request('/', { cookie: 'lf_locale=fr; theme=dark; better-auth.session_token=abc' }))).toBe(true);
	});

	it("envoie à l'application tout envoi, même vers un fichier du build", () => {
		expect(routeRequest(request('/_app/immutable/entry/start.js', { method: 'POST' }))).toBe('app');
	});

	it('sert les fichiers du build depuis les pages, connecté ou non', () => {
		expect(routeRequest(request('/_app/immutable/entry/start.js'))).toBe('pages');
		expect(routeRequest(request('/_app/immutable/assets/0.css', { cookie: 'better-auth.session_token=abc' }))).toBe('pages');
		expect(routeRequest(request('/_app/version.json'))).toBe('pages');
	});
});
