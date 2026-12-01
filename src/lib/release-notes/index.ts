/**
 * LIGHTFRAME - Nouveautés des mises à jour, rédigées pour les clients.
 *
 * Un fichier par version dans `data/<version>.json`, dans les six langues de l'administration.
 * Le service central lit le même fichier dans le dépôt pour décrire une version pas encore installée.
 */
import type { Locale } from '#lib/i18n.js';
import { compareVersions } from '#lib/utils/semver.js';

type Localized = Record<Locale, string>;

export interface ReleaseNotes {
	version: string;
	/** Date de publication (AAAA-MM-JJ) ; null tant que la version n'est pas publiée. */
	date: string | null;
	items: Array<{ title: Localized; text: Localized }>;
}

export interface LocalizedReleaseNotes {
	version: string;
	date: string | null;
	items: Array<{ title: string; text: string }>;
}

const files = import.meta.glob<ReleaseNotes>('./data/*.json', { eager: true, import: 'default' });

/** Toutes les versions rédigées, de la plus récente à la plus ancienne. */
export const RELEASE_NOTES: readonly ReleaseNotes[] = Object.values(files).sort((a, b) => compareVersions(b.version, a.version));

export function localizeNotes(notes: ReleaseNotes, locale: Locale): LocalizedReleaseNotes {
	return {
		version: notes.version,
		date: notes.date,
		items: notes.items.map((item) => ({ title: item.title[locale], text: item.text[locale] }))
	};
}

/** Nouveautés des versions déjà installées : jamais celles d'une version à venir. */
export function installedNotes(installed: string, locale: Locale): LocalizedReleaseNotes[] {
	return RELEASE_NOTES.filter((notes) => compareVersions(notes.version, installed) <= 0).map((notes) => localizeNotes(notes, locale));
}

/** Notes reçues du service central : gardées seulement si elles ont la forme attendue. */
export function parseReleaseNotes(value: unknown, locales: readonly Locale[]): ReleaseNotes | null {
	if (!value || typeof value !== 'object') return null;
	const raw = value as { version?: unknown; date?: unknown; items?: unknown };
	if (typeof raw.version !== 'string' || !Array.isArray(raw.items) || raw.items.length === 0) return null;
	const complete = (text: unknown): text is Localized =>
		Boolean(text) && typeof text === 'object' && locales.every((locale) => typeof (text as Record<string, unknown>)[locale] === 'string');
	const items = raw.items.filter(
		(item): item is { title: Localized; text: Localized } =>
			Boolean(item) && typeof item === 'object' && complete((item as { title?: unknown }).title) && complete((item as { text?: unknown }).text)
	);
	if (items.length !== raw.items.length) return null;
	return { version: raw.version, date: typeof raw.date === 'string' ? raw.date : null, items };
}
