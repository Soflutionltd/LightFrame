/**
 * LIGHTFRAME — Traduction automatique sur l'instance : moteur du site et demandes de traduction.
 */
import { env, waitUntil } from 'cloudflare:workers';
import { getServerD1 } from '#lib/db/server.js';
import { runQueue, type EngineContext } from './engine.js';
import { BROWSER_ENGINE, googleProvider, myMemoryProvider, workersAiAccountUsage, workersAiProvider, type EngineId, type Provider } from './providers.js';
import { getTranslationSettings, googleKeyOf } from './settings.js';
import { enqueue, type Owner } from './store.js';

/** Moteur que le site utiliserait, et pourquoi aucun quand il n'y en a pas. */
export async function providerChoice(siteId: string): Promise<{ id: EngineId | null; reason?: 'off' | 'no_workers_ai' | 'no_google_key' | 'no_engine' }> {
	const db = getServerD1();
	if (!db) return { id: null, reason: 'off' };
	const settings = await getTranslationSettings(db, siteId);
	if (settings.provider === 'off') return { id: null, reason: 'off' };
	// Automatique : jamais un service tiers que l'administrateur n'a pas choisi (le contenu du site
	// lui serait envoyé). Sans Workers AI ni clé Google, il faut choisir MyMemory soi-même.
	if (settings.provider === 'auto') return env.AI ? { id: 'workers-ai' } : settings.hasGoogleKey ? { id: 'google' } : { id: null, reason: 'no_engine' };
	if (settings.provider === 'workers-ai' && !env.AI) return { id: null, reason: 'no_workers_ai' };
	if (settings.provider === 'google' && !settings.hasGoogleKey) return { id: null, reason: 'no_google_key' };
	return { id: settings.provider };
}

export async function providerFor(siteId: string): Promise<Provider | null> {
	const db = getServerD1();
	if (!db) return null;
	const { id } = await providerChoice(siteId);
	if (id === 'workers-ai' && env.AI) {
		const { CF_ACCOUNT_ID: accountId, CF_AI_USAGE_TOKEN: token } = env;
		const accountUsage = typeof accountId === 'string' && accountId && typeof token === 'string' && token ? workersAiAccountUsage(accountId, token) : undefined;
		return workersAiProvider(env.AI, accountUsage);
	}
	if (id === 'google') {
		const secret = env.BETTER_AUTH_SECRET;
		const key = typeof secret === 'string' ? await googleKeyOf(db, siteId, secret) : null;
		return key ? googleProvider(key) : null;
	}
	if (id === 'mymemory') return myMemoryProvider((await getTranslationSettings(db, siteId)).myMemoryEmail);
	return null;
}

/** Vrai quand le site traduit dans le navigateur de l'administrateur : le Worker laisse alors sa file intacte. */
export async function translatesInBrowser(siteId: string): Promise<boolean> {
	return (await providerChoice(siteId)).id === BROWSER_ENGINE;
}

export function translationContext(): EngineContext | null {
	const db = getServerD1();
	return db ? { db, provider: providerFor, inBrowser: translatesInBrowser, now: () => new Date() } : null;
}

/** Le site a-t-il au moins une langue secondaire ? Sinon rien n'entre dans la file. */
async function isMultilingual(siteId: string): Promise<boolean> {
	const db = getServerD1();
	if (!db) return false;
	const row = await db.prepare('SELECT settings FROM sites WHERE id = ?1').bind(siteId).first<{ settings: string | null }>();
	try {
		const languages = (JSON.parse(row?.settings ?? '{}') as { languages?: unknown }).languages;
		return Array.isArray(languages) && languages.length > 0;
	} catch {
		return false;
	}
}

/**
 * Met un contenu publié en file de traduction. `now` : la file est traitée tout de suite, en tâche
 * de fond, pour une action explicite (publication d'une page, des menus, des réglages) ; sinon la
 * tâche horaire s'en charge, une fois la saisie terminée.
 */
export async function requestTranslation(owners: Owner[], options: { now: boolean }): Promise<void> {
	const db = getServerD1();
	if (!db || owners.length === 0 || !(await isMultilingual(owners[0].siteId))) return;
	for (const owner of owners) await enqueue(db, owner);
	if (!options.now) return;
	const ctx = translationContext();
	if (!ctx) return;
	// Tâche de fond : la réponse part sans attendre la traduction.
	waitUntil(runQueue(ctx, { deadline: Date.now() + 25_000 }, owners[0].siteId).catch(() => undefined));
}

/** Tout le contenu publié d'un site : après l'ajout d'une langue. */
export async function requestSiteTranslation(siteId: string): Promise<void> {
	const db = getServerD1();
	if (!db) return;
	const [pages, posts, menus] = await Promise.all([
		db.prepare("SELECT id FROM pages WHERE site_id = ?1 AND status = 'published'").bind(siteId).all<{ id: string }>(),
		db.prepare("SELECT id FROM posts WHERE site_id = ?1 AND status = 'published'").bind(siteId).all<{ id: string }>(),
		db.prepare('SELECT id FROM menus WHERE site_id = ?1').bind(siteId).all<{ id: string }>()
	]);
	const owners: Owner[] = [
		{ siteId, type: 'site', id: siteId },
		...(menus.results ?? []).map((row) => ({ siteId, type: 'menu' as const, id: row.id })),
		...(pages.results ?? []).map((row) => ({ siteId, type: 'page' as const, id: row.id })),
		...(posts.results ?? []).map((row) => ({ siteId, type: 'post' as const, id: row.id }))
	];
	await requestTranslation(owners, { now: true });
}
