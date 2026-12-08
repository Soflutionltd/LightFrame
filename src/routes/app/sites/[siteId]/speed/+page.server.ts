/**
 * LIGHTFRAME - Vitesse du site (admin) : notes calculées par LightFrame (Performance des vrais
 * visiteurs, contrôles du HTML), mesure de labo PageSpeed Insights quand la clé Google est posée,
 * conseils, évolution, et Core Web Vitals mesurés chez les visiteurs.
 * Une note n'est qu'une indication : elle ne bloque jamais une publication.
 */
import { env } from 'cloudflare:workers';
import { fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { getServerD1, getServerDb } from '#lib/db/server.js';
import { pageUrlPath, publicArtworkPath } from '#lib/db/redirects.js';
import { shiftDay, utcDay } from '#lib/server/analytics/classify.js';
import { dimensionRows, siteVitals, vitalsCoverage } from '#lib/server/analytics/report.js';
import { isPublicHost, siteOrigin } from '#lib/server/indexnow.js';
import {
	MAX_PINNED,
	analyzeSpeed,
	externalSpeedPaths,
	latestSpeedAudits,
	latestSpeedSummaries,
	mainSpeedPaths,
	measuredSpeedPaths,
	pageSpeedKey,
	pinSpeedAudits,
	queueSpeedAudits,
	pinnedSpeedAudits,
	pinnedSpeedPaths,
	snapshotSpeedAudits,
	speedSnapshots,
	reserveExternalSpeed,
	speedHistory,
	speedMediaIndex,
	speedQueueSize,
	speedReports,
	unpinSpeedAudit
} from '#lib/server/pagespeed.js';
import { isSiteInstance } from '#lib/server/site-loader.js';
import { compareSpeed } from '#lib/server/speed-compare.js';
import { MAX_ACTIVE_SHARES, createSpeedShare, listSpeedShares, pruneSpeedShares, revokeSpeedShare } from '#lib/server/speed-share.js';
import { issueCount } from '#lib/server/speed-diagnostic.js';
import { emptyFieldScores, siteFieldScores, type SiteFieldScores } from '#lib/server/speed-field.js';
import { pageSpeedScan, pruneSpeedScans, scanOrigin, scanSitePages, siteSpeedScans } from '#lib/server/speed-scan.js';
import { scanView } from '#lib/server/speed-score.js';
import { requireSiteAccess, roleAtLeast } from '#lib/server/site-access.js';
import { hasExtension } from '#lib/extensions/index.js';
import type { Site } from '#lib/types/site.js';
import {
	SPEED_RUNS,
	SPEED_STRATEGIES,
	isExternalSpeedPath,
	type SpeedAudit,
	type SpeedCompareOption,
	type SpeedComparison,
	type SpeedSitePage,
	type SpeedStrategy
} from '#lib/types/speed.js';
import { m } from '#lib/paraglide/messages.js';

/** Une analyse interroge Google en mobile et sur ordinateur en parallèle : 10 à 40 s en général. */
const ANALYZE_TIMEOUT_MS = 90_000;
const VITALS_DAYS = 28;
/** Mesures d'adresses externes par site et par heure : chacune coûte jusqu'à six appels sur la clé partagée. */
const EXTERNAL_PER_HOUR = 5;
const MAX_URL_LENGTH = 2000;
const MAX_LABEL_LENGTH = 60;
/**
 * Pages relues par appel : l'écran envoie le site par lots de cette taille, bien sous les 50
 * sous-requêtes d'un appel au forfait gratuit de Cloudflare.
 */
const SCAN_BATCH = 8;
/** Pages mesurées par Google sur un clic : la clé est partagée par toute la flotte. */
const MEASURE_PAGES = 12;
const MEASURE_FRESH_MS = 24 * 3_600_000;
/** Pages vues lues pour classer les pages du site. */
const MEASURE_RANKED = 200;

interface SpeedTarget {
	/** Chemin d'une page du site, ou adresse complète d'une mesure externe. */
	path: string;
	label: string;
	/** `archived` : page retirée du site qui garde un instantané épinglé. */
	kind: 'page' | 'artwork' | 'external' | 'archived';
	updatedAt: string;
}

/** Adresse externe mesurable : http(s), domaine public, sans identifiants ; `null` sinon. */
function externalUrl(raw: string): string | null {
	if (raw.length > MAX_URL_LENGTH || !URL.canParse(raw)) return null;
	const url = new URL(raw);
	if (!isExternalSpeedPath(url.href) || url.username || url.password || !isPublicHost(url.hostname)) return null;
	url.hash = '';
	return url.href;
}

async function speedTargets(site: Site): Promise<SpeedTarget[]> {
	const db = getServerDb();
	const [pages, artworks] = await Promise.all([
		db.getPages(site.id),
		hasExtension(site.extensions, 'gallery') ? db.getArtworks(site.id) : Promise.resolve([])
	]);
	const targets: SpeedTarget[] = [];
	for (const page of pages) {
		const path = page.status === 'published' ? pageUrlPath(page) : null;
		if (path) targets.push({ path, label: page.title, kind: 'page', updatedAt: page.updated_at });
	}
	targets.sort((a, b) => Number(b.path === '/') - Number(a.path === '/'));
	for (const artwork of artworks) {
		const path = publicArtworkPath(artwork);
		if (path) targets.push({ path, label: artwork.title, kind: 'artwork', updatedAt: artwork.updated_at });
	}
	return targets;
}

/** Pages publiées du site pour le tableau de bord : le plus de défauts d'abord, puis les plus lourdes. */
async function siteOverview(
	d1: NonNullable<ReturnType<typeof getServerD1>>,
	siteId: string,
	live: SpeedTarget[],
	field: SiteFieldScores
): Promise<SpeedSitePage[]> {
	const [scans, measures] = await Promise.all([siteSpeedScans(d1, siteId), latestSpeedSummaries(d1, siteId)]);
	const weight = (page: SpeedSitePage) => page.measures.mobile?.bytes ?? page.measures.desktop?.bytes ?? page.scan?.htmlBytes ?? 0;
	return live
		.flatMap((target): SpeedSitePage[] => {
			if (target.kind !== 'page' && target.kind !== 'artwork') return [];
			const stored = scans.get(target.path);
			const scan = stored ? scanView(stored) : null;
			return [
				{
					path: target.path,
					label: target.label,
					kind: target.kind,
					scan,
					issues: scan ? issueCount(scan) : null,
					measures: measures.get(target.path) ?? {},
					field: field.pages.get(target.path) ?? emptyFieldScores()
				}
			];
		})
		.sort((a, b) => (b.issues ?? -1) - (a.issues ?? -1) || weight(b) - weight(a));
}

type SpeedSideAudits = Partial<Record<SpeedStrategy, SpeedAudit>>;

/** Clé d'un côté de la comparaison : dernière mesure d'une adresse, ou instantané épinglé. */
const latestKey = (path: string) => `l:${path}`;
const snapshotKey = (label: string, path: string) => `s:${encodeURIComponent(label)}:${path}`;

/**
 * Comparaison de deux mesures choisies par `?a=` et `?b=` : ce qu'on peut choisir, les mesures de
 * chaque côté, et l'écart par appareil quand les deux côtés en ont une.
 */
async function loadComparison(
	d1: NonNullable<ReturnType<typeof getServerD1>>,
	siteId: string,
	targets: SpeedTarget[],
	keys: { a: string | null; b: string | null }
) {
	const [measured, snapshots] = await Promise.all([measuredSpeedPaths(d1, siteId), speedSnapshots(d1, siteId)]);
	const options: SpeedCompareOption[] = [
		...targets
			.filter((target) => measured.has(target.path))
			.map((target): SpeedCompareOption => {
				const external = target.kind === 'external';
				return { key: latestKey(target.path), label: external ? target.path : `${target.label} (${target.path})`, kind: external ? 'external' : 'page' };
			}),
		...snapshots.map((snapshot): SpeedCompareOption => ({ key: snapshotKey(snapshot.label, snapshot.path), label: `${snapshot.label} (${snapshot.path})`, kind: 'snapshot' }))
	];
	const known = new Set(options.map((option) => option.key));

	const sideOf = async (key: string | null): Promise<{ key: string; audits: SpeedSideAudits } | null> => {
		if (!key || !known.has(key)) return null;
		if (key.startsWith('l:')) return { key, audits: await latestSpeedAudits(d1, siteId, key.slice(2)) };
		const separator = key.indexOf(':', 2);
		return { key, audits: await snapshotSpeedAudits(d1, siteId, key.slice(separator + 1), decodeURIComponent(key.slice(2, separator))) };
	};
	const [a, b] = await Promise.all([sideOf(keys.a), sideOf(keys.b)]);

	const comparison: Partial<Record<SpeedStrategy, SpeedComparison>> = {};
	for (const strategy of SPEED_STRATEGIES) {
		const left = a?.audits[strategy];
		const right = b?.audits[strategy];
		if (left && right) comparison[strategy] = compareSpeed(left, right);
	}
	return { options, a, b, comparison };
}

/** Tout ce qui porte des mesures : pages publiées, adresses externes, pages retirées encore épinglées. */
async function allSpeedTargets(d1: NonNullable<ReturnType<typeof getServerD1>>, site: Site): Promise<{ live: SpeedTarget[]; targets: SpeedTarget[] }> {
	const [live, externals, pinnedPaths] = await Promise.all([speedTargets(site), externalSpeedPaths(d1, site.id), pinnedSpeedPaths(d1, site.id)]);
	const known = new Set([...live.map((target) => target.path), ...externals]);
	const targets = [
		...live,
		...externals.map((path): SpeedTarget => ({ path, label: new URL(path).hostname, kind: 'external', updatedAt: '' })),
		...pinnedPaths.filter((path) => !known.has(path)).map((path): SpeedTarget => ({ path, label: path, kind: 'archived', updatedAt: '' }))
	];
	return { live, targets };
}

function analyzableOrigin(site: Site, requestOrigin: string): string | null {
	const origin = siteOrigin(site, requestOrigin);
	return isSiteInstance() && isPublicHost(new URL(origin).hostname) ? origin : null;
}

export const load: PageServerLoad = async ({ params, locals, url }) => {
	const { site, role } = await requireSiteAccess({ locals }, params.siteId, 'author');
	const d1 = getServerD1();
	if (!d1) return { available: false as const };

	const { live, targets } = await allSpeedTargets(d1, site);
	// Sans page demandée, la vue d'ensemble : tout le site, pages classées par défauts puis par poids.
	const requested = url.searchParams.get('path');
	const comparing = url.searchParams.has('compare');
	const selected = requested && !comparing ? (targets.find((target) => target.path === requested) ?? null) : null;
	const compare = comparing ? await loadComparison(d1, site.id, targets, { a: url.searchParams.get('a'), b: url.searchParams.get('b') }) : null;

	const today = utcDay(new Date());
	const range = { from: shiftDay(today, -(VITALS_DAYS - 1)), to: today };
	const [coverage, field] = await Promise.all([vitalsCoverage(d1, site.id, range), siteFieldScores(d1, site.id, range)]);
	// Les diagnostics et mesures de toutes les pages ne sont lus que pour la vue d'ensemble.
	const sitePages = selected || compare ? [] : await siteOverview(d1, site.id, live, field);
	const storedScan = selected && !isExternalSpeedPath(selected.path) ? await pageSpeedScan(d1, site.id, selected.path) : null;
	// Liens publics : réservés aux administrateurs. Les liens morts et leur copie sont effacés au passage.
	const shareStore = roleAtLeast(role, 'admin') ? speedReports() : null;
	if (compare && shareStore) await pruneSpeedShares(d1, shareStore, site.id, new Date());

	const [latest, history, pinned, vitals] = await Promise.all([
		selected
			? latestSpeedAudits(d1, site.id, selected.path)
			: Promise.resolve<Partial<Record<SpeedStrategy, SpeedAudit>>>({}),
		selected ? speedHistory(d1, site.id, selected.path) : Promise.resolve([]),
		selected ? pinnedSpeedAudits(d1, site.id, selected.path) : Promise.resolve([]),
		siteVitals(d1, site.id, range)
	]);

	// Une adresse externe ne cite aucun fichier de cette médiathèque.
	const media =
		selected && !isExternalSpeedPath(selected.path)
			? await speedMediaIndex(d1, site.id, [latest.mobile?.detail ?? null, latest.desktop?.detail ?? null])
			: {};

	const analyzedAt = [latest.mobile?.createdAt, latest.desktop?.createdAt].filter(Boolean).sort().at(-1) ?? null;

	return {
		available: true as const,
		configured: pageSpeedKey(env) !== null,
		origin: analyzableOrigin(site, url.origin),
		targets,
		selected,
		latest,
		history,
		pinned,
		media,
		sitePages,
		compare,
		queued: selected || compare ? 0 : await speedQueueSize(d1, site.id),
		scanBatch: SCAN_BATCH,
		scan: storedScan ? scanView(storedScan) : null,
		fieldSite: field.site,
		fieldPage: selected && !isExternalSpeedPath(selected.path) ? (field.pages.get(selected.path) ?? emptyFieldScores()) : null,
		coverage,
		canMeasureExternal: roleAtLeast(role, 'admin'),
		canShare: shareStore !== null,
		shares: compare && shareStore ? await listSpeedShares(d1, site.id, new Date()) : [],
		vitals,
		vitalsDays: VITALS_DAYS,
		stale: Boolean(selected && analyzedAt && selected.updatedAt > analyzedAt)
	};
};

export const actions: Actions = {
	analyze: async ({ params, locals, request, url }) => {
		const { site } = await requireSiteAccess({ locals }, params.siteId ?? '', 'author');
		const d1 = getServerD1();
		const key = pageSpeedKey(env);
		if (!d1 || !key) return fail(400, { message: m.speed_err_not_enabled() });

		const path = String((await request.formData()).get('path') ?? '').trim();
		if (isExternalSpeedPath(path)) {
			// Adresse hors du site (ancien site avant une bascule) : réservée aux administrateurs, à débit limité.
			await requireSiteAccess({ locals }, site.id, 'admin');
			const external = externalUrl(path);
			if (!external) return fail(400, { message: m.speed_err_external_url() });
			if (!(await reserveExternalSpeed(d1, site.id, EXTERNAL_PER_HOUR, new Date()))) {
				return fail(429, { message: m.speed_err_external_limit({ count: EXTERNAL_PER_HOUR }) });
			}
			return analyze(d1, key, site.id, external, external);
		}

		const origin = analyzableOrigin(site, url.origin);
		if (!origin) {
			return fail(400, { message: m.speed_err_public_only() });
		}

		const targets = await speedTargets(site);
		if (!targets.some((target) => target.path === path)) {
			return fail(400, { message: m.speed_err_not_published() });
		}
		return analyze(d1, key, site.id, origin, path);
	},

	/**
	 * Diagnostic maison des pages données (`path`, répété). L'écran envoie le site par petits lots et
	 * fait avancer sa barre de progression à chaque réponse ; `prune` accompagne le premier lot.
	 */
	scan: async ({ params, locals, request, url, fetch }) => {
		const { site } = await requireSiteAccess({ locals }, params.siteId ?? '', 'author');
		const d1 = getServerD1();
		if (!d1) return fail(400, { message: m.speed_no_db() });
		const form = await request.formData();
		const live = (await speedTargets(site)).map((target) => target.path);
		const paths = [...new Set(form.getAll('path').map((value) => String(value).trim()))].filter(Boolean);
		if (paths.length === 0 || paths.length > SCAN_BATCH || paths.some((path) => !live.includes(path))) {
			return fail(400, { message: m.speed_err_not_published() });
		}
		const origin = scanOrigin(site, url.origin);
		if (!origin) return fail(400, { message: m.speed_err_scan_failed() });
		if (form.get('prune') === '1') await pruneSpeedScans(d1, site.id, live);
		const outcome = await scanSitePages({ db: d1, siteId: site.id, origin, paths, fetchFn: fetch });
		if (outcome.scanned === 0) return fail(502, { message: m.speed_err_scan_failed() });
		return { success: true, warning: null, scanned: outcome.scanned, unread: outcome.failed.length };
	},

	/**
	 * Met en file la mesure des pages les plus vues du site, en mobile et sur ordinateur. La tâche planifiée les fait
	 * deux par deux ; les pages mesurées depuis moins d'un jour ne sont pas remesurées.
	 */
	measure: async ({ params, locals, url }) => {
		const { site } = await requireSiteAccess({ locals }, params.siteId ?? '', 'author');
		const d1 = getServerD1();
		if (!d1 || !pageSpeedKey(env)) return fail(400, { message: m.speed_err_not_enabled() });
		const origin = analyzableOrigin(site, url.origin);
		if (!origin) return fail(400, { message: m.speed_err_public_only() });
		// Les pages les plus vues sur la période des mesures réelles, l'accueil en tête.
		const today = utcDay(new Date());
		const views = await dimensionRows(d1, site.id, { from: shiftDay(today, -(VITALS_DAYS - 1)), to: today }, {}, 'page', MEASURE_RANKED);
		const viewRank = new Map(views.kind === 'page' ? views.rows.map((row, index) => [row.key, index] as const) : []);
		const paths = mainSpeedPaths((await speedTargets(site)).map((target) => target.path), viewRank, MEASURE_PAGES);
		const now = new Date();
		const queued = await queueSpeedAudits(d1, { siteId: site.id, origin, paths, now, freshSince: new Date(now.getTime() - MEASURE_FRESH_MS) });
		return { success: true, warning: null, queued };
	},

	pin: async ({ params, locals, request }) => {
		const { site } = await requireSiteAccess({ locals }, params.siteId ?? '', 'author');
		const d1 = getServerD1();
		if (!d1) return fail(400, { message: m.speed_err_not_enabled() });
		const form = await request.formData();
		const label = String(form.get('label') ?? '').trim().slice(0, MAX_LABEL_LENGTH);
		if (!label) return fail(400, { message: m.speed_err_pin_label() });
		const outcome = await pinSpeedAudits(d1, site.id, String(form.get('path') ?? ''), label);
		if (outcome === 'none') return fail(400, { message: m.speed_err_pin_none() });
		if (outcome === 'limit') return fail(400, { message: m.speed_err_pin_limit({ count: MAX_PINNED }) });
		return { success: true, warning: null };
	},

	unpin: async ({ params, locals, request }) => {
		const { site } = await requireSiteAccess({ locals }, params.siteId ?? '', 'author');
		const d1 = getServerD1();
		if (!d1) return fail(400, { message: m.speed_err_not_enabled() });
		await unpinSpeedAudit(d1, site.id, String((await request.formData()).get('id') ?? ''));
		return { success: true, warning: null };
	},

	/**
	 * Crée un lien public vers une copie figée de la comparaison de `a` et `b`. Le lien n'est rendu
	 * qu'ici : seule son empreinte est gardée.
	 */
	share: async ({ params, locals, request, url }) => {
		const { site, userId } = await requireSiteAccess({ locals }, params.siteId ?? '', 'admin');
		const d1 = getServerD1();
		const store = speedReports();
		if (!d1 || !store) return fail(400, { message: m.speed_err_not_enabled() });
		const form = await request.formData();
		const { targets } = await allSpeedTargets(d1, site);
		const compare = await loadComparison(d1, site.id, targets, { a: String(form.get('a') ?? ''), b: String(form.get('b') ?? '') });
		if (!compare.a || !compare.b || compare.a.key === compare.b.key) return fail(400, { message: m.speed_share_err_empty() });
		const labelOf = (key: string) => compare.options.find((option) => option.key === key)?.label ?? '';
		const outcome = await createSpeedShare(d1, store, {
			siteId: site.id,
			userId,
			a: { label: labelOf(compare.a.key), audits: compare.a.audits },
			b: { label: labelOf(compare.b.key), audits: compare.b.audits },
			now: new Date()
		});
		if (outcome.status === 'empty') return fail(400, { message: m.speed_share_err_empty() });
		if (outcome.status === 'limit') return fail(400, { message: m.speed_share_err_limit({ count: MAX_ACTIVE_SHARES }) });
		return { success: true, warning: null, shareId: outcome.id, shareUrl: `${url.origin}/lf-speed/${outcome.token}` };
	},

	unshare: async ({ params, locals, request }) => {
		const { site } = await requireSiteAccess({ locals }, params.siteId ?? '', 'admin');
		const d1 = getServerD1();
		const store = speedReports();
		if (!d1 || !store) return fail(400, { message: m.speed_err_not_enabled() });
		await revokeSpeedShare(d1, store, site.id, String((await request.formData()).get('id') ?? ''), new Date());
		return { success: true, warning: null };
	}
};

async function analyze(d1: NonNullable<ReturnType<typeof getServerD1>>, key: string, siteId: string, origin: string, path: string) {
	const { audits, errors } = await analyzeSpeed({
		db: d1,
		siteId,
		origin,
		path,
		key,
		runsTarget: SPEED_RUNS,
		reports: speedReports(),
		signal: AbortSignal.timeout(ANALYZE_TIMEOUT_MS)
	});
	if (audits.length === 0) return fail(502, { message: errors[0]?.message ?? m.speed_err_failed() });
	return { success: true, warning: errors[0]?.message ?? null, path };
}
