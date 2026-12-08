/**
 * LIGHTFRAME — Réglages IA du constructeur par site (BYOK chiffré par fournisseur en base D1).
 *
 * Chaque fournisseur à clé (OpenRouter, Anthropic, OpenAI, Gemini) garde sa propre clé chiffrée
 * AES-GCM dans `site_ai_provider_keys` (avec un indice masqué `key_hint`), tandis que `site_ai_active`
 * stocke le fournisseur et le modèle actifs. Repli automatique sur `site_ai_settings` si la migration
 * 0060 n'est pas encore appliquée.
 */

import type { D1Like } from '#lib/db/d1-adapter.js';
import {
	AI_KEY_PROVIDERS,
	DEFAULT_MODEL_BY_PROVIDER,
	isAiChatProvider,
	isAiKeyProvider,
	isValidModelId,
	maskApiKeyHint,
	resolveModelId,
	type AiChatProvider,
	type AiKeyProvider
} from '#lib/ai/models.js';
import { decryptSecret, encryptSecret } from '#lib/server/backup/secret.js';

const SECRET_PURPOSE = 'site-ai-api-key';

export interface ProviderKeySummary {
	hasKey: boolean;
	keyHint: string;
	updatedAt: string | null;
}

export interface SiteAiSettings {
	provider: AiChatProvider;
	model: string;
	hasApiKey: boolean;
	keyHint: string;
	updatedAt: string | null;
	/** État de chaque fournisseur à clé : changer de fournisseur ne perd jamais la clé d'un autre. */
	keys: Record<AiKeyProvider, ProviderKeySummary>;
}

export interface SaveSiteAiSettingsInput {
	provider: AiChatProvider;
	model: string;
	apiKey: string;
	removeApiKey: boolean;
}

export interface ResolvedAiRuntime {
	provider: AiChatProvider;
	model: string;
	apiKey: string | null;
	usingSiteKey: boolean;
}

interface LegacySettingsRow {
	provider: string;
	model: string;
	api_key_enc: string;
	updated_at: string;
}

interface ActiveRow {
	provider: string;
	model: string;
	updated_at: string;
}

interface KeyRow {
	provider: string;
	api_key_enc: string;
	key_hint: string;
	updated_at: string;
}

function emptyKeysMap(): Record<AiKeyProvider, ProviderKeySummary> {
	return {
		openrouter: { hasKey: false, keyHint: '', updatedAt: null },
		anthropic: { hasKey: false, keyHint: '', updatedAt: null },
		openai: { hasKey: false, keyHint: '', updatedAt: null },
		gemini: { hasKey: false, keyHint: '', updatedAt: null }
	};
}

function isMissingTableError(error: unknown): boolean {
	const msg = error instanceof Error ? error.message : String(error);
	return /no such table/i.test(msg);
}

async function readMultiProviderTables(
	db: D1Like,
	siteId: string
): Promise<{ supported: true; active: ActiveRow | null; keys: KeyRow[] } | { supported: false }> {
	try {
		const [active, keysRes] = await Promise.all([
			db.prepare('SELECT provider, model, updated_at FROM site_ai_active WHERE site_id = ?1').bind(siteId).first<ActiveRow>(),
			db
				.prepare('SELECT provider, api_key_enc, key_hint, updated_at FROM site_ai_provider_keys WHERE site_id = ?1')
				.bind(siteId)
				.all<KeyRow>()
		]);
		return { supported: true, active, keys: keysRes.results ?? [] };
	} catch (err) {
		if (isMissingTableError(err)) return { supported: false };
		throw err;
	}
}

export async function getSiteAiSettings(db: D1Like, siteId: string): Promise<SiteAiSettings> {
	const keysMap = emptyKeysMap();
	const multi = await readMultiProviderTables(db, siteId);

	if (multi.supported) {
		for (const row of multi.keys) {
			if (isAiKeyProvider(row.provider) && row.api_key_enc) {
				keysMap[row.provider] = {
					hasKey: true,
					keyHint: row.key_hint || '',
					updatedAt: row.updated_at || null
				};
			}
		}

		if (multi.active) {
			const provider: AiChatProvider = isAiChatProvider(multi.active.provider) ? multi.active.provider : 'workers-ai';
			const activeKey = isAiKeyProvider(provider) ? keysMap[provider] : { hasKey: false, keyHint: '' };
			return {
				provider,
				model: resolveModelId(provider, multi.active.model),
				hasApiKey: activeKey.hasKey,
				keyHint: activeKey.keyHint,
				updatedAt: multi.active.updated_at || null,
				keys: keysMap
			};
		}
	}

	const legacy = await db
		.prepare('SELECT provider, model, api_key_enc, updated_at FROM site_ai_settings WHERE site_id = ?1')
		.bind(siteId)
		.first<LegacySettingsRow>();

	if (!legacy) {
		return {
			provider: 'workers-ai',
			model: DEFAULT_MODEL_BY_PROVIDER['workers-ai'],
			hasApiKey: false,
			keyHint: '',
			updatedAt: null,
			keys: keysMap
		};
	}

	const provider: AiChatProvider = isAiChatProvider(legacy.provider) ? legacy.provider : 'workers-ai';
	if (isAiKeyProvider(provider) && legacy.api_key_enc && !keysMap[provider].hasKey) {
		keysMap[provider] = { hasKey: true, keyHint: '', updatedAt: legacy.updated_at || null };
	}
	const activeKey = isAiKeyProvider(provider) ? keysMap[provider] : { hasKey: false, keyHint: '' };

	return {
		provider,
		model: resolveModelId(provider, legacy.model),
		hasApiKey: activeKey.hasKey,
		keyHint: activeKey.keyHint,
		updatedAt: legacy.updated_at || null,
		keys: keysMap
	};
}

export async function getDecryptedProviderKey(
	db: D1Like,
	siteId: string,
	provider: AiKeyProvider,
	instanceSecret: string
): Promise<string | null> {
	if (!instanceSecret) return null;
	try {
		const row = await db
			.prepare('SELECT api_key_enc FROM site_ai_provider_keys WHERE site_id = ?1 AND provider = ?2')
			.bind(siteId, provider)
			.first<{ api_key_enc: string }>();
		if (row?.api_key_enc) {
			return await decryptSecret(row.api_key_enc, instanceSecret, SECRET_PURPOSE);
		}
	} catch (err) {
		if (!isMissingTableError(err)) throw err;
	}

	if (provider === 'anthropic' || provider === 'openai') {
		const legacy = await db
			.prepare('SELECT provider, api_key_enc FROM site_ai_settings WHERE site_id = ?1')
			.bind(siteId)
			.first<{ provider: string; api_key_enc: string }>();
		if (legacy?.provider === provider && legacy.api_key_enc) {
			return await decryptSecret(legacy.api_key_enc, instanceSecret, SECRET_PURPOSE);
		}
	}
	return null;
}

export async function saveSiteAiSettings(
	db: D1Like,
	siteId: string,
	input: SaveSiteAiSettingsInput,
	instanceSecret: string
): Promise<SiteAiSettings> {
	if (!isAiChatProvider(input.provider)) {
		throw new Error('Fournisseur IA inconnu.');
	}
	const trimmedModel = input.model.trim();
	if (trimmedModel !== '' && !isValidModelId(trimmedModel)) {
		throw new Error('Identifiant de modèle invalide.');
	}

	const storedModel = trimmedModel || DEFAULT_MODEL_BY_PROVIDER[input.provider];
	const typedKey = input.apiKey.trim();
	const now = new Date().toISOString();

	const multi = await readMultiProviderTables(db, siteId);

	if (multi.supported) {
		let encryptedForActive = '';
		if (isAiKeyProvider(input.provider)) {
			const existingRow = multi.keys.find((row) => row.provider === input.provider);
			if (input.removeApiKey) {
				await db
					.prepare('DELETE FROM site_ai_provider_keys WHERE site_id = ?1 AND provider = ?2')
					.bind(siteId, input.provider)
					.run();
			} else if (typedKey !== '') {
				if (!instanceSecret) {
					throw new Error('Secret de chiffrement de l’instance manquant pour chiffrer la clé IA.');
				}
				encryptedForActive = await encryptSecret(typedKey, instanceSecret, SECRET_PURPOSE);
				const hint = maskApiKeyHint(typedKey);
				await db
					.prepare(
						`INSERT INTO site_ai_provider_keys (site_id, provider, api_key_enc, key_hint, updated_at)
						 VALUES (?1, ?2, ?3, ?4, ?5)
						 ON CONFLICT(site_id, provider) DO UPDATE SET
						   api_key_enc = excluded.api_key_enc,
						   key_hint = excluded.key_hint,
						   updated_at = excluded.updated_at`
					)
					.bind(siteId, input.provider, encryptedForActive, hint, now)
					.run();
			} else {
				encryptedForActive = existingRow?.api_key_enc ?? '';
			}
		}

		await db
			.prepare(
				`INSERT INTO site_ai_active (site_id, provider, model, updated_at)
				 VALUES (?1, ?2, ?3, ?4)
				 ON CONFLICT(site_id) DO UPDATE SET
				   provider = excluded.provider,
				   model = excluded.model,
				   updated_at = excluded.updated_at`
			)
			.bind(siteId, input.provider, storedModel, now)
			.run();

		// Synchronise aussi la table historique pour les fournisseurs compatibles (sécurité rollback).
		if (input.provider === 'workers-ai' || input.provider === 'anthropic' || input.provider === 'openai') {
			await db
				.prepare(
					`INSERT INTO site_ai_settings (site_id, provider, model, api_key_enc, updated_at)
					 VALUES (?1, ?2, ?3, ?4, ?5)
					 ON CONFLICT(site_id) DO UPDATE SET
					   provider = excluded.provider,
					   model = excluded.model,
					   api_key_enc = excluded.api_key_enc,
					   updated_at = excluded.updated_at`
				)
				.bind(siteId, input.provider, storedModel, input.provider === 'workers-ai' ? '' : encryptedForActive, now)
				.run();
		}

		return await getSiteAiSettings(db, siteId);
	}

	// Repli si la migration 0060 n'est pas encore appliquée : seuls workers-ai, anthropic et openai sont stockables.
	if (input.provider !== 'workers-ai' && input.provider !== 'anthropic' && input.provider !== 'openai') {
		throw new Error('Migration 0060 requise pour utiliser ce fournisseur IA.');
	}

	const existing = await db
		.prepare('SELECT api_key_enc FROM site_ai_settings WHERE site_id = ?1')
		.bind(siteId)
		.first<{ api_key_enc: string }>();

	let encryptedKey = existing?.api_key_enc ?? '';
	if (input.removeApiKey || input.provider === 'workers-ai') {
		encryptedKey = '';
	} else if (typedKey !== '') {
		encryptedKey = await encryptSecret(typedKey, instanceSecret, SECRET_PURPOSE);
	}

	await db
		.prepare(
			`INSERT INTO site_ai_settings (site_id, provider, model, api_key_enc, updated_at)
			 VALUES (?1, ?2, ?3, ?4, ?5)
			 ON CONFLICT(site_id) DO UPDATE SET
			   provider = excluded.provider,
			   model = excluded.model,
			   api_key_enc = excluded.api_key_enc,
			   updated_at = excluded.updated_at`
		)
		.bind(siteId, input.provider, storedModel, encryptedKey, now)
		.run();

	return await getSiteAiSettings(db, siteId);
}

/**
 * Résout le fournisseur actif pour une requête du chat constructeur.
 * Priorité : clé BYOK du site pour le fournisseur actif -> OPENAI_API_KEY de l'instance -> binding Workers AI.
 */
export async function resolveSiteAiRuntime(
	db: D1Like,
	siteId: string,
	options: {
		instanceSecret?: string;
		envOpenAiKey?: string;
		hasWorkersAi: boolean;
		workersAiModel?: string;
		modelOverride?: string | null;
	}
): Promise<ResolvedAiRuntime | null> {
	const settings = await getSiteAiSettings(db, siteId);
	const configuredProvider = settings.provider;

	if (isAiKeyProvider(configuredProvider) && settings.keys[configuredProvider].hasKey) {
		if (!options.instanceSecret) {
			throw new Error('Secret de chiffrement de l’instance manquant pour déchiffrer la clé IA.');
		}
		const apiKey = await getDecryptedProviderKey(db, siteId, configuredProvider, options.instanceSecret);
		if (apiKey) {
			const model = resolveModelId(
				configuredProvider,
				options.modelOverride && isValidModelId(options.modelOverride) ? options.modelOverride : settings.model
			);
			return { provider: configuredProvider, model, apiKey, usingSiteKey: true };
		}
	}

	if (configuredProvider === 'openai' && options.envOpenAiKey) {
		const model = resolveModelId(
			'openai',
			options.modelOverride && isValidModelId(options.modelOverride) ? options.modelOverride : settings.model
		);
		return { provider: 'openai', model, apiKey: options.envOpenAiKey, usingSiteKey: false };
	}

	if (options.hasWorkersAi) {
		const model =
			configuredProvider === 'workers-ai' && settings.model
				? resolveModelId('workers-ai', settings.model)
				: options.workersAiModel || DEFAULT_MODEL_BY_PROVIDER['workers-ai'];
		return { provider: 'workers-ai', model, apiKey: null, usingSiteKey: false };
	}

	if (options.envOpenAiKey) {
		return {
			provider: 'openai',
			model: DEFAULT_MODEL_BY_PROVIDER.openai,
			apiKey: options.envOpenAiKey,
			usingSiteKey: false
		};
	}

	return null;
}

export function listKeyProviders(): readonly AiKeyProvider[] {
	return AI_KEY_PROVIDERS;
}
