/**
 * LIGHTFRAME — Mémoire d'un site pour les assistants IA : consignes et carnet de travail.
 *
 * Une conversation d'assistant ne garde rien de la précédente. Les consignes du site (écrites par
 * un administrateur, dans l'administration) et le carnet de travail (tenu par les assistants) sont
 * rangés dans le site : toute nouvelle conversation les reçoit avec `site_overview`.
 *
 * Les consignes viennent de la personne : l'assistant les suit. Le carnet est écrit par un
 * assistant, qui lit du contenu écrit par d'autres : il est rendu comme un compte rendu, jamais
 * comme des consignes, et la personne peut l'effacer.
 */
import type { D1Like } from '#lib/db/d1-adapter.js';

export const MAX_BRIEF_LENGTH = 4000;
export const MAX_NOTE_LENGTH = 600;
/** Notes gardées par site : au-delà, les plus anciennes notes réglées partent, puis les plus anciennes. */
export const MAX_NOTES_PER_SITE = 200;
/** Notes rendues à l'assistant avec la vue d'ensemble du site. */
export const NOTES_IN_OVERVIEW = 30;

/** `decision` : convenu avec la personne. `done` : fait. `todo` : reste à faire. `question` : attend sa réponse. */
export const NOTE_KINDS = ['decision', 'done', 'todo', 'question'] as const;
export type NoteKind = (typeof NOTE_KINDS)[number];

export interface AssistantNote {
	id: string;
	siteId: string;
	kind: NoteKind;
	body: string;
	createdAt: string;
	/** null tant que la note est ouverte. */
	closedAt: string | null;
}

interface NoteRow {
	id: string;
	site_id: string;
	kind: NoteKind;
	body: string;
	created_at: string;
	closed_at: string | null;
}

const toNote = (row: NoteRow): AssistantNote => ({
	id: row.id,
	siteId: row.site_id,
	kind: row.kind,
	body: row.body,
	createdAt: row.created_at,
	closedAt: row.closed_at
});

/** Nombre de lignes touchées, que la base soit D1 (`meta.changes`) ou SQLite (`changes`). */
function changesOf(result: unknown): number {
	const value = result as { meta?: { changes?: number }; changes?: number | bigint } | null;
	return Number(value?.meta?.changes ?? value?.changes ?? 0);
}

/** Un formulaire envoie ses retours à la ligne en deux caractères : un seul est gardé et compté. */
export function normalizeBrief(brief: string): string {
	return brief.replace(/\r\n?/g, '\n').trim();
}

/** Consignes du site ; chaîne vide s'il n'y en a pas. */
export async function getBrief(db: D1Like, siteId: string): Promise<string> {
	const row = await db.prepare('SELECT brief FROM assistant_briefs WHERE site_id = ?').bind(siteId).first<{ brief: string }>();
	return row?.brief ?? '';
}

/** Enregistre les consignes du site ; un texte vide les retire. */
export async function setBrief(db: D1Like, siteId: string, brief: string, userId: string): Promise<void> {
	const text = normalizeBrief(brief);
	if (text.length > MAX_BRIEF_LENGTH) throw new Error(`Brief longer than ${MAX_BRIEF_LENGTH} characters.`);
	if (!text) {
		await db.prepare('DELETE FROM assistant_briefs WHERE site_id = ?').bind(siteId).run();
		return;
	}
	await db
		.prepare(
			`INSERT INTO assistant_briefs (site_id, brief, updated_at, updated_by) VALUES (?, ?, ?, ?)
			 ON CONFLICT (site_id) DO UPDATE SET brief = excluded.brief, updated_at = excluded.updated_at, updated_by = excluded.updated_by`
		)
		.bind(siteId, text, new Date().toISOString(), userId)
		.run();
}

/** Notes du site, ouvertes d'abord, puis de la plus récente à la plus ancienne. */
export async function listNotes(db: D1Like, siteId: string, limit = MAX_NOTES_PER_SITE): Promise<AssistantNote[]> {
	const { results } = await db
		.prepare(
			'SELECT * FROM assistant_notes WHERE site_id = ? ORDER BY closed_at IS NOT NULL, created_at DESC, rowid DESC LIMIT ?'
		)
		.bind(siteId, limit)
		.all<NoteRow>();
	return (results ?? []).map(toNote);
}

export async function countOpenNotes(db: D1Like, siteId: string): Promise<number> {
	const row = await db
		.prepare('SELECT COUNT(*) AS n FROM assistant_notes WHERE site_id = ? AND closed_at IS NULL')
		.bind(siteId)
		.first<{ n: number }>();
	return Number(row?.n ?? 0);
}

export async function addNote(
	db: D1Like,
	input: { siteId: string; kind: NoteKind; body: string; userId: string }
): Promise<AssistantNote> {
	const body = input.body.trim();
	if (!body) throw new Error('Empty note.');
	if (body.length > MAX_NOTE_LENGTH) throw new Error(`Note longer than ${MAX_NOTE_LENGTH} characters.`);
	const note: AssistantNote = {
		id: crypto.randomUUID(),
		siteId: input.siteId,
		kind: input.kind,
		body,
		createdAt: new Date().toISOString(),
		closedAt: null
	};
	await db
		.prepare('INSERT INTO assistant_notes (id, site_id, kind, body, created_at, created_by) VALUES (?, ?, ?, ?, ?, ?)')
		.bind(note.id, note.siteId, note.kind, note.body, note.createdAt, input.userId)
		.run();
	// Le carnet reste court : les notes réglées les plus anciennes partent d'abord.
	await db
		.prepare(
			`DELETE FROM assistant_notes WHERE site_id = ? AND id NOT IN
			   (SELECT id FROM assistant_notes WHERE site_id = ? ORDER BY closed_at IS NOT NULL, created_at DESC, rowid DESC LIMIT ?)`
		)
		.bind(input.siteId, input.siteId, MAX_NOTES_PER_SITE)
		.run();
	return note;
}

/** Marque une note comme réglée. `false` si elle n'existe pas sur ce site ou l'est déjà. */
export async function closeNote(db: D1Like, siteId: string, noteId: string): Promise<boolean> {
	const result = await db
		.prepare('UPDATE assistant_notes SET closed_at = ? WHERE id = ? AND site_id = ? AND closed_at IS NULL')
		.bind(new Date().toISOString(), noteId, siteId)
		.run();
	return changesOf(result) > 0;
}

/** Efface une note, ou tout le carnet du site sans `noteId`. Rend le nombre de notes effacées. */
export async function deleteNotes(db: D1Like, siteId: string, noteId?: string): Promise<number> {
	const result = noteId
		? await db.prepare('DELETE FROM assistant_notes WHERE id = ? AND site_id = ?').bind(noteId, siteId).run()
		: await db.prepare('DELETE FROM assistant_notes WHERE site_id = ?').bind(siteId).run();
	return changesOf(result);
}
