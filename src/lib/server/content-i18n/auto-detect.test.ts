import { describe, expect, it } from 'vitest';
import {
	handleManualLangPick,
	isBotUserAgent,
	parseAcceptLanguage,
	pickAutoRedirectTarget,
	readLangPrefCookie
} from './auto-detect';

describe('auto-detect language redirection', () => {
	it('parses Accept-Language sorted by q-value without duplicates', () => {
		expect(parseAcceptLanguage('en-GB,en;q=0.9,fr-FR;q=0.8,de;q=0.95')).toEqual(['en', 'de', 'fr']);
		expect(parseAcceptLanguage('fr;q=0, en-US;q=0.7')).toEqual(['en']);
		expect(parseAcceptLanguage(null)).toEqual([]);
	});

	it('redirects an English visitor on / to /en when autoDetectLanguage is enabled', () => {
		const target = pickAutoRedirectTarget({
			pathname: '/',
			search: '',
			method: 'GET',
			accept: 'text/html,application/xhtml+xml',
			userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)',
			acceptLanguage: 'en-GB,en;q=0.9',
			cookieHeader: null,
			mainLang: 'fr',
			languages: ['en', 'de'],
			translationEnabled: true,
			autoDetectLanguage: true
		});
		expect(target).toBe('/en');
	});

	it('preserves inner paths and query string when redirecting', () => {
		const target = pickAutoRedirectTarget({
			pathname: '/contact',
			search: '?from=hero',
			method: 'GET',
			accept: 'text/html',
			userAgent: 'Mozilla/5.0',
			acceptLanguage: 'de-DE,de;q=0.9',
			cookieHeader: null,
			mainLang: 'fr',
			languages: ['en', 'de'],
			translationEnabled: true,
			autoDetectLanguage: true
		});
		expect(target).toBe('/de/contact?from=hero');
	});

	it('never redirects when autoDetectLanguage is disabled or visitor prefers mainLang', () => {
		expect(
			pickAutoRedirectTarget({
				pathname: '/',
				search: '',
				method: 'GET',
				accept: 'text/html',
				userAgent: 'Mozilla/5.0',
				acceptLanguage: 'en-GB',
				cookieHeader: null,
				mainLang: 'fr',
				languages: ['en'],
				translationEnabled: true,
				autoDetectLanguage: false
			})
		).toBeNull();

		expect(
			pickAutoRedirectTarget({
				pathname: '/',
				search: '',
				method: 'GET',
				accept: 'text/html',
				userAgent: 'Mozilla/5.0',
				acceptLanguage: 'fr-FR,fr;q=0.9,en;q=0.8',
				cookieHeader: null,
				mainLang: 'fr',
				languages: ['en'],
				translationEnabled: true,
				autoDetectLanguage: true
			})
		).toBeNull();
	});

	it('never redirects SEO crawlers or paths already prefixed with a language', () => {
		expect(isBotUserAgent('Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)')).toBe(true);
		expect(
			pickAutoRedirectTarget({
				pathname: '/',
				search: '',
				method: 'GET',
				accept: 'text/html',
				userAgent: 'Googlebot/2.1',
				acceptLanguage: 'en-US',
				cookieHeader: null,
				mainLang: 'fr',
				languages: ['en'],
				translationEnabled: true,
				autoDetectLanguage: true
			})
		).toBeNull();

		expect(
			pickAutoRedirectTarget({
				pathname: '/en/about',
				search: '',
				method: 'GET',
				accept: 'text/html',
				userAgent: 'Mozilla/5.0',
				acceptLanguage: 'de-DE',
				cookieHeader: null,
				mainLang: 'fr',
				languages: ['en', 'de'],
				translationEnabled: true,
				autoDetectLanguage: true
			})
		).toBeNull();
	});

	it('honors the manual lf_lang cookie to avoid redirect loops', () => {
		expect(readLangPrefCookie('other=1; lf_lang=fr; foo=bar')).toBe('fr');
		expect(
			pickAutoRedirectTarget({
				pathname: '/',
				search: '',
				method: 'GET',
				accept: 'text/html',
				userAgent: 'Mozilla/5.0',
				acceptLanguage: 'en-GB',
				cookieHeader: 'lf_lang=fr',
				mainLang: 'fr',
				languages: ['en'],
				translationEnabled: true,
				autoDetectLanguage: true
			})
		).toBeNull();
	});

	it('handles manual ?lf_lang=fr pick with clean 302 and cookie', () => {
		const resp = handleManualLangPick(new URL('https://example.com/contact?lf_lang=fr&ref=nav'));
		expect(resp).not.toBeNull();
		expect(resp?.status).toBe(302);
		expect(resp?.headers.get('location')).toBe('/contact?ref=nav');
		expect(resp?.headers.get('set-cookie')).toContain('lf_lang=fr');
		expect(resp?.headers.get('cache-control')).toBe('private, no-store');
	});
});
