import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { APP_ROUTES, PAGES_ROUTES } from '../../../scripts/build/route-targets.mjs';
import { APP_PATH_PREFIXES, isAppPath } from './app-paths.js';

const AUTH_GROUP = fileURLToPath(new URL('../../routes/(auth)', import.meta.url));

describe("adresses de l'application", () => {
	it('suivent le classement des routes, groupe (auth) compris', () => {
		const authPaths = readdirSync(AUTH_GROUP, { withFileTypes: true })
			.filter((entry) => entry.isDirectory())
			.map((entry) => `/${entry.name}`);
		const appPaths = APP_ROUTES.filter((entry) => entry !== '(auth)').map((entry) => `/${entry}`);
		// Un même préfixe peut venir des deux côtés (`/oauth` : groupe (auth) et dossier à la racine).
		expect([...APP_PATH_PREFIXES].sort()).toEqual([...new Set([...authPaths, ...appPaths])].sort());
	});

	it("ne couvrent aucune page publique", () => {
		const pageDirs = PAGES_ROUTES.filter((entry) => !entry.startsWith('+') && !entry.startsWith('['));
		for (const entry of pageDirs) expect(isAppPath(`/${entry}`)).toBe(false);
	});

	it('reconnaissent une adresse avec ou sans langue, sans confondre les préfixes', () => {
		expect(isAppPath('/cart')).toBe(true);
		expect(isAppPath('/en/cart')).toBe(true);
		expect(isAppPath('/admin/login')).toBe(true);
		expect(isAppPath('/api/shop/quote')).toBe(true);
		expect(isAppPath('/cartes-postales')).toBe(false);
		expect(isAppPath('/en/contact')).toBe(false);
		expect(isAppPath('/')).toBe(false);
	});
});
