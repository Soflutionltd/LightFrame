import { describe, expect, it } from 'vitest';
import {
	activeLinkedScreens,
	findLinkedScreenBySlug,
	isLinkedScreenTrashed,
	LINKED_SCREEN_LABEL_MAX,
	LINKED_SCREEN_PATH_MAX,
	LINKED_SCREENS_MAX,
	LinkedScreenError,
	linkedScreenSlug,
	parseLinkedScreens,
	trashedLinkedScreens,
	validateLinkedScreen,
	validateLinkedScreens,
	type LinkedScreenIssue
} from './linked-screens';

function issueOf(run: () => unknown): LinkedScreenIssue | null {
	try {
		run();
		return null;
	} catch (error) {
		if (error instanceof LinkedScreenError) return error.issue;
		throw error;
	}
}

const screen = (path: string, label = 'Catalogue') => ({ label, path });

describe('validateLinkedScreen', () => {
	it('accepte un chemin absolu du même hôte et nettoie les bords du libellé', () => {
		expect(validateLinkedScreen({ label: '  Catalogue ', path: '/admin/catalogue' })).toEqual({
			label: 'Catalogue',
			path: '/admin/catalogue'
		});
		expect(validateLinkedScreen(screen('/'))).toEqual(screen('/'));
		expect(validateLinkedScreen(screen('/admin/catalogue/'))).toEqual(screen('/admin/catalogue/'));
		expect(validateLinkedScreen(screen('/admin/catalogue?vue=liste#haut'))).toEqual(screen('/admin/catalogue?vue=liste#haut'));
	});

	it('ne garde que le libellé, le chemin et les métadonnées connues', () => {
		expect(validateLinkedScreen({ label: 'Catalogue', path: '/admin/catalogue', icon: 'x' })).toEqual(screen('/admin/catalogue'));
		expect(
			validateLinkedScreen({
				label: 'Catalogue',
				path: '/admin/catalogue',
				version: ' 1.2.3 ',
				installedAt: '2026-12-10T00:00:00.000Z',
				manifestPath: '/admin/catalogue',
				minCoreVersion: '1.9.0'
			})
		).toEqual({
			label: 'Catalogue',
			path: '/admin/catalogue',
			version: '1.2.3',
			installedAt: '2026-12-10T00:00:00.000Z',
			manifestPath: '/admin/catalogue',
			minCoreVersion: '1.9.0'
		});
		expect(issueOf(() => validateLinkedScreen({ ...screen('/admin/catalogue'), version: 'pas-semver' }))).toBe(
			'version_invalid'
		);
		expect(issueOf(() => validateLinkedScreen({ ...screen('/admin/catalogue'), installedAt: 'invalide' }))).toBe(
			'installed_at_invalid'
		);
	});

	it('garde le réglage « hors de la barre latérale », et rien quand l’écran y est affiché', () => {
		expect(validateLinkedScreen({ ...screen('/admin/catalogue'), sidebar: false })).toEqual({ ...screen('/admin/catalogue'), sidebar: false });
		expect(validateLinkedScreen({ ...screen('/admin/catalogue'), sidebar: true })).toEqual(screen('/admin/catalogue'));
		expect(validateLinkedScreen({ ...screen('/admin/catalogue'), sidebar: undefined })).toEqual(screen('/admin/catalogue'));
	});

	it('refuse un réglage de barre latérale qui n’est pas un booléen', () => {
		for (const sidebar of ['false', 0, null, {}]) {
			expect(issueOf(() => validateLinkedScreen({ ...screen('/admin/catalogue'), sidebar }))).toBe('sidebar_invalid');
		}
	});

	it('refuse ce qui n’est pas un objet', () => {
		for (const value of [null, undefined, 'x', 3, ['Catalogue', '/admin/catalogue']]) {
			expect(issueOf(() => validateLinkedScreen(value))).toBe('not_an_object');
		}
	});

	it('refuse un libellé vide, trop long ou avec un caractère de contrôle', () => {
		expect(issueOf(() => validateLinkedScreen(screen('/a', '')))).toBe('label_empty');
		expect(issueOf(() => validateLinkedScreen(screen('/a', '   ')))).toBe('label_empty');
		expect(issueOf(() => validateLinkedScreen({ label: 12, path: '/a' }))).toBe('label_empty');
		expect(issueOf(() => validateLinkedScreen(screen('/a', 'x'.repeat(LINKED_SCREEN_LABEL_MAX + 1))))).toBe('label_too_long');
		expect(issueOf(() => validateLinkedScreen(screen('/a', 'x'.repeat(LINKED_SCREEN_LABEL_MAX))))).toBeNull();
		expect(issueOf(() => validateLinkedScreen(screen('/a', 'Cata\nlogue')))).toBe('label_invalid');
	});

	it('refuse un chemin absent ou trop long', () => {
		expect(issueOf(() => validateLinkedScreen({ label: 'Catalogue' }))).toBe('path_empty');
		expect(issueOf(() => validateLinkedScreen(screen('')))).toBe('path_empty');
		expect(issueOf(() => validateLinkedScreen(screen(`/${'a'.repeat(LINKED_SCREEN_PATH_MAX)}`)))).toBe('path_too_long');
		expect(issueOf(() => validateLinkedScreen(screen(`/${'a'.repeat(LINKED_SCREEN_PATH_MAX - 1)}`)))).toBeNull();
	});

	it('refuse tout chemin qui ne reste pas sur le même hôte ou que le navigateur réécrirait', () => {
		const refused = [
			'admin/catalogue',
			'//autre.example/admin',
			'/admin//catalogue',
			'https://autre.example/admin',
			'javascript:alert(1)',
			'/\\autre.example',
			'/admin\\catalogue',
			'/admin/../secret',
			'/admin/..',
			'/admin/%2e%2e/secret',
			'/admin/./catalogue',
			'/admin/cata logue',
			' /admin/catalogue',
			'/admin/catalogue ',
			'/admin/cata\tlogue',
			'/admin/cata\nlogue',
			'/admin/cata\u0000logue',
			'/admin/réservations',
			'/admin?retour=https://autre.example'
		];
		for (const path of refused) {
			expect(issueOf(() => validateLinkedScreen(screen(path))), path).toBe('path_invalid');
		}
	});
});

describe('validateLinkedScreens', () => {
	it('rend la liste dans l’ordre donné', () => {
		expect(validateLinkedScreens([screen('/admin/b', 'B'), screen('/admin/a', 'A')])).toEqual([
			screen('/admin/b', 'B'),
			screen('/admin/a', 'A')
		]);
		expect(validateLinkedScreens([])).toEqual([]);
	});

	it('refuse une valeur qui n’est pas une liste', () => {
		expect(issueOf(() => validateLinkedScreens('[]'))).toBe('not_a_list');
		expect(issueOf(() => validateLinkedScreens(null))).toBe('not_a_list');
		expect(issueOf(() => validateLinkedScreens({}))).toBe('not_a_list');
	});

	it(`refuse plus de ${LINKED_SCREENS_MAX} écrans`, () => {
		const many = (count: number) => Array.from({ length: count }, (_, index) => screen(`/admin/ecran-${index}`));
		expect(issueOf(() => validateLinkedScreens(many(LINKED_SCREENS_MAX)))).toBeNull();
		expect(issueOf(() => validateLinkedScreens(many(LINKED_SCREENS_MAX + 1)))).toBe('too_many');
	});

	it('refuse deux écrans au même chemin', () => {
		expect(issueOf(() => validateLinkedScreens([screen('/admin/a', 'A'), screen('/admin/a', 'B')]))).toBe('path_duplicate');
	});

	it('refuse toute la liste dès qu’un écran est invalide, sans rien corriger', () => {
		expect(issueOf(() => validateLinkedScreens([screen('/admin/a'), screen('//autre.example')]))).toBe('path_invalid');
		expect(() => validateLinkedScreens([screen('/admin/a'), screen('/b', '')])).toThrow(LinkedScreenError);
	});
});

describe('parseLinkedScreens', () => {
	it('ne rend que les écrans valides, sans doublon de chemin', () => {
		expect(
			parseLinkedScreens([screen('/admin/a', 'A'), screen('//autre.example'), null, screen('/admin/a', 'Bis'), screen('/admin/b', 'B')])
		).toEqual([screen('/admin/a', 'A'), screen('/admin/b', 'B')]);
	});

	it('relit le réglage de barre latérale et écarte un écran dont le réglage est abîmé', () => {
		expect(
			parseLinkedScreens([{ ...screen('/admin/a', 'A'), sidebar: false }, { ...screen('/admin/b', 'B'), sidebar: 'non' }, screen('/admin/c', 'C')])
		).toEqual([{ ...screen('/admin/a', 'A'), sidebar: false }, screen('/admin/c', 'C')]);
	});

	it('refuse une valeur qui n’est pas une liste', () => {
		expect(issueOf(() => parseLinkedScreens('x'))).toBe('not_a_list');
		expect(issueOf(() => parseLinkedScreens(undefined))).toBe('not_a_list');
	});

	it('sépare les écrans actifs et ceux de la corbeille, et rejette une date trashedAt invalide', () => {
		const iso = '2026-12-08T15:30:00.000Z';
		const list = validateLinkedScreens([
			screen('/admin/a', 'A'),
			{ ...screen('/admin/b', 'B'), trashedAt: iso, sidebar: false }
		]);
		expect(activeLinkedScreens(list)).toEqual([screen('/admin/a', 'A')]);
		expect(trashedLinkedScreens(list)).toEqual([{ ...screen('/admin/b', 'B'), trashedAt: iso, sidebar: false }]);
		expect(isLinkedScreenTrashed(list[0])).toBe(false);
		expect(isLinkedScreenTrashed(list[1])).toBe(true);
		expect(issueOf(() => validateLinkedScreen({ ...screen('/admin/b', 'B'), trashedAt: 'pas-une-date' }))).toBe(
			'trashed_at_invalid'
		);
	});
});

describe('linkedScreenSlug & findLinkedScreenBySlug', () => {
	it('dérive un slug propre depuis le chemin et le déduplique si deux écrans ont le même dernier segment', () => {
		const screens = [
			screen('/admin/catalogue', 'Catalogue'),
			screen('/admin/publications', 'Publications'),
			screen('/app/catalogue', 'Autre catalogue')
		];
		expect(linkedScreenSlug(screens[0], screens)).toBe('catalogue');
		expect(linkedScreenSlug(screens[1], screens)).toBe('publications');
		expect(linkedScreenSlug(screens[2], screens)).toBe('catalogue-2');

		expect(findLinkedScreenBySlug(screens, 'catalogue')).toEqual(screens[0]);
		expect(findLinkedScreenBySlug(screens, 'publications')).toEqual(screens[1]);
		expect(findLinkedScreenBySlug(screens, 'catalogue-2')).toEqual(screens[2]);
		expect(findLinkedScreenBySlug(screens, 'inconnu')).toBeNull();
	});

	it('ignore les écrans en corbeille lors de la résolution par slug', () => {
		const screens = [
			{ ...screen('/admin/catalogue', 'Catalogue'), trashedAt: '2026-12-08T15:30:00.000Z' },
			screen('/admin/publications', 'Publications')
		];
		expect(findLinkedScreenBySlug(screens, 'catalogue')).toBeNull();
		expect(findLinkedScreenBySlug(screens, 'publications')).toEqual(screens[1]);
	});

	it('valide publicPreviewPath et les sections structurées (content, catalog, visual, engine)', () => {
		const valid = validateLinkedScreen({
			label: 'Questionnaire',
			path: '/admin/quiz',
			publicPreviewPath: '/questionnaire',
			sections: [
				{ kind: 'content', label: 'Contenus', path: '/admin/quiz/contenus' },
				{ kind: 'catalog', label: 'Catalogue', path: '/admin/quiz/catalogue' },
				{ kind: 'visual', label: 'Visuel', path: '/admin/quiz/visuel', aiToolsEndpoint: '/admin/quiz/api/visual' },
				{ kind: 'engine', label: 'Moteur', path: '/admin/quiz/moteur' }
			]
		});
		expect(valid.publicPreviewPath).toBe('/questionnaire');
		expect(valid.sections).toHaveLength(4);
		expect(valid.sections?.[2]?.aiToolsEndpoint).toBe('/admin/quiz/api/visual');

		expect(issueOf(() => validateLinkedScreen({ label: 'Quiz', path: '/admin/quiz', publicPreviewPath: '//evil.example/x' }))).toBe(
			'path_invalid'
		);
		expect(
			issueOf(() =>
				validateLinkedScreen({
					label: 'Quiz',
					path: '/admin/quiz',
					sections: [{ kind: 'unknown', label: 'X', path: '/admin/quiz/x' }]
				})
			)
		).toBe('not_an_object');
	});
});
