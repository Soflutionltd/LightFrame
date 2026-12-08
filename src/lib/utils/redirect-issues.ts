/**
 * LIGHTFRAME — Problèmes des redirections d'un site, et leur correction quand elle est sûre.
 *
 * Fonctions pures, partagées par l'administration et l'outil MCP : elles ne lisent que la liste
 * des redirections et les adresses en ligne du site. Rappel : une redirection ne s'applique
 * qu'aux adresses qui répondent 404, si bien qu'une page en ligne l'emporte toujours.
 */

export interface RedirectRow {
	id: string;
	from_path: string;
	to_path: string;
	hits?: number;
	created_at?: string;
}

export type RedirectIssueCode =
	| 'loop'
	| 'chain'
	| 'duplicate'
	| 'shadowed'
	| 'missing_target'
	| 'trailing_slash'
	| 'uppercase';

/** Correction applicable sans risque : nouvelle destination, ou suppression de la redirection. */
export type RedirectFix = { kind: 'retarget'; to: string } | { kind: 'delete' };

export interface RedirectIssue {
	code: RedirectIssueCode;
	fix: RedirectFix | null;
	/** Adresses traversées, pour une chaîne ou une boucle (départ compris). */
	path?: string[];
}

/**
 * Ordre d'affichage : ce qui casse la visite d'abord. Une redirection qui ne s'applique jamais
 * (masquée, doublon) passe avant sa destination, qui ne compte plus.
 */
const PRIORITY: Record<RedirectIssueCode, number> = {
	loop: 0,
	shadowed: 1,
	duplicate: 2,
	missing_target: 3,
	chain: 4,
	uppercase: 5,
	trailing_slash: 6
};

const MAX_HOPS = 20;

/** Chemin sans barre finale (sauf la racine). */
export function canonicalPath(path: string): string {
	return path.length > 1 ? path.replace(/\/+$/, '') || '/' : path;
}

/** Une destination interne se découpe en chemin et en suite (`?…`, `#…`) ; une adresse externe n'a pas de chemin. */
function splitTarget(target: string): { path: string; rest: string } | null {
	if (!target.startsWith('/') || target.startsWith('//')) return null;
	const cut = target.search(/[?#]/);
	return cut === -1 ? { path: target, rest: '' } : { path: target.slice(0, cut), rest: target.slice(cut) };
}

interface SiteIndex {
	live: Set<string>;
	liveByLower: Map<string, string>;
	sources: Map<string, RedirectRow>;
}

/** De plusieurs redirections au même départ, on garde la plus visitée, puis la plus ancienne. */
function keeps(candidate: RedirectRow, current: RedirectRow): boolean {
	const hits = (candidate.hits ?? 0) - (current.hits ?? 0);
	if (hits !== 0) return hits > 0;
	return (candidate.created_at ?? '') < (current.created_at ?? '');
}

function indexSite(rows: readonly RedirectRow[], livePaths: Iterable<string>): SiteIndex {
	const live = new Set<string>(['/']);
	for (const path of livePaths) live.add(canonicalPath(path));
	const liveByLower = new Map<string, string>();
	for (const path of live) if (!liveByLower.has(path.toLowerCase())) liveByLower.set(path.toLowerCase(), path);
	const sources = new Map<string, RedirectRow>();
	for (const row of rows) {
		const from = canonicalPath(row.from_path);
		const current = sources.get(from);
		if (!current || keeps(row, current)) sources.set(from, row);
	}
	return { live, liveByLower, sources };
}

/** Suit les redirections depuis `row` tant que la destination est elle-même redirigée. */
function follow(row: RedirectRow, site: SiteIndex): { hops: string[]; final: string; loop: boolean } {
	const hops = [canonicalPath(row.from_path)];
	let target = row.to_path;
	for (let step = 0; step < MAX_HOPS; step += 1) {
		const split = splitTarget(target);
		if (!split) break;
		const path = canonicalPath(split.path);
		if (site.live.has(path)) break;
		const next = site.sources.get(path);
		if (!next) break;
		if (hops.includes(path)) return { hops: [...hops, path], final: target, loop: true };
		hops.push(path);
		target = next.to_path;
	}
	return { hops, final: target, loop: false };
}

function issuesOf(row: RedirectRow, site: SiteIndex): RedirectIssue[] {
	const issues: RedirectIssue[] = [];
	const from = canonicalPath(row.from_path);

	if (site.sources.get(from) !== row) issues.push({ code: 'duplicate', fix: { kind: 'delete' } });
	if (site.live.has(from)) issues.push({ code: 'shadowed', fix: { kind: 'delete' } });

	const split = splitTarget(row.to_path);
	if (split) {
		const trail = follow(row, site);
		if (trail.loop) {
			issues.push({ code: 'loop', fix: null, path: trail.hops });
		} else if (trail.hops.length > 1) {
			issues.push({ code: 'chain', fix: { kind: 'retarget', to: trail.final }, path: [...trail.hops, trail.final] });
		} else {
			const target = canonicalPath(split.path);
			const slash = target !== split.path;
			if (site.live.has(target) || site.sources.has(target)) {
				if (slash) issues.push({ code: 'trailing_slash', fix: { kind: 'retarget', to: `${target}${split.rest}` } });
			} else {
				const lower = site.liveByLower.get(target.toLowerCase());
				if (lower) issues.push({ code: 'uppercase', fix: { kind: 'retarget', to: `${lower}${split.rest}` } });
				else issues.push({ code: 'missing_target', fix: null });
			}
		}
	}

	return issues.sort((a, b) => PRIORITY[a.code] - PRIORITY[b.code]);
}

/** Problèmes de chaque redirection (par identifiant) ; une redirection sans problème n'y figure pas. */
export function detectRedirectIssues(
	rows: readonly RedirectRow[],
	livePaths: Iterable<string>
): Map<string, RedirectIssue[]> {
	const site = indexSite(rows, livePaths);
	const found = new Map<string, RedirectIssue[]>();
	for (const row of rows) {
		const issues = issuesOf(row, site);
		if (issues.length) found.set(row.id, issues);
	}
	return found;
}

export const CANDIDATE_ID = '__candidate__';

/**
 * Problèmes d'une redirection avant son ajout. Une redirection existante au même départ sera
 * remplacée : elle est écartée de la vérification et rendue dans `replaces`.
 */
export function checkCandidate(
	candidate: { from: string; to: string },
	rows: readonly RedirectRow[],
	livePaths: Iterable<string>
): { issues: RedirectIssue[]; replaces: RedirectRow | null } {
	const from = canonicalPath(candidate.from);
	const replaces = rows.find((row) => canonicalPath(row.from_path) === from) ?? null;
	const others = rows.filter((row) => canonicalPath(row.from_path) !== from);
	const self: RedirectRow = { id: CANDIDATE_ID, from_path: from, to_path: candidate.to, hits: Number.MAX_SAFE_INTEGER };
	const issues = detectRedirectIssues([...others, self], livePaths).get(CANDIDATE_ID) ?? [];
	return { issues: issues.filter((issue) => issue.code !== 'duplicate'), replaces };
}

/** Correction d'un problème précis d'une redirection, recalculée sur l'état courant ; `null` si rien de sûr. */
export function fixFor(
	id: string,
	code: RedirectIssueCode,
	rows: readonly RedirectRow[],
	livePaths: Iterable<string>
): RedirectFix | null {
	const issue = detectRedirectIssues(rows, livePaths)
		.get(id)
		?.find((entry) => entry.code === code);
	return issue?.fix ?? null;
}

export const MAX_BULK_LINES = 500;

export type BulkLine =
	| { line: number; from: string; to: string }
	| { line: number; raw: string; error: 'format' };

/** Une adresse complète collée comme ancienne adresse : on n'en garde que le chemin. */
function sourcePath(value: string): string {
	if (/^https?:\/\//i.test(value)) {
		try {
			const url = new URL(value);
			return `${url.pathname}${url.search}`;
		} catch {
			return value;
		}
	}
	return value;
}

const looksLikeAddress = (value: string) => value.startsWith('/') || /^https?:\/\//i.test(value);
const unquote = (value: string) => value.trim().replace(/^["'«“]\s*|\s*["'»”]$/g, '');

/**
 * Lignes « ancienne nouvelle » collées d'un tableur ou d'un fichier : séparées par une tabulation,
 * une virgule, un point-virgule, une flèche ou des espaces. Une ligne d'en-tête est ignorée.
 */
export function parseBulkRedirects(text: string): BulkLine[] {
	const parsed: BulkLine[] = [];
	const lines = text.split(/\r?\n/);
	for (const [index, rawLine] of lines.entries()) {
		const raw = rawLine.trim();
		if (!raw || raw.startsWith('#')) continue;
		const parts = raw
			.split(/\s*(?:\t|;|,|=>|->|→)\s*|\s+/)
			.map(unquote)
			.filter(Boolean);
		if (parts.length === 2 && looksLikeAddress(parts[0]) && looksLikeAddress(parts[1])) {
			parsed.push({ line: index + 1, from: sourcePath(parts[0]), to: parts[1] });
		} else if (parsed.length === 0 && !parts.some(looksLikeAddress)) {
			// En-tête de colonnes (« ancienne ; nouvelle ») : rien à rediriger.
			continue;
		} else {
			parsed.push({ line: index + 1, raw, error: 'format' });
		}
		if (parsed.length >= MAX_BULK_LINES) break;
	}
	return parsed;
}

export interface SitePage {
	path: string;
	label: string;
}

const wordsOf = (segment: string): string[] => {
	let decoded = segment;
	try {
		decoded = decodeURIComponent(segment);
	} catch {
		// Encodage cassé : on compare le texte tel quel.
	}
	return decoded
		.toLowerCase()
		.normalize('NFD')
		.replace(/[̀-ͯ]/g, '')
		.replace(/\.(html?|php|aspx?)$/, '')
		.split(/[^a-z0-9]+/)
		.filter(Boolean);
};

const lastSegment = (path: string) => canonicalPath(path).slice(canonicalPath(path).lastIndexOf('/') + 1);

/**
 * Page du site la plus proche d'une adresse introuvable : même adresse à la casse près, sinon le
 * dernier segment qui partage le plus de mots. `null` sans candidat net (deux pages à égalité).
 */
export function suggestDestination(brokenPath: string, pages: readonly SitePage[]): string | null {
	const broken = canonicalPath(brokenPath);
	const sameAddress = pages.find((page) => page.path.toLowerCase() === broken.toLowerCase() && page.path !== broken);
	if (sameAddress) return sameAddress.path;

	const words = new Set(wordsOf(lastSegment(broken)));
	if (words.size === 0) return null;
	let best: { path: string; score: number } | null = null;
	let tie = false;
	for (const page of pages) {
		if (page.path === '/' || page.path === broken) continue;
		const pageWords = new Set(wordsOf(lastSegment(page.path)));
		if (pageWords.size === 0) continue;
		const shared = [...words].filter((word) => pageWords.has(word)).length;
		const score = shared / new Set([...words, ...pageWords]).size;
		if (!best || score > best.score) {
			best = { path: page.path, score };
			tie = false;
		} else if (score === best.score) {
			tie = true;
		}
	}
	return best && best.score >= 0.5 && !tie ? best.path : null;
}
