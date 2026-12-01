/**
 * LIGHTFRAME - Sécurité : sondes des robots.
 *
 * Les scanners de failles demandent en boucle des adresses WordPress, PHP ou des fichiers secrets.
 * LightFrame n'a ni PHP ni base exposée : ces requêtes reçoivent un 404 sec, sans rendu de page,
 * et sont comptées par jour et par adresse. Les compteurs sont regroupés en mémoire et écrits au
 * plus toutes les 10 secondes, pour qu'une rafale de robots ne se traduise pas en milliers d'écritures.
 */
import type { D1Like } from '#lib/db/d1-adapter.js';
import type { ProbeCategory, ProbeSummary } from '#lib/types/security.js';
import type { RequestContext } from './events.js';

/** Anciennes adresses d'images d'un site WordPress migré : ce ne sont pas des attaques. */
const LEGACY_PATHS = [/^\/wp-content\/uploads\//i];

const PROBE_RULES: Array<[RegExp, ProbeCategory]> = [
	[
		/^\/(?:[^/]+\/)?(?:wp-[a-z-]+\.php|xmlrpc\.php|wp-admin(?:\/|$)|wp-includes\/|wp-config|wp-content\/(?:plugins|themes)\/|wp-json(?:\/|$))/i,
		'wordpress'
	],
	[
		/(?:^|\/)(?:\.env|\.git|\.svn|\.hg|\.aws|\.ssh|\.htpasswd|\.htaccess|\.DS_Store|id_rsa|docker-compose\.ya?ml)(?:\/|$|\.)/i,
		'secrets'
	],
	[/\.(?:sql|bak|backup|old|swp|zip|tar|tgz|gz|7z|rar)$/i, 'secrets'],
	[/\.(?:php\d?|phtml|asp|aspx|jsp|cgi)$/i, 'php'],
	[/^\/(?:phpmyadmin|pma|myadmin|adminer|mysql|dbadmin)(?:\/|$)/i, 'php'],
	[/^\/(?:cgi-bin|actuator|server-status|boaform|hnap1|solr|vendor\/phpunit|owa|ecp|autodiscover)(?:\/|$)/i, 'scanner']
];

export function classifyProbe(pathname: string): ProbeCategory | null {
	const path = pathname.replace(/\/{2,}/g, '/');
	if (LEGACY_PATHS.some((pattern) => pattern.test(path))) return null;
	for (const [pattern, category] of PROBE_RULES) {
		if (pattern.test(path)) return category;
	}
	return null;
}

type PendingProbe = {
	day: string;
	path: string;
	category: ProbeCategory;
	hits: number;
	lastIp: string | null;
	lastCountry: string | null;
	lastSeen: string;
};

const FLUSH_INTERVAL_MS = 10_000;
const MAX_PENDING = 500;
const pending = new Map<string, PendingProbe>();
let lastFlush = 0;

/** Compte une sonde ; renvoie une écriture à confier à `waitUntil` quand il est temps de vider le tampon. */
export function noteProbe(
	db: D1Like,
	category: ProbeCategory,
	context: RequestContext,
	now = new Date()
): Promise<void> | null {
	const nowIso = now.toISOString();
	const day = nowIso.slice(0, 10);
	const path = context.path.slice(0, 200);
	const key = `${day}|${path}`;
	const entry = pending.get(key);
	if (entry) {
		entry.hits += 1;
		entry.lastIp = context.ip;
		entry.lastCountry = context.country;
		entry.lastSeen = nowIso;
	} else if (pending.size < MAX_PENDING) {
		pending.set(key, { day, path, category, hits: 1, lastIp: context.ip, lastCountry: context.country, lastSeen: nowIso });
	}
	if (now.getTime() - lastFlush < FLUSH_INTERVAL_MS) return null;
	lastFlush = now.getTime();
	return flushProbes(db);
}

export async function flushProbes(db: D1Like): Promise<void> {
	const batch = [...pending.values()];
	pending.clear();
	for (const probe of batch) {
		await db
			.prepare(
				`INSERT INTO security_probes (day, path, category, hits, last_ip, last_country, last_seen)
				 VALUES (?, ?, ?, ?, ?, ?, ?)
				 ON CONFLICT(day, path) DO UPDATE SET hits = hits + excluded.hits, last_ip = excluded.last_ip,
				   last_country = excluded.last_country, last_seen = excluded.last_seen`
			)
			.bind(probe.day, probe.path, probe.category, probe.hits, probe.lastIp, probe.lastCountry, probe.lastSeen)
			.run();
	}
}

/** Remet le tampon à zéro (tests). */
export function resetProbeBuffer(): void {
	pending.clear();
	lastFlush = 0;
}

export async function probeSummary(db: D1Like, sinceDay: string): Promise<ProbeSummary> {
	const byCategory = await db
		.prepare('SELECT category, SUM(hits) AS hits FROM security_probes WHERE day >= ? GROUP BY category ORDER BY hits DESC')
		.bind(sinceDay)
		.all<{ category: ProbeCategory; hits: number }>();
	const topPaths = await db
		.prepare(
			`SELECT p.path, p.category, SUM(p.hits) AS hits, MAX(p.last_seen) AS last_seen,
			   (SELECT q.last_country FROM security_probes q WHERE q.path = p.path AND q.day >= ? ORDER BY q.last_seen DESC LIMIT 1) AS last_country
			 FROM security_probes p WHERE p.day >= ? GROUP BY p.path, p.category ORDER BY hits DESC LIMIT 15`
		)
		.bind(sinceDay, sinceDay)
		.all<{ path: string; category: ProbeCategory; hits: number; last_seen: string; last_country: string | null }>();
	const categories = byCategory.results ?? [];
	return {
		total: categories.reduce((sum, row) => sum + row.hits, 0),
		byCategory: categories,
		topPaths: (topPaths.results ?? []).map((row) => ({
			path: row.path,
			category: row.category,
			hits: row.hits,
			lastSeen: row.last_seen,
			lastCountry: row.last_country
		}))
	};
}
