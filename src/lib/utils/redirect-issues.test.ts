import { describe, expect, it } from 'vitest';
import {
	checkCandidate,
	detectRedirectIssues,
	fixFor,
	parseBulkRedirects,
	suggestDestination,
	type RedirectRow
} from './redirect-issues';

const row = (id: string, from: string, to: string, extra: Partial<RedirectRow> = {}): RedirectRow => ({
	id,
	from_path: from,
	to_path: to,
	hits: 0,
	created_at: `2026-01-0${id.length}T00:00:00Z`,
	...extra
});

const LIVE = ['/contact', '/services', '/blog/bienvenue', '/%C3%A9quipe'];

describe('detectRedirectIssues', () => {
	it('ne signale rien pour une redirection vers une page en ligne ou une adresse externe', () => {
		const issues = detectRedirectIssues([row('a', '/ancien', '/contact'), row('b', '/x', 'https://example.org/page/')], LIVE);
		expect(issues.size).toBe(0);
	});

	it('la racine du site existe toujours', () => {
		expect(detectRedirectIssues([row('a', '/vieux', '/')], []).size).toBe(0);
	});

	it('repère une chaîne et propose de pointer directement vers la fin', () => {
		const rows = [row('a', '/a', '/b'), row('b', '/b', '/c?x=1'), row('c', '/c', '/contact')];
		const issues = detectRedirectIssues(rows, LIVE);
		expect(issues.get('a')?.[0]).toEqual({ code: 'chain', fix: { kind: 'retarget', to: '/contact' }, path: ['/a', '/b', '/c', '/contact'] });
		expect(issues.get('b')?.[0].fix).toEqual({ kind: 'retarget', to: '/contact' });
		expect(issues.has('c')).toBe(false);
	});

	it('une page en ligne arrête la chaîne : la redirection qui en part ne s’applique pas', () => {
		const rows = [row('a', '/a', '/contact'), row('b', '/contact', '/services')];
		const issues = detectRedirectIssues(rows, LIVE);
		expect(issues.has('a')).toBe(false);
		expect(issues.get('b')?.[0]).toEqual({ code: 'shadowed', fix: { kind: 'delete' } });
	});

	it('repère une boucle sans proposer de correction automatique', () => {
		const rows = [row('a', '/a', '/b'), row('b', '/b', '/a')];
		const issues = detectRedirectIssues(rows, LIVE);
		expect(issues.get('a')?.[0]).toMatchObject({ code: 'loop', fix: null, path: ['/a', '/b', '/a'] });
		expect(issues.get('b')?.[0].code).toBe('loop');
	});

	it('repère une destination qui n’existe pas', () => {
		expect(detectRedirectIssues([row('a', '/a', '/nulle-part')], LIVE).get('a')).toEqual([{ code: 'missing_target', fix: null }]);
	});

	it('corrige la barre finale de la destination', () => {
		const issues = detectRedirectIssues([row('a', '/a', '/contact/?ref=1')], LIVE);
		expect(issues.get('a')).toEqual([{ code: 'trailing_slash', fix: { kind: 'retarget', to: '/contact?ref=1' } }]);
	});

	it('corrige les majuscules de la destination, encodage compris', () => {
		const issues = detectRedirectIssues([row('a', '/a', '/Contact/'), row('b', '/b', '/%c3%a9QUIPE')], LIVE);
		expect(issues.get('a')).toEqual([{ code: 'uppercase', fix: { kind: 'retarget', to: '/contact' } }]);
		expect(issues.get('b')?.[0].fix).toEqual({ kind: 'retarget', to: '/%C3%A9quipe' });
	});

	it('garde le doublon le plus visité et propose de supprimer l’autre', () => {
		const rows = [row('a', '/vieux/', '/contact', { hits: 1 }), row('b', '/vieux', '/services', { hits: 9 })];
		const issues = detectRedirectIssues(rows, LIVE);
		expect(issues.get('a')).toEqual([{ code: 'duplicate', fix: { kind: 'delete' } }]);
		expect(issues.has('b')).toBe(false);
	});

	it('à visites égales, garde la plus ancienne', () => {
		const rows = [row('bb', '/v', '/contact'), row('a', '/v/', '/services')];
		expect([...detectRedirectIssues(rows, LIVE).keys()]).toEqual(['bb']);
	});

	it('classe les problèmes du plus grave au moins grave', () => {
		const codes = detectRedirectIssues([row('a', '/contact', '/nulle-part')], LIVE)
			.get('a')
			?.map((issue) => issue.code);
		expect(codes).toEqual(['shadowed', 'missing_target']);
	});
});

describe('fixFor', () => {
	it('recalcule la correction sur l’état courant', () => {
		const rows = [row('a', '/a', '/b'), row('b', '/b', '/contact')];
		expect(fixFor('a', 'chain', rows, LIVE)).toEqual({ kind: 'retarget', to: '/contact' });
		expect(fixFor('a', 'chain', [row('a', '/a', '/contact')], LIVE)).toBeNull();
		expect(fixFor('a', 'loop', [row('a', '/a', '/b'), row('b', '/b', '/a')], LIVE)).toBeNull();
	});
});

describe('checkCandidate', () => {
	it('annonce la redirection remplacée sans la compter comme doublon', () => {
		const existing = row('a', '/vieux', '/services');
		const result = checkCandidate({ from: '/vieux', to: '/contact' }, [existing], LIVE);
		expect(result).toEqual({ issues: [], replaces: existing });
	});

	it('signale ce que la nouvelle redirection provoquerait', () => {
		const rows = [row('a', '/b', '/contact')];
		expect(checkCandidate({ from: '/a', to: '/b' }, rows, LIVE).issues[0]).toMatchObject({ code: 'chain', fix: { kind: 'retarget', to: '/contact' } });
		expect(checkCandidate({ from: '/contact', to: '/services' }, rows, LIVE).issues[0].code).toBe('shadowed');
		expect(checkCandidate({ from: '/contact-2', to: '/b' }, [row('a', '/b', '/contact-2')], LIVE).issues[0].code).toBe('loop');
	});
});

describe('parseBulkRedirects', () => {
	it('lit les séparateurs courants et ignore l’en-tête et les lignes vides', () => {
		const text = 'Ancienne;Nouvelle\n/a\t/b\n\n/c, /d\n"/e" -> "/f"\n/g → https://example.org\n/h /i\n# note';
		expect(parseBulkRedirects(text)).toEqual([
			{ line: 2, from: '/a', to: '/b' },
			{ line: 4, from: '/c', to: '/d' },
			{ line: 5, from: '/e', to: '/f' },
			{ line: 6, from: '/g', to: 'https://example.org' },
			{ line: 7, from: '/h', to: '/i' }
		]);
	});

	it('garde le chemin d’une ancienne adresse complète', () => {
		expect(parseBulkRedirects('https://ancien-site.example/page.html?id=2 /page')).toEqual([{ line: 1, from: '/page.html?id=2', to: '/page' }]);
	});

	it('signale une ligne illisible', () => {
		expect(parseBulkRedirects('/a /b\n/c\n/d /e /f')).toEqual([
			{ line: 1, from: '/a', to: '/b' },
			{ line: 2, raw: '/c', error: 'format' },
			{ line: 3, raw: '/d /e /f', error: 'format' }
		]);
	});

	it('plafonne le nombre de lignes', () => {
		const text = Array.from({ length: 700 }, (_, index) => `/a${index} /b`).join('\n');
		expect(parseBulkRedirects(text)).toHaveLength(500);
	});
});

describe('suggestDestination', () => {
	const pages = [
		{ path: '/', label: 'Accueil' },
		{ path: '/nos-services', label: 'Services' },
		{ path: '/contact', label: 'Contact' },
		{ path: '/a-propos', label: 'À propos' },
		{ path: '/blog/tarifs-2026', label: 'Tarifs' }
	];

	it('retrouve la même adresse à la casse près', () => {
		expect(suggestDestination('/Contact', pages)).toBe('/contact');
	});

	it('rapproche le dernier segment, extension et accents compris', () => {
		expect(suggestDestination('/old/contact.html', pages)).toBe('/contact');
		expect(suggestDestination('/services', pages)).toBe('/nos-services');
		expect(suggestDestination('/%C3%A0-propos', pages)).toBe('/a-propos');
	});

	it('ne propose rien sans candidat net', () => {
		expect(suggestDestination('/xyz', pages)).toBeNull();
		expect(suggestDestination('/', pages)).toBeNull();
		expect(suggestDestination('/tarifs', [{ path: '/tarifs-2025', label: '' }, { path: '/tarifs-2026', label: '' }])).toBeNull();
	});
});
