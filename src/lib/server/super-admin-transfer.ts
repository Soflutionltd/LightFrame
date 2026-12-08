/**
 * LIGHTFRAME — Transfert du rôle de super administrateur (table `super_admin_transfers`).
 *
 * Le super administrateur (`sites.user_id`) ne se modifie ni ne se retire depuis le panneau. Il ne
 * change que par cette procédure, vérifiée des deux côtés :
 *   1. le super administrateur en place la lance (nom du site retapé, mot de passe et code de double
 *      authentification vérifiés par la route), puis saisit le code reçu à son adresse e-mail ;
 *   2. le remplaçant reçoit un lien : il crée son compte ou se connecte, double authentification
 *      active, puis confirme avec un code reçu à son adresse et un code de double authentification.
 * Codes et liens ne sont gardés qu'en empreinte. Trois codes faux annulent la demande.
 */

import type { D1Like } from '#lib/db/d1-adapter.js';
import { m } from '#lib/paraglide/messages.js';
import type { Site } from '#lib/types/index.js';
import { hashInvitationToken, randomToken, type MembersBatchDb } from './site-members';
import { normalizeEmail } from './password-reset';

export const TRANSFER_DAYS = 7;
export const TRANSFER_CODE_MINUTES = 10;
export const TRANSFER_MAX_FAILURES = 3;
export const TRANSFER_MAX_PER_DAY = 3;
/** Délai minimal entre deux codes envoyés au remplaçant. */
export const TRANSFER_RESEND_SECONDS = 60;

export class TransferError extends Error {}

export type TransferStatus = 'owner_code' | 'successor';

export interface ActiveTransfer {
	id: string;
	siteId: string;
	fromUserId: string;
	toEmail: string;
	keepPrevious: boolean;
	status: TransferStatus;
	createdAt: string;
	expiresAt: string;
}

interface TransferRow {
	id: string;
	site_id: string;
	from_user_id: string;
	to_email: string;
	keep_previous: number;
	status: string;
	code_hash: string | null;
	code_expires_at: string | null;
	failures: number;
	created_at: string;
	expires_at: string;
}

const COLUMNS =
	'id, site_id, from_user_id, to_email, keep_previous, status, code_hash, code_expires_at, failures, created_at, expires_at';

function toTransfer(row: TransferRow): ActiveTransfer {
	return {
		id: row.id,
		siteId: row.site_id,
		fromUserId: row.from_user_id,
		toEmail: row.to_email,
		keepPrevious: row.keep_previous === 1,
		status: row.status as TransferStatus,
		createdAt: row.created_at,
		expiresAt: row.expires_at
	};
}

/** Code à 6 chiffres, tiré sans biais. */
export function sixDigitCode(): string {
	const limit = 4_294_000_000; // multiple de 1 000 000 sous 2^32
	for (;;) {
		const [value] = crypto.getRandomValues(new Uint32Array(1));
		if (value < limit) return String(value % 1_000_000).padStart(6, '0');
	}
}

function changesOf(result: unknown): number {
	const value = result as { meta?: { changes?: number }; changes?: number | bigint } | null;
	return Number(value?.meta?.changes ?? value?.changes ?? 0);
}

async function activeRow(db: D1Like, siteId: string, now: Date): Promise<TransferRow | null> {
	return db
		.prepare(
			`SELECT ${COLUMNS} FROM super_admin_transfers
			 WHERE site_id = ? AND status IN ('owner_code', 'successor') AND expires_at > ?
			 ORDER BY created_at DESC LIMIT 1`
		)
		.bind(siteId, now.toISOString())
		.first<TransferRow>();
}

/** Demande en cours sur ce site, sinon `null`. */
export async function findActiveTransfer(db: D1Like, siteId: string, now = new Date()): Promise<ActiveTransfer | null> {
	const row = await activeRow(db, siteId, now);
	return row ? toTransfer(row) : null;
}

/**
 * Le super administrateur lance la demande. Mot de passe et double authentification sont vérifiés
 * avant par la route ; ici : rôle, nom du site retapé, adresse, limite par jour. Une demande en cours
 * est remplacée, dans le même lot que l'insertion : deux départs simultanés ne laissent qu'une demande
 * active et ne dépassent pas la limite. Rend le code à envoyer à l'adresse du super administrateur.
 */
export async function startTransfer(
	db: MembersBatchDb,
	site: Pick<Site, 'id' | 'user_id' | 'name'>,
	actor: { userId: string; email: string },
	input: { email: unknown; keepPrevious: boolean; confirmation: unknown },
	now = new Date()
): Promise<{ id: string; toEmail: string; code: string }> {
	if (actor.userId !== site.user_id) throw new TransferError(m.member_err_forbidden());
	if (typeof input.confirmation !== 'string' || input.confirmation.trim() !== site.name.trim()) {
		throw new TransferError(m.member_err_transfer_confirm());
	}
	const toEmail = normalizeEmail(input.email);
	if (!toEmail) throw new TransferError(m.member_err_email());
	if (toEmail === actor.email.toLowerCase()) throw new TransferError(m.member_err_self());

	const at = now.toISOString();
	const since = new Date(now.getTime() - 86_400_000).toISOString();
	const underLimit = `(SELECT COUNT(*) FROM super_admin_transfers WHERE site_id = ? AND created_at > ?) < ${TRANSFER_MAX_PER_DAY}`;
	const id = crypto.randomUUID();
	const code = sixDigitCode();
	const [, inserted] = (await db.batch([
		db
			.prepare(
				`UPDATE super_admin_transfers SET status = 'cancelled', closed_at = ?, code_hash = NULL
				 WHERE site_id = ? AND status IN ('owner_code', 'successor') AND ${underLimit}`
			)
			.bind(at, site.id, site.id, since),
		db
			.prepare(
				`INSERT INTO super_admin_transfers
				 (id, site_id, from_user_id, to_email, keep_previous, status, code_hash, code_expires_at, created_at, expires_at)
				 SELECT ?, ?, ?, ?, ?, 'owner_code', ?, ?, ?, ? WHERE ${underLimit}`
			)
			.bind(
				id,
				site.id,
				actor.userId,
				toEmail,
				input.keepPrevious ? 1 : 0,
				await hashInvitationToken(code),
				new Date(now.getTime() + TRANSFER_CODE_MINUTES * 60_000).toISOString(),
				at,
				new Date(now.getTime() + TRANSFER_DAYS * 86_400_000).toISOString(),
				site.id,
				since
			)
	])) as unknown[];
	if (changesOf(inserted) !== 1) throw new TransferError(m.sa_err_too_many());
	return { id, toEmail, code };
}

/**
 * Condition SQL qui accepte le code : même empreinte, encore valable, plafond d'échecs pas atteint.
 * L'écriture qui consomme le code la reprend : une rafale d'essais simultanés, lus avant le moindre
 * échec, ne passe donc pas le plafond (paramètres : empreinte, date).
 */
const CODE_ACCEPTED = `code_hash = ? AND code_expires_at > ? AND failures < ${TRANSFER_MAX_FAILURES}`;

/**
 * Compare le code e-mail de la demande et rend son empreinte, à repasser à `CODE_ACCEPTED`. Un code
 * faux compte (incrément atomique en base) ; au troisième, la demande est annulée.
 */
async function checkCode(db: D1Like, row: TransferRow, rawCode: unknown, now: Date): Promise<string> {
	const at = now.toISOString();
	const code = typeof rawCode === 'string' ? rawCode.replace(/\s/g, '') : '';
	const hash = /^\d{6}$/.test(code) ? await hashInvitationToken(code) : null;
	const fresh = row.code_hash !== null && row.code_expires_at !== null && row.code_expires_at > at;
	if (fresh && hash !== null && hash === row.code_hash && row.failures < TRANSFER_MAX_FAILURES) return hash;

	const counted = await db
		.prepare('UPDATE super_admin_transfers SET failures = failures + 1 WHERE id = ? AND status = ? RETURNING failures')
		.bind(row.id, row.status)
		.first<{ failures: number }>();
	if (!counted) throw new TransferError(m.sa_err_none());
	if (Number(counted.failures) >= TRANSFER_MAX_FAILURES) {
		await db
			.prepare(`UPDATE super_admin_transfers SET status = 'cancelled', code_hash = NULL, closed_at = ? WHERE id = ? AND status = ?`)
			.bind(at, row.id, row.status)
			.run();
		throw new TransferError(m.sa_err_locked());
	}
	throw new TransferError(fresh ? m.sa_err_code() : m.sa_err_code_expired());
}

/**
 * Le super administrateur confirme sa demande avec le code reçu. Rend le lien du remplaçant et le
 * lien d'annulation, à envoyer par e-mail (ils ne sont gardés qu'en empreinte).
 */
export async function confirmOwnerCode(
	db: D1Like,
	siteId: string,
	actorUserId: string,
	code: unknown,
	now = new Date()
): Promise<{ transfer: ActiveTransfer; token: string; cancelToken: string }> {
	const row = await activeRow(db, siteId, now);
	if (!row || row.status !== 'owner_code' || row.from_user_id !== actorUserId) throw new TransferError(m.sa_err_none());
	const hash = await checkCode(db, row, code, now);

	const token = randomToken();
	const cancelToken = randomToken();
	const moved = await db
		.prepare(
			`UPDATE super_admin_transfers
			 SET status = 'successor', code_hash = NULL, code_expires_at = NULL, failures = 0, token_hash = ?, cancel_hash = ?
			 WHERE id = ? AND status = 'owner_code' AND ${CODE_ACCEPTED}`
		)
		.bind(await hashInvitationToken(token), await hashInvitationToken(cancelToken), row.id, hash, now.toISOString())
		.run();
	if (changesOf(moved) !== 1) throw new TransferError(m.sa_err_none());
	return { transfer: { ...toTransfer(row), status: 'successor' }, token, cancelToken };
}

const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

async function rowByHash(db: D1Like, column: 'token_hash' | 'cancel_hash', token: string, now: Date): Promise<TransferRow | null> {
	if (!TOKEN_PATTERN.test(token)) return null;
	return db
		.prepare(
			`SELECT ${COLUMNS} FROM super_admin_transfers
			 WHERE ${column} = ? AND status = 'successor' AND expires_at > ?`
		)
		.bind(await hashInvitationToken(token), now.toISOString())
		.first<TransferRow>();
}

/** Demande attendant le remplaçant, retrouvée par le lien de son e-mail. */
export async function findTransferByToken(db: D1Like, token: string, now = new Date()): Promise<ActiveTransfer | null> {
	const row = await rowByHash(db, 'token_hash', token, now);
	return row ? toTransfer(row) : null;
}

/** Demande retrouvée par le lien d'annulation envoyé au super administrateur en place. */
export async function findTransferByCancelToken(db: D1Like, token: string, now = new Date()): Promise<ActiveTransfer | null> {
	const row = await rowByHash(db, 'cancel_hash', token, now);
	return row ? toTransfer(row) : null;
}

/** Nouveau code pour le remplaçant (le précédent ne vaut plus), au plus un par minute. */
export async function issueSuccessorCode(db: D1Like, transferId: string, now = new Date()): Promise<string> {
	const at = now.toISOString();
	const code = sixDigitCode();
	// Un code émis il y a moins d'une minute expire après cette date.
	const resendFrom = new Date(now.getTime() + (TRANSFER_CODE_MINUTES * 60 - TRANSFER_RESEND_SECONDS) * 1000).toISOString();
	const updated = await db
		.prepare(
			`UPDATE super_admin_transfers SET code_hash = ?, code_expires_at = ?
			 WHERE id = ? AND status = 'successor' AND expires_at > ? AND (code_expires_at IS NULL OR code_expires_at <= ?)`
		)
		.bind(await hashInvitationToken(code), new Date(now.getTime() + TRANSFER_CODE_MINUTES * 60_000).toISOString(), transferId, at, resendFrom)
		.run();
	if (changesOf(updated) === 1) return code;
	const pending = await db
		.prepare(`SELECT 1 FROM super_admin_transfers WHERE id = ? AND status = 'successor' AND expires_at > ?`)
		.bind(transferId, at)
		.first();
	throw new TransferError(pending ? m.sa_err_code_wait() : m.sa_err_none());
}

/**
 * Le remplaçant confirme (code e-mail ; la route a vérifié son code de double authentification).
 * Une seule transaction, qui revérifie que la demande est toujours valable : il devient super
 * administrateur, l'ancien redevient administrateur ou perd tout accès (rôle, assistants IA) selon sa
 * demande. Demande annulée, expirée ou bloquée, ou site passé à d'autres mains entre-temps : rien ne bouge.
 */
export async function finalizeTransfer(
	db: MembersBatchDb,
	token: string,
	successor: { userId: string; email: string },
	code: unknown,
	now = new Date()
): Promise<ActiveTransfer> {
	const row = await rowByHash(db, 'token_hash', token, now);
	if (!row) throw new TransferError(m.sa_err_none());
	if (row.to_email !== successor.email.toLowerCase()) throw new TransferError(m.sa_err_wrong_account({ email: row.to_email }));
	if (successor.userId === row.from_user_id) throw new TransferError(m.member_err_self());
	const hash = await checkCode(db, row, code, now);

	const at = now.toISOString();
	const transferred = 'EXISTS (SELECT 1 FROM sites WHERE id = ? AND user_id = ?)';
	// La demande est relue dans la même écriture : annulée, expirée ou bloquée entre-temps, rien ne bouge.
	const stillValid = `EXISTS (SELECT 1 FROM super_admin_transfers WHERE id = ? AND status = 'successor' AND expires_at > ? AND ${CODE_ACCEPTED})`;
	const statements = [
		db
			.prepare(`UPDATE sites SET user_id = ?, updated_at = ? WHERE id = ? AND user_id = ? AND ${stillValid}`)
			.bind(successor.userId, at, row.site_id, row.from_user_id, row.id, at, hash, at),
		db.prepare(`DELETE FROM site_members WHERE site_id = ? AND user_id IN (?, ?) AND ${transferred}`).bind(row.site_id, successor.userId, row.from_user_id, row.site_id, successor.userId)
	];
	if (row.keep_previous === 1) {
		statements.push(
			db
				.prepare(`INSERT INTO site_members (id, site_id, user_id, role) SELECT ?, ?, ?, 'admin' WHERE ${transferred}`)
				.bind(crypto.randomUUID(), row.site_id, row.from_user_id, row.site_id, successor.userId)
		);
	} else {
		statements.push(
			db.prepare(`DELETE FROM assistant_site_grants WHERE site_id = ? AND user_id = ? AND ${transferred}`).bind(row.site_id, row.from_user_id, row.site_id, successor.userId),
			db.prepare(`DELETE FROM mcp_autonomy WHERE site_id = ? AND user_id = ? AND ${transferred}`).bind(row.site_id, row.from_user_id, row.site_id, successor.userId)
		);
	}
	statements.push(
		db
			.prepare(`UPDATE super_admin_transfers SET status = 'done', code_hash = NULL, closed_at = ? WHERE id = ? AND ${transferred}`)
			.bind(at, row.id, row.site_id, successor.userId)
	);
	// D1 rend un résultat par requête, dans l'ordre.
	const [moved] = (await db.batch(statements)) as unknown[];
	if (changesOf(moved) !== 1) throw new TransferError(m.sa_err_none());
	return toTransfer(row);
}

/** Annule la demande en cours du site (super administrateur en place). */
export async function cancelTransfer(db: D1Like, siteId: string, now = new Date()): Promise<boolean> {
	const result = await db
		.prepare(
			`UPDATE super_admin_transfers SET status = 'cancelled', code_hash = NULL, closed_at = ?
			 WHERE site_id = ? AND status IN ('owner_code', 'successor')`
		)
		.bind(now.toISOString(), siteId)
		.run();
	return changesOf(result) > 0;
}

/** Annule par le lien de l'e-mail envoyé au super administrateur en place. */
export async function cancelTransferByToken(db: D1Like, token: string, now = new Date()): Promise<ActiveTransfer | null> {
	const row = await rowByHash(db, 'cancel_hash', token, now);
	if (!row) return null;
	await db
		.prepare(`UPDATE super_admin_transfers SET status = 'cancelled', code_hash = NULL, closed_at = ? WHERE id = ? AND status = 'successor'`)
		.bind(now.toISOString(), row.id)
		.run();
	return toTransfer(row);
}

/** Adresse autorisée à créer son compte avec ce lien (garde d'inscription de auth.ts), sinon `null`. */
export async function transferSignupEmail(db: D1Like, token: string, now = new Date()): Promise<string | null> {
	return (await rowByHash(db, 'token_hash', token, now))?.to_email ?? null;
}
