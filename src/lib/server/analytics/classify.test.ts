import { describe, expect, it } from 'vitest';
import {
	attribute,
	channelOf,
	daysBetween,
	isBot,
	linkKind,
	localTime,
	maskContactDetails,
	normalizeLanguage,
	parseUserAgent,
	sanitizeHref,
	screenSize,
	shiftDay,
	sourceFromHost
} from './classify';

const IPHONE =
	'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const IPHONE_26 =
	'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1';
const MAC_CHROME =
	'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36';
const WINDOWS_EDGE =
	'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36 Edg/141.0.0.0';
const ANDROID_TABLET =
	'Mozilla/5.0 (Linux; Android 14; SM-X710) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36';
const ANDROID_REDUCED =
	'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Mobile Safari/537.36';
const SAMSUNG_INTERNET =
	'Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/26.0 Chrome/122.0.0.0 Mobile Safari/537.36';
const PIXEL_FIREFOX = 'Mozilla/5.0 (Android 15; Mobile; rv:131.0) Gecko/131.0 Firefox/131.0';
const INSTAGRAM_IOS =
	'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 339.0.3.12.91 (iPhone15,3; iOS 17_5; fr_FR; fr; scale=3.00; 1290x2796; 618227429)';

const SITE = 'galerie-exemple.fr';

describe('parseUserAgent', () => {
	it('reconnaît appareil, marque, navigateur et système avec leurs versions', () => {
		expect(parseUserAgent(IPHONE)).toEqual({
			device: 'mobile',
			brand: 'Apple',
			model: 'iPhone',
			browser: 'Safari',
			browserVersion: '18',
			os: 'iOS',
			osVersion: '18.0'
		});
		expect(parseUserAgent(MAC_CHROME)).toMatchObject({ device: 'desktop', browser: 'Chrome', os: 'macOS', osVersion: null });
		expect(parseUserAgent(WINDOWS_EDGE)).toMatchObject({ browser: 'Edge', browserVersion: '141', os: 'Windows', osVersion: null });
		expect(parseUserAgent(ANDROID_TABLET)).toMatchObject({ device: 'tablet', brand: 'Samsung', model: 'SM-X710', osVersion: '14' });
	});

	it('lit la version d’iOS dans celle de Safari quand le système est figé', () => {
		expect(parseUserAgent(IPHONE_26).osVersion).toBe('26');
	});

	it('complète le user-agent réduit de Chrome par les indications du navigateur', () => {
		expect(parseUserAgent(ANDROID_REDUCED)).toMatchObject({ brand: null, model: null, osVersion: null });
		expect(parseUserAgent(ANDROID_REDUCED, { model: 'Pixel 8', platformVersion: '15.0.0' })).toMatchObject({
			brand: 'Google',
			model: 'Pixel 8',
			osVersion: '15'
		});
		expect(parseUserAgent(WINDOWS_EDGE, { platformVersion: '15.0.0' }).osVersion).toBe('11');
		expect(parseUserAgent(WINDOWS_EDGE, { platformVersion: '10.0.0' }).osVersion).toBe('10');
		expect(parseUserAgent(MAC_CHROME, { platformVersion: '15.1.0' }).osVersion).toBe('15');
	});

	it('garde la référence des autres navigateurs Android', () => {
		expect(parseUserAgent(SAMSUNG_INTERNET)).toMatchObject({
			device: 'mobile',
			brand: 'Samsung',
			model: 'SM-S918B',
			browser: 'Samsung Internet',
			browserVersion: '26'
		});
		expect(parseUserAgent(PIXEL_FIREFOX)).toMatchObject({ browser: 'Firefox', model: null, osVersion: '15' });
	});

	it('reconnaît les navigateurs intégrés aux réseaux sociaux', () => {
		expect(parseUserAgent(INSTAGRAM_IOS)).toMatchObject({ browser: 'Instagram (app)', os: 'iOS', osVersion: '17.5' });
	});
});

describe('isBot', () => {
	it('écarte robots, aperçus de liens et clients HTTP', () => {
		expect(isBot('Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)')).toBe(true);
		expect(isBot('facebookexternalhit/1.1')).toBe(true);
		expect(isBot('curl/8.7.1')).toBe(true);
		expect(isBot('')).toBe(true);
		expect(isBot(IPHONE)).toBe(false);
		expect(isBot(INSTAGRAM_IOS)).toBe(false);
	});
});

describe('sourceFromHost', () => {
	it('regroupe les domaines d’un même réseau', () => {
		expect(sourceFromHost('l.facebook.com')).toBe('Facebook');
		expect(sourceFromHost('www.google.fr')).toBe('Google');
		expect(sourceFromHost('lm.facebook.com')).toBe('Facebook');
		expect(sourceFromHost('t.co')).toBe('X');
		expect(sourceFromHost('chatgpt.com')).toBe('ChatGPT');
		expect(sourceFromHost('www.artnews.com')).toBe('artnews.com');
	});

	it('ne confond pas un domaine qui contient le nom d’un réseau', () => {
		expect(sourceFromHost('notfacebook.com')).toBe('notfacebook.com');
	});
});

describe('attribute', () => {
	it('donne la priorité aux paramètres UTM', () => {
		const result = attribute(
			new URL(
				'https://galerie-exemple.fr/?utm_source=ig&utm_medium=Paid&utm_campaign=Vernissage&utm_term=art&utm_content=video'
			),
			'https://l.facebook.com/',
			SITE
		);
		expect(result).toEqual({
			referrer: 'l.facebook.com',
			source: 'Instagram',
			channel: 'paid_social',
			utmMedium: 'paid',
			utmCampaign: 'Vernissage',
			utmTerm: 'art',
			utmContent: 'video',
			clickNetwork: null
		});
	});

	it('reconnaît un clic publicitaire sans UTM', () => {
		const result = attribute(new URL('https://galerie-exemple.fr/?gclid=abc'), '', SITE);
		expect(result.source).toBe('Google');
		expect(result.clickNetwork).toBe('google_ads');
		expect(result.channel).toBe('paid_search');
	});

	it('ne prend pas un lien Facebook ordinaire pour une publicité', () => {
		const result = attribute(new URL('https://galerie-exemple.fr/?fbclid=xyz'), 'https://l.facebook.com/', SITE);
		expect(result.channel).toBe('organic_social');
	});

	it('distingue accès direct et navigation interne', () => {
		expect(attribute(new URL('https://galerie-exemple.fr/'), '', SITE)).toMatchObject({ source: 'Direct', channel: 'direct' });
		expect(attribute(new URL('https://galerie-exemple.fr/a'), 'https://galerie-exemple.fr/', SITE)).toMatchObject({
			source: null,
			channel: null
		});
	});

	it('ignore un référent qui n’est pas une adresse web', () => {
		expect(attribute(new URL('https://galerie-exemple.fr/'), 'android-app://com.slack', SITE).source).toBe('Direct');
	});
});

describe('channelOf', () => {
	it('classe les visites comme Google Analytics', () => {
		expect(channelOf('Google', null, null, false)).toBe('organic_search');
		expect(channelOf('Bing', 'cpc', null, true)).toBe('paid_search');
		expect(channelOf('Facebook', 'cpc', null, true)).toBe('paid_social');
		expect(channelOf('TikTok', null, 'tiktok', false)).toBe('paid_social');
		expect(channelOf('Newsletter', 'email', null, true)).toBe('email');
		expect(channelOf('ChatGPT', null, null, false)).toBe('ai');
		expect(channelOf('artnews.com', null, null, false)).toBe('referral');
		expect(channelOf('salon', 'display', null, true)).toBe('display');
		expect(channelOf('salon', 'print', null, true)).toBe('other');
	});
});

describe('sanitizeHref et linkKind', () => {
	it('ne garde aucune adresse e-mail ni numéro de téléphone', () => {
		expect(sanitizeHref('mailto:contact@galerie-exemple.fr?subject=x', SITE)).toBe('mailto:');
		expect(sanitizeHref('tel:+33600000000', SITE)).toBe('tel:');
	});

	it('garde le chemin, sans paramètres', () => {
		expect(sanitizeHref('https://galerie-exemple.fr/oeuvres?email=a@b.c', SITE)).toBe('/oeuvres');
		expect(sanitizeHref('https://www.instagram.com/galerie-exemple/?hl=fr', SITE)).toBe('instagram.com/galerie-exemple/');
		expect(sanitizeHref('javascript:alert(1)', SITE)).toBeNull();
	});

	it('reconnaît contacts, téléchargements et liens sortants', () => {
		expect(linkKind('mailto:')).toBe('email');
		expect(linkKind('tel:')).toBe('phone');
		expect(linkKind('wa.me/33600000000')).toBe('whatsapp');
		expect(linkKind('/catalogue-2026.pdf')).toBe('download');
		expect(linkKind('instagram.com/galerie-exemple/')).toBe('outbound');
		expect(linkKind('/oeuvres')).toBe('internal');
		expect(linkKind(null)).toBeNull();
	});
});

describe('maskContactDetails', () => {
	it('masque adresses e-mail et numéros de téléphone dans un libellé', () => {
		expect(maskContactDetails('Écrire à contact@galerie-exemple.fr')).toBe('Écrire à [e-mail]');
		expect(maskContactDetails('Appeler le +33 6 12 34 56 78')).toBe('Appeler le [téléphone]');
		expect(maskContactDetails('01.42.00.00.00')).toBe('[téléphone]');
	});

	it('laisse intacts les libellés ordinaires, années comprises', () => {
		expect(maskContactDetails('Voir les œuvres 2026')).toBe('Voir les œuvres 2026');
		expect(maskContactDetails('Exposition 2025-2026')).toBe('Exposition 2025-2026');
	});
});

describe('langue, écran et heure locale', () => {
	it('normalise la langue et refuse les valeurs invalides', () => {
		expect(normalizeLanguage('fr-fr')).toBe('fr-FR');
		expect(normalizeLanguage('EN')).toBe('en');
		expect(normalizeLanguage('<script>')).toBeNull();
	});

	it('garde une résolution plausible seulement', () => {
		expect(screenSize(393, 852)).toBe('393×852');
		expect(screenSize(0, 852)).toBeNull();
		expect(screenSize(undefined, 852)).toBeNull();
	});

	it('donne l’heure et le jour du visiteur dans son fuseau', () => {
		const date = new Date('2026-10-26T23:30:00Z');
		expect(localTime(date, 'Europe/Paris')).toEqual({ hour: 0, weekday: 1 });
		expect(localTime(date, 'America/New_York')).toEqual({ hour: 19, weekday: 0 });
		expect(localTime(date, 'Pas/UnFuseau')).toEqual({ hour: 23, weekday: 0 });
	});
});

describe('jours', () => {
	it('traverse mois et années en UTC', () => {
		expect(shiftDay('2026-01-01', -1)).toBe('2025-12-31');
		expect(shiftDay('2026-10-27', -89)).toBe('2026-07-30');
		expect(daysBetween('2026-10-01', '2026-10-28')).toBe(28);
	});
});
