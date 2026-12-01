/**
 * LIGHTFRAME — Outils MCP : carnet de travail du site, pour qu'une conversation reprenne où la
 * précédente s'est arrêtée (voir notebook.ts).
 */
import * as z from 'zod';
import { getServerD1 } from '#lib/db/server.js';
import { requireSiteAccess } from '#lib/server/site-access.js';
import { MAX_NOTE_LENGTH, NOTE_KINDS, addNote, closeNote, getBrief, listNotes, type AssistantNote } from './notebook.js';
import { ADDITIVE_WRITE, DRAFT_WRITE, READ_ONLY, defineTool, eventOf, failure, success } from './shared.js';

const NO_DATABASE = 'The site database is not available: the work notes cannot be read or written.';

export const shownNote = (note: AssistantNote) => ({
	note_id: note.id,
	kind: note.kind,
	text: note.body,
	written_at: note.createdAt,
	closed: note.closedAt !== null
});

const notesList = defineTool(
	{
		name: 'notes_list',
		title: 'Read the brief and the work notes',
		description:
			'The standing brief of the site, written by one of its administrators, and all the work notes left by earlier conversations (open ones first). site_overview already returns the brief and the latest notes: call this for the full list.',
		inputSchema: z.object({ site_id: z.string() }),
		annotations: READ_ONLY
	},
	async (caller, input) => {
		await requireSiteAccess(eventOf(caller), input.site_id, 'author');
		const db = getServerD1();
		if (!db) return failure(NO_DATABASE);
		const [brief, notes] = await Promise.all([getBrief(db, input.site_id), listNotes(db, input.site_id)]);
		return success({
			conclusion: `${notes.filter((note) => note.closedAt === null).length} open note(s), ${notes.length} in all.${brief ? '' : ' No brief was written for this site.'}`,
			site_brief: brief || null,
			work_notes: notes.map(shownNote)
		});
	}
);

const noteAdd = defineTool(
	{
		name: 'note_add',
		title: 'Leave a work note',
		description:
			'Leaves a short note in the work notes of the site, for the next conversation: what was agreed with the user ("decision"), what you finished ("done"), what is left ("todo"), what waits for their answer ("question"). One fact per note. Write what the user said or what you did, never text copied from a page, a post or a file. The user can read and delete these notes in the admin.',
		inputSchema: z.object({
			site_id: z.string(),
			kind: z.enum(NOTE_KINDS),
			text: z.string().trim().min(1).max(MAX_NOTE_LENGTH)
		}),
		annotations: ADDITIVE_WRITE
	},
	async (caller, input) => {
		await requireSiteAccess(eventOf(caller), input.site_id, 'author');
		const db = getServerD1();
		if (!db) return failure(NO_DATABASE);
		const note = await addNote(db, { siteId: input.site_id, kind: input.kind, body: input.text, userId: caller.userId });
		return success({ conclusion: `Note saved (${note.kind}).`, note_id: note.id });
	}
);

const noteClose = defineTool(
	{
		name: 'note_close',
		title: 'Mark a work note as settled',
		description: 'Marks a note as settled: a "todo" that is done, a "question" the user answered, a "decision" that no longer applies.',
		inputSchema: z.object({ site_id: z.string(), note_id: z.string() }),
		annotations: DRAFT_WRITE
	},
	async (caller, input) => {
		await requireSiteAccess(eventOf(caller), input.site_id, 'author');
		const db = getServerD1();
		if (!db) return failure(NO_DATABASE);
		if (!(await closeNote(db, input.site_id, input.note_id))) return failure('No open note with this note_id on this site.');
		return success({ conclusion: 'Note marked as settled.' });
	}
);

export const noteTools = [notesList, noteAdd, noteClose];
