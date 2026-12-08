/**
 * LIGHTFRAME — Lecture et restauration des tables d'un site.
 *
 * Une sauvegarde à restaurer est une entrée non fiable : elle peut venir d'un fichier envoyé ou
 * d'un stockage externe que le propriétaire du site contrôle. La restauration n'écrit donc que
 * dans le site demandé, ne modifie jamais un compte existant et ne donne aucun rôle de
 * propriétaire à un autre compte que celui du propriétaire en place.
 */
import type { D1Like } from '#lib/db/d1-adapter.js';
import { BackupError } from './errors.js';
import { BACKUP_TABLES, type Row, type TableSpec } from './format.js';

/** Base capable d'exécuter plusieurs écritures d'un seul tenant : tout passe, ou rien. */
export type BatchDb = D1Like & { batch(statements: unknown[]): Promise<unknown> };

export interface BackupDatabases {
	content: BatchDb;
	/** Base des comptes ; la même que `content` sur une instance à une seule base. */
	auth: BatchDb;
}

const CHUNK = 40;

function chunks<T>(list: T[], size: number): T[][] {
	const parts: T[][] = [];
	for (let start = 0; start < list.length; start += size) parts.push(list.slice(start, start + size));
	return parts;
}

const marks = (count: number, from = 1) => Array.from({ length: count }, (_, index) => `?${index + from}`).join(', ');

async function rows(db: D1Like, sql: string, values: unknown[]): Promise<Row[]> {
	const { results } = await db.prepare(sql).bind(...values).all<Row>();
	if (!results) throw new BackupError('internal', `lecture impossible : ${sql.slice(0, 60)}`);
	return results;
}

/** Comptes rattachés au site : son propriétaire et ses membres. */
async function accountIds(content: D1Like, siteId: string): Promise<string[]> {
	const found = await rows(
		content,
		'SELECT user_id AS id FROM sites WHERE id = ?1 UNION SELECT user_id AS id FROM site_members WHERE site_id = ?1',
		[siteId]
	);
	return found.map((row) => row.id).filter((id): id is string => typeof id === 'string' && id.length > 0);
}

/** Lignes d'une table pour un site, telles qu'en base. */
export async function readTable(dbs: BackupDatabases, siteId: string, spec: TableSpec): Promise<Row[]> {
	if (spec.base === 'content') return rows(dbs.content, spec.select, [siteId]);
	const ids = await accountIds(dbs.content, siteId);
	const found: Row[] = [];
	for (const part of chunks(ids, CHUNK)) found.push(...(await rows(dbs.auth, `${spec.select} (${marks(part.length)})`, part)));
	return found;
}

/** Colonnes actuelles de chaque table demandée, en une lecture. */
async function tableColumns(db: D1Like, tables: string[]): Promise<Map<string, string[]>> {
	const found = await rows(
		db,
		`SELECT m.name AS tbl, p.name AS col FROM sqlite_master m, pragma_table_info(m.name) p
			WHERE m.type = 'table' AND m.name IN (${marks(tables.length)})`,
		tables
	);
	const columns = new Map<string, string[]>();
	for (const row of found) columns.set(String(row.tbl), [...(columns.get(String(row.tbl)) ?? []), String(row.col)]);
	return columns;
}

/** Remplace l'identifiant du site d'origine par celui du site restauré, partout où il apparaît. */
function remap(value: unknown, from: string, to: string): unknown {
	return typeof value === 'string' && from !== to && value.includes(from) ? value.split(from).join(to) : value;
}

type Statement = { sql: string; values: unknown[] };

function insertStatement(table: string, row: Row, columns: string[], verb = 'INSERT'): Statement {
	const kept = columns.filter((column) => column in row);
	const names = kept.map((column) => `"${column}"`).join(', ');
	return { sql: `${verb} INTO "${table}" (${names}) VALUES (${marks(kept.length)})`, values: kept.map((column) => row[column]) };
}

/** Colonnes de `sites` propres à l'instance : une restauration ne les change pas. */
const SITE_KEPT = new Set(['id', 'user_id', 'slug', 'custom_domain']);
/** Colonnes d'un compte qu'une sauvegarde ne décide pas : l'offre vient de la facturation. */
const USER_SKIPPED = new Set(['plan']);
/** Tables rattachées à une autre : seules les lignes dont le parent est restauré sont gardées. */
const CHILDREN: Record<string, { parent: string; column: string }> = {
	page_versions: { parent: 'pages', column: 'page_id' },
	collection_items: { parent: 'collections', column: 'collection_id' }
};

export interface RestoreInput {
	/** Site où la sauvegarde est remise. */
	siteId: string;
	/** Site d'où vient la sauvegarde ; différent quand on restaure sur une autre instance. */
	sourceSiteId: string;
	/** Compte qui lance la restauration : il garde un accès d'administrateur. */
	userId: string;
	tables: Record<string, Row[]>;
}

async function execute(db: BatchDb, statements: Statement[]): Promise<void> {
	if (statements.length === 0) return;
	await db.batch(statements.map((statement) => db.prepare(statement.sql).bind(...statement.values)));
}

type SavedUser = Row & { id: string; email: string };

/**
 * Fait correspondre les comptes de la sauvegarde à ceux de l'instance. Un compte présent, par
 * son adresse ou par son identifiant, est repris tel qu'il est aujourd'hui ; seul un compte
 * inconnu est créé, avec son mot de passe et sa double authentification d'alors.
 */
async function matchAccounts(
	auth: D1Like,
	saved: SavedUser[]
): Promise<{ target: Map<string, string>; created: SavedUser[] }> {
	const byId = new Map<string, string>();
	const byEmail = new Map<string, string>();
	for (const part of chunks(saved, CHUNK)) {
		const found = await rows(
			auth,
			`SELECT id, email FROM user WHERE id IN (${marks(part.length)}) OR email IN (${marks(part.length, part.length + 1)})`,
			[...part.map((user) => user.id), ...part.map((user) => user.email)]
		);
		for (const row of found) {
			byId.set(String(row.id), String(row.id));
			byEmail.set(String(row.email), String(row.id));
		}
	}
	const target = new Map<string, string>();
	const created: SavedUser[] = [];
	const claimed = new Set<string>();
	for (const user of saved) {
		// L'adresse fait foi : deux comptes ne la partagent jamais, et elle désigne la même personne.
		const existing = byEmail.get(user.email) ?? byId.get(user.id);
		if (existing) {
			target.set(user.id, existing);
		} else if (!claimed.has(user.email)) {
			claimed.add(user.email);
			created.push(user);
			target.set(user.id, user.id);
		}
	}
	return { target, created };
}

const ROLES = ['owner', 'admin', 'editor', 'author'];

/**
 * Remet les tables d'une sauvegarde dans le site. Le contenu du site est remplacé d'un seul
 * tenant : si une écriture échoue, par exemple parce qu'une ligne porte l'identifiant d'une ligne
 * d'un autre site, rien n'est modifié.
 */
export async function restoreTables(dbs: BackupDatabases, input: RestoreInput): Promise<void> {
	const { siteId, sourceSiteId, userId, tables } = input;
	const mapped = (row: Row): Row =>
		Object.fromEntries(Object.entries(row).map(([key, value]) => [key, remap(value, sourceSiteId, siteId)]));
	const site = await dbs.content.prepare('SELECT user_id FROM sites WHERE id = ?1').bind(siteId).first<{ user_id: string }>();
	if (!site) throw new BackupError('internal', 'site introuvable au moment de restaurer');

	// Comptes : seuls ceux que la sauvegarde cite comme membres du site sont considérés.
	const memberRows = (tables.site_members ?? []).filter((row) => typeof row.user_id === 'string');
	const cited = new Set(memberRows.map((row) => String(row.user_id)));
	const savedUsers = (tables.user ?? []).filter(
		(row): row is SavedUser => typeof row.id === 'string' && typeof row.email === 'string' && cited.has(row.id)
	);
	const { target, created } = await matchAccounts(dbs.auth, savedUsers);
	const createdIds = new Set(created.map((user) => user.id));
	const authColumns = await tableColumns(dbs.auth, ['user', 'account', 'twoFactor', 'totp_authenticators']);
	const auth: Statement[] = [];
	const userColumns = (authColumns.get('user') ?? []).filter((column) => !USER_SKIPPED.has(column));
	for (const user of created) auth.push(insertStatement('user', user, userColumns));
	for (const table of ['account', 'twoFactor'] as const) {
		for (const row of tables[table] ?? []) {
			if (createdIds.has(String(row.userId))) auth.push(insertStatement(table, row, authColumns.get(table) ?? [], 'INSERT OR IGNORE'));
		}
	}
	for (const row of tables.totp_authenticators ?? []) {
		if (createdIds.has(String(row.user_id))) {
			auth.push(insertStatement('totp_authenticators', row, authColumns.get('totp_authenticators') ?? [], 'INSERT OR IGNORE'));
		}
	}

	// Membres : un seul propriétaire, celui en place ; la personne qui restaure reste administratrice.
	// Le propriétaire inscrit dans la sauvegarde ne revient pas : après un transfert de propriété, ou
	// sur une autre instance, l'ancien propriétaire n'a plus accès tant que le nouveau ne l'invite pas.
	const now = new Date().toISOString();
	const members = new Map<string, Row>();
	for (const row of memberRows) {
		const account = target.get(String(row.user_id));
		if (!account || members.has(account) || row.role === 'owner' || !ROLES.includes(String(row.role))) continue;
		members.set(account, { ...row, user_id: account });
	}
	const seat = (account: string, role: 'owner' | 'admin') => {
		const current = members.get(account);
		if (!current) members.set(account, { id: crypto.randomUUID(), site_id: siteId, user_id: account, role, created_at: now, updated_at: now });
		else if (role === 'owner' || !['owner', 'admin'].includes(String(current.role))) members.set(account, { ...current, role });
	};
	seat(site.user_id, 'owner');
	if (userId !== site.user_id) seat(userId, 'admin');

	const names = BACKUP_TABLES.filter((spec) => spec.base === 'content').map((spec) => spec.name);
	const columns = await tableColumns(dbs.content, names);
	const content: Statement[] = [];
	for (const spec of BACKUP_TABLES) {
		if (spec.base === 'content' && spec.restore === 'replace' && spec.clear) content.push({ sql: spec.clear, values: [siteId] });
	}
	// Lignes orphelines (parent déjà supprimé) : elles n'appartiennent plus à aucun site et
	// bloqueraient le retour d'une ligne de même identifiant.
	for (const [table, { parent, column }] of Object.entries(CHILDREN)) {
		content.push({ sql: `DELETE FROM "${table}" WHERE "${column}" NOT IN (SELECT id FROM "${parent}")`, values: [] });
	}

	const restoredIds = new Map<string, Set<string>>();
	// Les tables rattachées à une autre passent après elle : elles ne gardent que les lignes de ses lignes restaurées.
	const ordered = [...BACKUP_TABLES.filter((spec) => !CHILDREN[spec.name]), ...BACKUP_TABLES.filter((spec) => CHILDREN[spec.name])];
	for (const spec of ordered) {
		if (spec.base !== 'content') continue;
		const tableColumnsNow = columns.get(spec.name) ?? [];
		let saved = spec.name === 'site_members' ? [...members.values()] : (tables[spec.name] ?? []).map(mapped);
		if (spec.restore === 'site') {
			const row = saved[0];
			if (!row) throw new BackupError('incomplete', 'data/sites.json');
			const updated = tableColumnsNow.filter((column) => column in row && !SITE_KEPT.has(column));
			if (updated.length > 0) {
				content.push({
					sql: `UPDATE sites SET ${updated.map((column, index) => `"${column}" = ?${index + 1}`).join(', ')} WHERE id = ?${updated.length + 1}`,
					values: [...updated.map((column) => row[column]), siteId]
				});
			}
			continue;
		}
		if (spec.restore !== 'replace') continue;
		const child = CHILDREN[spec.name];
		if (child) {
			const parents = restoredIds.get(child.parent) ?? new Set<string>();
			saved = saved.filter((row) => parents.has(String(row[child.column])));
		}
		// Toute ligne est écrite dans le site restauré, quel que soit le site que la sauvegarde annonce.
		if (tableColumnsNow.includes('site_id')) saved = saved.map((row) => ({ ...row, site_id: siteId }));
		restoredIds.set(spec.name, new Set(saved.map((row) => String(row.id))));
		for (const row of saved) content.push(insertStatement(spec.name, row, tableColumnsNow));
	}

	// Les comptes d'abord : un membre restauré doit retrouver son compte.
	await execute(dbs.auth, auth);
	await execute(dbs.content, content);
}
