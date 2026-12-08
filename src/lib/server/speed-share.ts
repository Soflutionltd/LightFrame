/**
 * LIGHTFRAME - Vitesse : liens publics vers une comparaison de deux mesures.
 *
 * Un lien montre une copie figée de la comparaison, faite au moment du partage : la page publique
 * ne lit jamais les mesures vivantes du site, et le lien survit à la purge de l'historique.
 * Le jeton (256 bits tirés au hasard) n'est montré qu'à la création ; la base ne garde que son
 * empreinte. Un lien inconnu, expiré ou révoqué répond exactement pareil : rien.
 */
import type { D1Like } from '#lib/db/d1-adapter.js';
import { readSpeedReport, type SpeedReportStore } from '#lib/server/pagespeed.js';
import { compareSpeed } from '#lib/server/speed-compare.js';
import {
	SPEED_SHARE_DAYS,
	SPEED_SHARE_PREFIX,
	SPEED_STRATEGIES,
	speedClips,
	type SpeedAudit,
	type SpeedClip,
	type SpeedShareDevice,
	type SpeedSharePayload,
	type SpeedShareSide,
	type SpeedShareSummary,
	type SpeedStrategy
} from '#lib/types/speed.js';

export const SHARE_DAYS = SPEED_SHARE_DAYS;
/** Liens valables en même temps pour un site. */
export const MAX_ACTIVE_SHARES = 20;
const TOKEN_BYTES = 32;
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export type SpeedShareInput = {
	label: string;
	audits: Partial<Record<SpeedStrategy, SpeedAudit>>;
};

function base64Url(bytes: Uint8Array): string {
	return btoa(String.fromCharCode(...bytes))
		.replaceAll('+', '-')
		.replaceAll('/', '_')
		.replace(/=+$/, '');
}

async function hashToken(token: string): Promise<string> {
	const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
	return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

function sideOf(label: string, audit: SpeedAudit): SpeedShareSide {
	return { label, measuredAt: audit.createdAt, lighthouseVersion: audit.lighthouseVersion, runs: audit.runs, scores: audit.scores };
}

async function clipsOf(db: D1Like, store: SpeedReportStore, siteId: string, audit: SpeedAudit): Promise<SpeedClip[]> {
	if (!audit.hasReport) return [];
	const report = await readSpeedReport(db, store, siteId, audit.id);
	return report ? speedClips(report.film) : [];
}

async function activeShares(db: D1Like, siteId: string, now: Date): Promise<number> {
	const row = await db
		.prepare('SELECT COUNT(*) AS total FROM speed_shares WHERE site_id = ? AND revoked_at IS NULL AND expires_at > ?')
		.bind(siteId, now.toISOString())
		.first<{ total: number }>();
	return row?.total ?? 0;
}

/**
 * Efface les liens morts du site (expirés ou coupés) et la copie de ceux qui en ont encore une.
 * Fait à chaque création et quand un administrateur ouvre la comparaison : la copie d'un lien
 * expiré reste donc en stockage, illisible, jusqu'à l'un de ces deux passages.
 */
export async function pruneSpeedShares(db: D1Like, store: SpeedReportStore, siteId: string, now: Date): Promise<void> {
	const dead = await db
		.prepare('SELECT payload_key FROM speed_shares WHERE site_id = ? AND (revoked_at IS NOT NULL OR expires_at <= ?)')
		.bind(siteId, now.toISOString())
		.all<{ payload_key: string }>();
	const keys = (dead.results ?? []).map((row) => row.payload_key);
	if (keys.length === 0) return;
	await store.delete(keys);
	await db.prepare('DELETE FROM speed_shares WHERE site_id = ? AND (revoked_at IS NOT NULL OR expires_at <= ?)').bind(siteId, now.toISOString()).run();
}

export type SpeedShareOutcome = { status: 'created'; token: string; id: string; expiresAt: string } | { status: 'limit' } | { status: 'empty' };

/**
 * Fige la comparaison de A et B et crée son lien. `empty` : aucun appareil n'a une mesure des deux
 * côtés. Le jeton rendu n'est gardé nulle part : il faut le remettre tout de suite à l'utilisateur.
 */
export async function createSpeedShare(
	db: D1Like,
	store: SpeedReportStore,
	input: { siteId: string; userId: string | null; a: SpeedShareInput; b: SpeedShareInput; now: Date }
): Promise<SpeedShareOutcome> {
	const { siteId, a, b, now } = input;
	const devices: SpeedSharePayload['devices'] = {};
	for (const strategy of SPEED_STRATEGIES) {
		const left = a.audits[strategy];
		const right = b.audits[strategy];
		if (!left || !right) continue;
		const [first, second] = await Promise.all([clipsOf(db, store, siteId, left), clipsOf(db, store, siteId, right)]);
		const device: SpeedShareDevice = {
			a: sideOf(a.label, left),
			b: sideOf(b.label, right),
			comparison: compareSpeed(left, right),
			films: first.length > 0 && second.length > 0 ? { a: first, b: second } : null
		};
		devices[strategy] = device;
	}
	if (Object.keys(devices).length === 0) return { status: 'empty' };
	await pruneSpeedShares(db, store, siteId, now);
	if ((await activeShares(db, siteId, now)) >= MAX_ACTIVE_SHARES) return { status: 'limit' };

	const id = crypto.randomUUID();
	const token = base64Url(crypto.getRandomValues(new Uint8Array(TOKEN_BYTES)));
	const createdAt = now.toISOString();
	const expiresAt = new Date(now.getTime() + SHARE_DAYS * 86_400_000).toISOString();
	const payloadKey = `${SPEED_SHARE_PREFIX}${siteId}/${id}.json`;
	const payload: SpeedSharePayload = { createdAt, devices };
	await store.put(payloadKey, JSON.stringify(payload), { httpMetadata: { contentType: 'application/json' } });
	try {
		await db
			.prepare(
				`INSERT INTO speed_shares (id, site_id, token_hash, a_label, b_label, payload_key, created_by, created_at, expires_at)
				 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
			)
			.bind(id, siteId, await hashToken(token), a.label, b.label, payloadKey, input.userId, createdAt, expiresAt)
			.run();
	} catch (cause) {
		// Sans ligne en base, la copie ne serait plus jamais retrouvée ni effacée.
		await store.delete([payloadKey]);
		throw cause;
	}
	return { status: 'created', token, id, expiresAt };
}

/** Comparaison derrière un jeton ; `null` pour un lien inconnu, expiré, révoqué ou dont la copie a disparu. */
export async function readSpeedShare(db: D1Like, store: SpeedReportStore, token: string, now: Date): Promise<SpeedSharePayload | null> {
	if (!TOKEN_PATTERN.test(token)) return null;
	const row = await db
		.prepare('SELECT payload_key FROM speed_shares WHERE token_hash = ? AND revoked_at IS NULL AND expires_at > ?')
		.bind(await hashToken(token), now.toISOString())
		.first<{ payload_key: string }>();
	if (!row) return null;
	const stored = await store.get(row.payload_key);
	if (!stored) return null;
	try {
		return JSON.parse(await stored.text()) as SpeedSharePayload;
	} catch {
		return null;
	}
}

/** Liens encore valables du site, du plus récent au plus ancien. */
export async function listSpeedShares(db: D1Like, siteId: string, now: Date): Promise<SpeedShareSummary[]> {
	const rows = await db
		.prepare(
			`SELECT id, a_label, b_label, created_at, expires_at FROM speed_shares
			 WHERE site_id = ? AND revoked_at IS NULL AND expires_at > ? ORDER BY created_at DESC`
		)
		.bind(siteId, now.toISOString())
		.all<{ id: string; a_label: string; b_label: string; created_at: string; expires_at: string }>();
	return (rows.results ?? []).map((row) => ({ id: row.id, aLabel: row.a_label, bLabel: row.b_label, createdAt: row.created_at, expiresAt: row.expires_at }));
}

/** Coupe un lien tout de suite et efface sa copie. Sans effet sur le lien d'un autre site. */
export async function revokeSpeedShare(db: D1Like, store: SpeedReportStore, siteId: string, id: string, now: Date): Promise<boolean> {
	const row = await db
		.prepare('SELECT payload_key FROM speed_shares WHERE site_id = ? AND id = ? AND revoked_at IS NULL')
		.bind(siteId, id)
		.first<{ payload_key: string }>();
	if (!row) return false;
	await db.prepare('UPDATE speed_shares SET revoked_at = ? WHERE site_id = ? AND id = ?').bind(now.toISOString(), siteId, id).run();
	await store.delete([row.payload_key]);
	return true;
}
