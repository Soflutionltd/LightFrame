/**
 * LIGHTFRAME — Dates de publication : programmation d'une page, date d'un article.
 *
 * Les dates sont gardées en ISO UTC (`toISOString`) : comparées comme du texte en SQL, elles
 * se rangent dans l'ordre du temps.
 */

/** Une programmation laisse au moins une minute et au plus un an. */
const MIN_AHEAD_MS = 60_000;
const MAX_AHEAD_MS = 366 * 24 * 3600_000;

export type PublishDateError = 'invalid' | 'past' | 'too_far';
export type PublishDate = { at: string } | { error: PublishDateError };

function readDate(raw: unknown): number | null {
	if (typeof raw !== 'string' || raw.length > 40) return null;
	const time = Date.parse(raw);
	// Avant 1970, le format ISO change (années signées) et ne se compare plus comme du texte.
	return Number.isNaN(time) || time < 0 ? null : time;
}

/** Heure de mise en ligne d'une page programmée : dans le futur, à un an au plus. */
export function parseScheduleDate(raw: unknown, now = Date.now()): PublishDate {
	const time = readDate(raw);
	if (time === null) return { error: 'invalid' };
	if (time < now + MIN_AHEAD_MS) return { error: 'past' };
	if (time > now + MAX_AHEAD_MS) return { error: 'too_far' };
	return { at: new Date(time).toISOString() };
}

/** Date d'un article : passée, il est daté de ce jour ; future, il est programmé. */
export function parsePostDate(raw: unknown, now = Date.now()): PublishDate {
	const time = readDate(raw);
	if (time === null) return { error: 'invalid' };
	if (time > now + MAX_AHEAD_MS) return { error: 'too_far' };
	return { at: new Date(time).toISOString() };
}

/** Article publié dont la date n'est pas encore arrivée. */
export function isScheduled(publishedAt: string | null | undefined, now = Date.now()): boolean {
	return Boolean(publishedAt) && Date.parse(publishedAt as string) > now;
}

/** Valeur d'un champ `datetime-local` (heure du navigateur) pour une date ISO. */
export function toLocalInput(iso: string | null | undefined): string {
	if (!iso) return '';
	const date = new Date(iso);
	if (Number.isNaN(date.getTime())) return '';
	const pad = (value: number) => String(value).padStart(2, '0');
	return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** Date ISO d'une valeur de champ `datetime-local`, lue dans l'heure du navigateur ; null si vide ou invalide. */
export function fromLocalInput(value: string): string | null {
	if (!value) return null;
	const date = new Date(value);
	return Number.isNaN(date.getTime()) ? null : date.toISOString();
}
