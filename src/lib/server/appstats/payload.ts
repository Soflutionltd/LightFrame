/**
 * LIGHTFRAME - Statistiques d'application : ce que l'application envoie à `POST /api/collect/app`.
 *
 * Un événement par requête. Objet strict : tout champ inconnu est refusé, donc aucun identifiant
 * d'appareil ni de personne ne peut être envoyé, encore moins enregistré.
 */
import { z } from 'zod';
import { APP_PLATFORMS } from '#lib/types/appstats.js';

/** Même limite que la collecte du site. */
export const APP_EVENT_MAX_BYTES = 4096;
export const APP_EVENT_NAME_MAX = 64;
export const APP_EVENT_LABEL_MAX = 120;

/** Écran ou événement : minuscules, chiffres, `_`, `-`, `.` et `/`. */
const NAME = /^[a-z0-9_./-]+$/;
/** Version de l'application ou du système : `2.4.1`, `2.4.1+312`, `15`, `18.1.1`. */
const VERSION = /^[0-9A-Za-z][0-9A-Za-z.+_-]*$/;

const version = z.string().max(32).regex(VERSION).optional();

const common = {
	platform: z.enum(APP_PLATFORMS),
	app_version: version,
	os_version: version,
	/** Langue de l'application (`fr`, `fr-FR`) ; une valeur qui n'en est pas une est ignorée. */
	language: z.string().max(35).optional()
};

export const appEventSchema = z.discriminatedUnion('type', [
	z.strictObject({ type: z.literal('open'), ...common }),
	z.strictObject({
		type: z.enum(['screen', 'event']),
		name: z.string().min(1).max(APP_EVENT_NAME_MAX).regex(NAME),
		label: z.string().max(APP_EVENT_LABEL_MAX).optional(),
		...common
	})
]);

export type AppEventPayload = z.infer<typeof appEventSchema>;
