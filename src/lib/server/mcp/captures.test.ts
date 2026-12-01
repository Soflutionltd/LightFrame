import { describe, expect, it, vi } from 'vitest';
import { memoryD1 } from '../../../test/memory-d1';
import { CAPTURES_PER_HOUR, MAX_CAPTURE_BYTES, PLAN_LIMIT_REASON, capturePage, reserveCaptures, type CaptureBrowser } from './captures';

// Les captures signent un lien d'aperçu : la base du serveur, lue pour les retraits, n'est pas en jeu ici.
vi.mock('#lib/db/server.js', () => ({ getServerD1: vi.fn(() => null) }));

const fresh = () => memoryD1(['0037_assistant_captures.sql']);
const NOON = new Date('2026-11-26T12:10:00.000Z');

describe('plafond de captures par site et par heure', () => {
	it('réserve jusqu’au plafond, puis refuse sans rien compter', async () => {
		const db = fresh();
		for (let taken = 0; taken < CAPTURES_PER_HOUR; taken += 2) expect(await reserveCaptures(db, 'villart', 2, NOON)).toBe(true);
		expect(await reserveCaptures(db, 'villart', 1, NOON)).toBe(false);
		expect(await reserveCaptures(db, 'villart', 1, NOON)).toBe(false);
	});

	it('compte chaque site à part', async () => {
		const db = fresh();
		expect(await reserveCaptures(db, 'villart', CAPTURES_PER_HOUR, NOON)).toBe(true);
		expect(await reserveCaptures(db, 'autre', 2, NOON)).toBe(true);
	});

	it('repart à zéro à l’heure suivante', async () => {
		const db = fresh();
		expect(await reserveCaptures(db, 'villart', CAPTURES_PER_HOUR, NOON)).toBe(true);
		expect(await reserveCaptures(db, 'villart', 2, new Date('2026-11-26T13:00:00.000Z'))).toBe(true);
	});

	it('refuse une demande qui dépasserait, même si une plus petite passerait', async () => {
		const db = fresh();
		expect(await reserveCaptures(db, 'villart', CAPTURES_PER_HOUR - 1, NOON)).toBe(true);
		expect(await reserveCaptures(db, 'villart', 2, NOON)).toBe(false);
		expect(await reserveCaptures(db, 'villart', 1, NOON)).toBe(true);
	});
});

describe('capture d’une page en aperçu', () => {
	const input = { origin: 'https://site.example', path: '/artistes/hom', previewToken: 'jeton', screen: 'phone' as const, fullPage: true };

	function browserAnswering(response: Response) {
		const asked: BrowserRunScreenshotOptions[] = [];
		const browser: CaptureBrowser = {
			quickAction: async (_action, options) => {
				asked.push(options);
				return response;
			}
		};
		return { browser, asked };
	}

	it('ouvre la page avec le cookie d’aperçu, à la taille d’un téléphone', async () => {
		const { browser, asked } = browserAnswering(new Response(new Uint8Array([255, 216, 255])));
		const outcome = await capturePage(browser, input);
		expect(outcome).toEqual({ ok: true, data: btoa(String.fromCharCode(255, 216, 255)), mimeType: 'image/jpeg' });
		expect(asked[0]).toMatchObject({ url: 'https://site.example/artistes/hom?lf-bare=1' });
		expect(asked[0].cookies?.[0]).toMatchObject({ name: 'lf_preview', value: 'jeton', url: 'https://site.example' });
		expect(asked[0].viewport).toMatchObject({ width: 375, height: 812, isMobile: true });
		expect(asked[0].screenshotOptions).toMatchObject({ type: 'jpeg', fullPage: true });
	});

	it('dit pourquoi quand le navigateur refuse', async () => {
		const { browser } = browserAnswering(new Response('panne', { status: 503 }));
		expect(await capturePage(browser, input)).toEqual({ ok: false, reason: 'the browser answered 503' });
	});

	it('reconnaît la limite du forfait Cloudflare', async () => {
		const { browser } = browserAnswering(new Response('quota', { status: 429 }));
		expect(await capturePage(browser, input)).toEqual({ ok: false, reason: PLAN_LIMIT_REASON, limited: true });
	});

	it('refuse une image trop lourde et propose le haut de page', async () => {
		const { browser } = browserAnswering(new Response(new Uint8Array(MAX_CAPTURE_BYTES + 1)));
		const outcome = await capturePage(browser, input);
		expect(outcome).toEqual({ ok: false, reason: 'the full page is too heavy for one image: call again with full_page false' });
	});
});
