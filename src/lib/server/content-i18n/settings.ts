/**
 * LIGHTFRAME — Réglages de la traduction automatique d'un site.
 */
import type { D1Like } from '#lib/db/d1-adapter.js';
import { decryptSecret, encryptSecret } from '#lib/server/backup/secret.js';

export type ProviderChoice = 'auto' | 'workers-ai' | 'google' | 'mymemory' | 'lingojet' | 'off';
export const PROVIDER_CHOICES: readonly ProviderChoice[] = ['auto', 'workers-ai', 'google', 'mymemory', 'lingojet', 'off'];
const SECRET_PURPOSE = 'google-translate-key';

export interface TranslationSettings {
	provider: ProviderChoice;
	/** Vrai quand une clé Google est enregistrée ; sa valeur ne sort jamais du serveur. */
	hasGoogleKey: boolean;
	myMemoryEmail: string;
	/** Contenus que la machine ne traduit pas (`page:<id>`, `post:<id>`) : mentions légales, prix… */
	excluded: string[];
}

/** Moteurs exécutés dans le navigateur : rangés dans `browser_engine`, `provider` valant alors 'off' (migration 0047). */
const BROWSER_CHOICES: readonly ProviderChoice[] = ['lingojet'];

type Row = { provider: Exclude<ProviderChoice, 'lingojet'>; browser_engine: string; google_key: string; mymemory_email: string; excluded: string };

export const DEFAULT_TRANSLATION_SETTINGS: TranslationSettings = { provider: 'auto', hasGoogleKey: false, myMemoryEmail: '', excluded: [] };

async function readRow(db: D1Like, siteId: string): Promise<Row | null> {
	return db.prepare('SELECT provider, browser_engine, google_key, mymemory_email, excluded FROM translation_settings WHERE site_id = ?1').bind(siteId).first<Row>();
}

function parseExcluded(raw: string): string[] {
	try {
		const list = JSON.parse(raw) as unknown;
		return Array.isArray(list) ? list.filter((entry): entry is string => typeof entry === 'string' && /^(page|post):[\w-]+$/.test(entry)) : [];
	} catch {
		return [];
	}
}

export async function getTranslationSettings(db: D1Like, siteId: string): Promise<TranslationSettings> {
	const row = await readRow(db, siteId);
	if (!row) return DEFAULT_TRANSLATION_SETTINGS;
	const provider = (BROWSER_CHOICES as readonly string[]).includes(row.browser_engine) ? (row.browser_engine as ProviderChoice) : row.provider;
	return { provider, hasGoogleKey: row.google_key !== '', myMemoryEmail: row.mymemory_email, excluded: parseExcluded(row.excluded) };
}

export class TranslationSettingsError extends Error {
	constructor(readonly code: 'provider' | 'email' | 'google_key') {
		super(`Réglages de traduction invalides : ${code}`);
	}
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface TranslationSettingsInput {
	provider: string;
	/** Vide : la clé déjà enregistrée est gardée. */
	googleKey: string;
	removeGoogleKey: boolean;
	myMemoryEmail: string;
	excluded: string[];
}

export async function saveTranslationSettings(db: D1Like, siteId: string, input: TranslationSettingsInput, instanceSecret: string): Promise<void> {
	if (!(PROVIDER_CHOICES as readonly string[]).includes(input.provider)) throw new TranslationSettingsError('provider');
	const email = input.myMemoryEmail.trim().toLowerCase();
	if (email && !EMAIL.test(email)) throw new TranslationSettingsError('email');
	const previous = await readRow(db, siteId);
	let key = input.removeGoogleKey ? '' : (previous?.google_key ?? '');
	const typed = input.googleKey.trim();
	if (typed) {
		if (!/^[\w-]{20,200}$/.test(typed)) throw new TranslationSettingsError('google_key');
		key = await encryptSecret(typed, instanceSecret, SECRET_PURPOSE);
	}
	if (input.provider === 'google' && !key) throw new TranslationSettingsError('google_key');
	const excluded = [...new Set(input.excluded)].filter((entry) => /^(page|post):[\w-]+$/.test(entry));
	const inBrowser = (BROWSER_CHOICES as readonly string[]).includes(input.provider);
	await db
		.prepare(
			`INSERT INTO translation_settings (site_id, provider, browser_engine, google_key, mymemory_email, excluded, updated_at)
			VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
			ON CONFLICT (site_id) DO UPDATE SET provider = excluded.provider, browser_engine = excluded.browser_engine,
				google_key = excluded.google_key, mymemory_email = excluded.mymemory_email, excluded = excluded.excluded,
				updated_at = excluded.updated_at`
		)
		.bind(siteId, inBrowser ? 'off' : input.provider, inBrowser ? input.provider : '', key, email, JSON.stringify(excluded), new Date().toISOString())
		.run();
}

/** Clé Google en clair, pour l'appel ; null sans clé enregistrée. */
export async function googleKeyOf(db: D1Like, siteId: string, instanceSecret: string): Promise<string | null> {
	const row = await readRow(db, siteId);
	if (!row?.google_key) return null;
	return decryptSecret(row.google_key, instanceSecret, SECRET_PURPOSE);
}
