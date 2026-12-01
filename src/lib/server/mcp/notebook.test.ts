/**
 * Consignes du site et carnet de travail des assistants, sur un vrai SQLite portant la migration.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { memoryD1 } from '../../../test/memory-d1';
import type { D1Like } from '#lib/db/d1-adapter.js';
import {
	MAX_BRIEF_LENGTH,
	MAX_NOTE_LENGTH,
	MAX_NOTES_PER_SITE,
	addNote,
	closeNote,
	countOpenNotes,
	deleteNotes,
	getBrief,
	listNotes,
	setBrief
} from './notebook.js';

const note = (db: D1Like, body: string, kind: 'decision' | 'done' | 'todo' | 'question' = 'decision', siteId = 'site-1') =>
	addNote(db, { siteId, kind, body, userId: 'ana' });

describe('consignes du site', () => {
	let db: D1Like;

	beforeEach(() => {
		db = memoryD1(['0035_assistant_notebook.sql']);
	});

	it('sont vides tant que rien n’est écrit, puis remplacées à chaque enregistrement', async () => {
		expect(await getBrief(db, 'site-1')).toBe('');
		await setBrief(db, 'site-1', '  Ton sobre.  ', 'ana');
		await setBrief(db, 'site-1', 'Ton sobre, sans superlatifs.', 'matt');
		expect(await getBrief(db, 'site-1')).toBe('Ton sobre, sans superlatifs.');
		expect(await getBrief(db, 'site-2')).toBe('');
	});

	it('sont retirées par un texte vide et refusées au-delà de la longueur permise', async () => {
		await setBrief(db, 'site-1', 'Ton sobre.', 'ana');
		await setBrief(db, 'site-1', '   ', 'ana');
		expect(await getBrief(db, 'site-1')).toBe('');
		await expect(setBrief(db, 'site-1', 'x'.repeat(MAX_BRIEF_LENGTH + 1), 'ana')).rejects.toThrow(/longer than/);
	});

	it('comptent un retour à la ligne de formulaire pour un seul caractère', async () => {
		const lines = Array.from({ length: MAX_BRIEF_LENGTH / 2 }, () => 'x').join('\r\n');
		await setBrief(db, 'site-1', lines, 'ana');
		expect(await getBrief(db, 'site-1')).toBe(lines.replaceAll('\r\n', '\n'));
	});
});

describe('carnet de travail', () => {
	let db: D1Like;

	beforeEach(() => {
		db = memoryD1(['0035_assistant_notebook.sql']);
	});

	it('rend les notes ouvertes d’abord, et seulement celles du site', async () => {
		const first = await note(db, 'Structure des cinq pages validée');
		await note(db, 'Page À propos réécrite en brouillon', 'done');
		await note(db, 'Autre site', 'todo', 'site-2');
		expect(await closeNote(db, 'site-1', first.id)).toBe(true);
		const notes = await listNotes(db, 'site-1');
		expect(notes.map((row) => [row.body, row.closedAt !== null])).toEqual([
			['Page À propos réécrite en brouillon', false],
			['Structure des cinq pages validée', true]
		]);
		expect(await countOpenNotes(db, 'site-1')).toBe(1);
	});

	it('ne règle ni n’efface une note depuis un autre site', async () => {
		const row = await note(db, 'Quelles villes citer ?', 'question');
		expect(await closeNote(db, 'site-2', row.id)).toBe(false);
		expect(await deleteNotes(db, 'site-2', row.id)).toBe(0);
		expect(await closeNote(db, 'site-1', row.id)).toBe(true);
		expect(await closeNote(db, 'site-1', row.id)).toBe(false);
	});

	it('refuse une note vide ou trop longue', async () => {
		await expect(note(db, '   ')).rejects.toThrow(/Empty note/);
		await expect(note(db, 'x'.repeat(MAX_NOTE_LENGTH + 1))).rejects.toThrow(/longer than/);
	});

	it('reste court : les notes réglées les plus anciennes partent d’abord', async () => {
		const closed = await note(db, 'ancienne note réglée');
		await closeNote(db, 'site-1', closed.id);
		for (let index = 0; index < MAX_NOTES_PER_SITE; index += 1) await note(db, `note ${index}`);
		const notes = await listNotes(db, 'site-1');
		expect(notes).toHaveLength(MAX_NOTES_PER_SITE);
		expect(notes.some((row) => row.id === closed.id)).toBe(false);
	});

	it('s’efface note par note ou en entier', async () => {
		const row = await note(db, 'à effacer');
		await note(db, 'à garder');
		expect(await deleteNotes(db, 'site-1', row.id)).toBe(1);
		expect(await deleteNotes(db, 'site-1')).toBe(1);
		expect(await listNotes(db, 'site-1')).toEqual([]);
	});
});
