/**
 * LIGHTFRAME — Journal des modifications d'une page et éclaircissage des versions automatiques.
 *
 * Le journal décrit chaque écriture du brouillon (pour lire) ; les versions automatiques gardent
 * le brouillon entier (pour restaurer). Fonctions pures, appelées par l'adaptateur D1.
 */
import type { Block } from '#lib/types/index.js';
import type { PageChangeItem } from '#lib/types/page.js';
import { diffBlocks } from '#lib/utils/revision-diff/index.js';

/** Longueur gardée pour l'avant / après d'un champ : le journal sert à lire, pas à restaurer. */
const MAX_VALUE_LENGTH = 300;
/** Au-delà, le détail des champs d'une écriture n'est plus gardé (collage massif, import). */
const MAX_ITEMS = 200;

/** Écart minimal entre deux versions automatiques d'une page. */
export const AUTO_VERSION_INTERVAL_MS = 60_000;
/** Durée de conservation du détail du journal. */
export const JOURNAL_KEPT_MS = 90 * 24 * 3_600_000;

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
/** Toutes les versions automatiques sont gardées pendant cette durée. */
const AUTO_KEPT_ALL_MS = DAY_MS;
/** Ensuite une par heure jusqu'à cet âge, puis une par jour. */
const AUTO_KEPT_HOURLY_MS = 30 * DAY_MS;
/** Au-delà, les versions automatiques sont effacées. */
const AUTO_KEPT_MS = 365 * DAY_MS;

function shorten(value: string): string {
	return value.length > MAX_VALUE_LENGTH ? `${value.slice(0, MAX_VALUE_LENGTH - 1)}…` : value;
}

/** Ce qu'une écriture change dans les blocs ; tableau vide si elle ne change rien. */
export function journalItems(before: readonly Block[], after: readonly Block[]): PageChangeItem[] {
	const diff = diffBlocks(before, after);
	if (diff.identical) return [];
	return diff.changes.slice(0, MAX_ITEMS).map((change) => ({
		id: change.id,
		component: change.component,
		excerpt: change.excerpt,
		kind: change.kind,
		moved: change.moved,
		fields: change.fields.map((field) => ({
			key: field.key,
			before: shorten(field.before),
			after: shorten(field.after)
		}))
	}));
}

/**
 * Versions automatiques à effacer : toutes gardées 24 h, puis la plus récente de chaque heure
 * pendant 30 jours, puis la plus récente de chaque jour pendant un an.
 */
export function autoVersionsToDrop(versions: ReadonlyArray<{ id: string; created_at: string }>, now: number): string[] {
	const dropped: string[] = [];
	const keptSlots = new Set<string>();
	const newestFirst = [...versions].sort((a, b) => b.created_at.localeCompare(a.created_at));
	for (const version of newestFirst) {
		const time = Date.parse(version.created_at);
		const age = now - time;
		if (age <= AUTO_KEPT_ALL_MS) continue;
		if (age > AUTO_KEPT_MS) {
			dropped.push(version.id);
			continue;
		}
		const slot = age <= AUTO_KEPT_HOURLY_MS ? `h${Math.floor(time / HOUR_MS)}` : `d${Math.floor(time / DAY_MS)}`;
		if (keptSlots.has(slot)) dropped.push(version.id);
		else keptSlots.add(slot);
	}
	return dropped;
}
