import { describe, expect, it } from 'vitest';
import {
	TRANSFER_MAX_PER_DAY,
	cancelTransfer,
	cancelTransferByToken,
	confirmOwnerCode,
	finalizeTransfer,
	findActiveTransfer,
	findTransferByToken,
	issueSuccessorCode,
	sixDigitCode,
	startTransfer,
	transferSignupEmail
} from './super-admin-transfer';
import { memoryD1 } from '../../test/memory-d1';

const SITE = { id: 's1', user_id: 'u-owner', name: 'La Galerie' };
const OWNER = { userId: 'u-owner', email: 'owner@exemple.fr' };
const SUCCESSOR = { userId: 'u-next', email: 'next@exemple.fr' };

function seed() {
	const db = memoryD1([
		'0000_auth.sql',
		'0001_init.sql',
		'0009_site_members.sql',
		'0033_mcp_autonomy.sql',
		'0036_assistant_site_grants.sql',
		'0048_super_admin_transfers.sql'
	]);
	db.raw.prepare("INSERT INTO sites (id, user_id, name, slug) VALUES ('s1', 'u-owner', 'La Galerie', 'galerie')").run();
	const member = db.raw.prepare('INSERT INTO site_members (id, site_id, user_id, role) VALUES (?, ?, ?, ?)');
	member.run('m1', 's1', 'u-next', 'editor');
	member.run('m2', 's1', 'u-author', 'author');
	db.raw.prepare("INSERT INTO assistant_site_grants (site_id, user_id, client_id, granted_at, granted_by) VALUES ('s1', 'u-owner', 'claude', '2026-12-01', 'u-owner')").run();
	db.raw.prepare("INSERT INTO mcp_autonomy (user_id, site_id, until, updated_at) VALUES ('u-owner', 's1', NULL, '2026-12-01')").run();
	return db;
}

type Db = ReturnType<typeof seed>;

const ownerOf = (db: Db) => (db.raw.prepare("SELECT user_id FROM sites WHERE id = 's1'").get() as { user_id: string }).user_id;
const roleOf = (db: Db, userId: string) =>
	(db.raw.prepare("SELECT role FROM site_members WHERE site_id = 's1' AND user_id = ?").get(userId) as { role: string } | undefined)?.role;
const statusOf = (db: Db) => (db.raw.prepare('SELECT status FROM super_admin_transfers ORDER BY created_at DESC LIMIT 1').get() as { status: string }).status;

/** Le super administrateur lance et confirme : rend le lien du remplaçant. */
async function designate(db: Db, keepPrevious = true) {
	const started = await startTransfer(db, SITE, OWNER, { email: ' Next@Exemple.fr ', keepPrevious, confirmation: ' La Galerie ' });
	return confirmOwnerCode(db, 's1', OWNER.userId, started.code);
}

describe('transfert du super administrateur', () => {
	it('passe le rôle au remplaçant ; l’ancien titulaire redevient administrateur', async () => {
		const db = seed();
		const { token, transfer } = await designate(db);
		expect(transfer.toEmail).toBe('next@exemple.fr');
		expect(await transferSignupEmail(db, token)).toBe('next@exemple.fr');

		const code = await issueSuccessorCode(db, transfer.id);
		await finalizeTransfer(db, token, SUCCESSOR, code);

		expect(ownerOf(db)).toBe('u-next');
		expect(roleOf(db, 'u-next')).toBeUndefined();
		expect(roleOf(db, 'u-owner')).toBe('admin');
		expect(roleOf(db, 'u-author')).toBe('author');
		expect(statusOf(db)).toBe('done');
		expect(await findTransferByToken(db, token)).toBeNull();
	});

	it('retire tout accès à l’ancien titulaire s’il l’a demandé, assistants IA compris', async () => {
		const db = seed();
		const { token, transfer } = await designate(db, false);
		await finalizeTransfer(db, token, SUCCESSOR, await issueSuccessorCode(db, transfer.id));
		expect(ownerOf(db)).toBe('u-next');
		expect(roleOf(db, 'u-owner')).toBeUndefined();
		expect(db.raw.prepare("SELECT COUNT(*) AS n FROM assistant_site_grants WHERE user_id = 'u-owner'").get()).toEqual({ n: 0 });
		expect(db.raw.prepare("SELECT COUNT(*) AS n FROM mcp_autonomy WHERE user_id = 'u-owner'").get()).toEqual({ n: 0 });
	});

	it('n’est lancé que par le super administrateur, avec le nom du site et une autre adresse', async () => {
		const db = seed();
		const input = { email: 'next@exemple.fr', keepPrevious: true, confirmation: 'La Galerie' };
		await expect(startTransfer(db, SITE, { userId: 'u-author', email: 'a@exemple.fr' }, input)).rejects.toThrow('Votre rôle');
		await expect(startTransfer(db, SITE, OWNER, { ...input, confirmation: 'galerie' })).rejects.toThrow('nom du site');
		await expect(startTransfer(db, SITE, OWNER, { ...input, email: 'OWNER@exemple.fr' })).rejects.toThrow();
		await expect(startTransfer(db, SITE, OWNER, { ...input, email: 'pas-une-adresse' })).rejects.toThrow();
		expect(await findActiveTransfer(db, 's1')).toBeNull();
	});

	it('n’envoie aucun lien tant que le super administrateur n’a pas saisi son code', async () => {
		const db = seed();
		await startTransfer(db, SITE, OWNER, { email: 'next@exemple.fr', keepPrevious: true, confirmation: 'La Galerie' });
		expect((await findActiveTransfer(db, 's1'))?.status).toBe('owner_code');
		await expect(confirmOwnerCode(db, 's1', 'u-author', '000000')).rejects.toThrow('Aucun transfert');
	});

	it('annule la demande au troisième code faux', async () => {
		const db = seed();
		const started = await startTransfer(db, SITE, OWNER, { email: 'next@exemple.fr', keepPrevious: true, confirmation: 'La Galerie' });
		const wrong = started.code === '000000' ? '111111' : '000000';
		await expect(confirmOwnerCode(db, 's1', OWNER.userId, wrong)).rejects.toThrow('Code incorrect');
		await expect(confirmOwnerCode(db, 's1', OWNER.userId, wrong)).rejects.toThrow('Code incorrect');
		await expect(confirmOwnerCode(db, 's1', OWNER.userId, wrong)).rejects.toThrow('Trois codes faux');
		await expect(confirmOwnerCode(db, 's1', OWNER.userId, started.code)).rejects.toThrow('Aucun transfert');
		expect(statusOf(db)).toBe('cancelled');
	});

	it('refuse un code expiré', async () => {
		const db = seed();
		const start = new Date('2026-12-03T10:00:00Z');
		const started = await startTransfer(db, SITE, OWNER, { email: 'next@exemple.fr', keepPrevious: true, confirmation: 'La Galerie' }, start);
		const later = new Date(start.getTime() + 11 * 60_000);
		await expect(confirmOwnerCode(db, 's1', OWNER.userId, started.code, later)).rejects.toThrow('expiré');
	});

	it('ne se finalise qu’avec le compte désigné et son code', async () => {
		const db = seed();
		const { token, transfer } = await designate(db);
		const code = await issueSuccessorCode(db, transfer.id);
		await expect(finalizeTransfer(db, token, { userId: 'u-author', email: 'author@exemple.fr' }, code)).rejects.toThrow('next@exemple.fr');
		await expect(finalizeTransfer(db, token, SUCCESSOR, '12345')).rejects.toThrow('Code incorrect');
		expect(ownerOf(db)).toBe('u-owner');
	});

	it('s’annule par le panneau ou par le lien de l’e-mail', async () => {
		const db = seed();
		const first = await designate(db);
		await cancelTransfer(db, 's1');
		await expect(finalizeTransfer(db, first.token, SUCCESSOR, '000000')).rejects.toThrow('Aucun transfert');
		expect(await transferSignupEmail(db, first.token)).toBeNull();

		const second = await designate(db);
		expect((await cancelTransferByToken(db, second.cancelToken))?.toEmail).toBe('next@exemple.fr');
		expect(await findTransferByToken(db, second.token)).toBeNull();
		expect(ownerOf(db)).toBe('u-owner');
	});

	it('ne touche à rien si le site a changé de mains entre-temps', async () => {
		const db = seed();
		const { token, transfer } = await designate(db);
		const code = await issueSuccessorCode(db, transfer.id);
		db.raw.prepare("UPDATE sites SET user_id = 'u-other' WHERE id = 's1'").run();
		await expect(finalizeTransfer(db, token, SUCCESSOR, code)).rejects.toThrow();
		expect(ownerOf(db)).toBe('u-other');
		expect(roleOf(db, 'u-next')).toBe('editor');
		expect(statusOf(db)).toBe('successor');
	});

	it('ne se finalise pas si la demande est annulée pendant la confirmation', async () => {
		const db = seed();
		const { token, transfer } = await designate(db);
		const code = await issueSuccessorCode(db, transfer.id);
		// Annulation qui arrive entre la lecture de la demande et l'écriture du transfert.
		const racing = {
			...db,
			prepare: db.prepare,
			async batch(statements: unknown[]) {
				await cancelTransfer(db, 's1');
				return db.batch(statements);
			}
		};
		await expect(finalizeTransfer(racing, token, SUCCESSOR, code)).rejects.toThrow('Aucun transfert');
		expect(ownerOf(db)).toBe('u-owner');
		expect(roleOf(db, 'u-next')).toBe('editor');
		expect(statusOf(db)).toBe('cancelled');
	});

	it('compte chaque code faux d’une rafale simultanée et annule la demande', async () => {
		const db = seed();
		const started = await startTransfer(db, SITE, OWNER, { email: 'next@exemple.fr', keepPrevious: true, confirmation: 'La Galerie' });
		const wrong = started.code === '000000' ? '111111' : '000000';
		await Promise.allSettled(Array.from({ length: 6 }, () => confirmOwnerCode(db, 's1', OWNER.userId, wrong)));
		const row = db.raw.prepare('SELECT status, failures FROM super_admin_transfers').get() as { status: string; failures: number };
		expect(row.status).toBe('cancelled');
		expect(row.failures).toBeGreaterThanOrEqual(3);
		await expect(confirmOwnerCode(db, 's1', OWNER.userId, started.code)).rejects.toThrow('Aucun transfert');
	});

	it('refuse le bon code une fois le plafond d’échecs atteint', async () => {
		const db = seed();
		const started = await startTransfer(db, SITE, OWNER, { email: 'next@exemple.fr', keepPrevious: true, confirmation: 'La Galerie' });
		// Échecs comptés par d'autres requêtes après la lecture de celle-ci.
		const stale = {
			...db,
			prepare(query: string) {
				if (query.startsWith('UPDATE super_admin_transfers') && query.includes("status = 'successor'")) {
					db.raw.prepare('UPDATE super_admin_transfers SET failures = 3').run();
				}
				return db.prepare(query);
			}
		};
		await expect(confirmOwnerCode(stale, 's1', OWNER.userId, started.code)).rejects.toThrow('Aucun transfert');
		expect((await findActiveTransfer(db, 's1'))?.status).toBe('owner_code');
	});

	it('n’envoie pas plus d’un code par minute au remplaçant', async () => {
		const db = seed();
		const { transfer } = await designate(db);
		const now = new Date();
		await issueSuccessorCode(db, transfer.id, now);
		await expect(issueSuccessorCode(db, transfer.id, new Date(now.getTime() + 30_000))).rejects.toThrow('attendez une minute');
		await expect(issueSuccessorCode(db, transfer.id, new Date(now.getTime() + 61_000))).resolves.toMatch(/^\d{6}$/);
	});

	it(`limite à ${TRANSFER_MAX_PER_DAY} demandes par 24 heures`, async () => {
		const db = seed();
		const input = { email: 'next@exemple.fr', keepPrevious: true, confirmation: 'La Galerie' };
		for (let i = 0; i < TRANSFER_MAX_PER_DAY; i++) await startTransfer(db, SITE, OWNER, input);
		await expect(startTransfer(db, SITE, OWNER, input)).rejects.toThrow('24 heures');
	});

	it('tire des codes à 6 chiffres', () => {
		for (let i = 0; i < 200; i++) expect(sixDigitCode()).toMatch(/^\d{6}$/);
	});
});
