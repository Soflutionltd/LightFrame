/**
 * LIGHTFRAME - Connecter une IA : adresse du serveur MCP de l'instance, assistants déjà autorisés par
 * ce compte, accès de chacun à ce site, et déconnexion. Chaque membre connecte ses propres
 * assistants : ils agissent avec son rôle, sur les seuls sites qu'il leur a ouverts.
 */
import { env } from 'cloudflare:workers';
import { fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { isAiChatProvider, isValidModelId } from '#lib/ai/models.js';
import { mcpResourceUrl } from '#lib/auth.js';
import { getServerD1 } from '#lib/db/server.js';
import { getSiteAiSettings, saveSiteAiSettings, type SiteAiSettings } from '#lib/server/ai-chat/settings.js';
import { getMonthlyAiUsage, type MonthlyAiUsage } from '#lib/server/ai-chat/store.js';
import { getAutonomy, isAutonomyChoice, listPendingApprovals, setAutonomy, type Autonomy } from '#lib/server/mcp/approvals.js';
import { MAX_BRIEF_LENGTH, deleteNotes, getBrief, listNotes, normalizeBrief, setBrief, type AssistantNote } from '#lib/server/mcp/notebook.js';
import { grantSite, listSiteGrants, revokeAllSites, revokeSite, type SiteGrant } from '#lib/server/mcp/site-grants.js';
import { previewRevocations, revokeAssistantPreviewLinks, revokePreviewLinks } from '#lib/server/preview.js';
import { recordSecurityEvent, requestContext, securityDb } from '#lib/server/security/events.js';
import { requireSiteAccess } from '#lib/server/site-access.js';
import { roleAtLeast } from '#lib/utils/site-roles.js';
import { m } from '#lib/paraglide/messages.js';

export interface AiConnection {
	clientId: string;
	name: string | null;
	/** Nom de domaine de l'assistant quand il s'identifie par une adresse (CIMD), sinon null. */
	host: string | null;
	connectedAt: string;
	/** Cet assistant a-t-il accès à ce site-ci ? */
	hasSite: boolean;
}

/** Accès d'un assistant à ce site, quel que soit le compte : ce que voit un administrateur du site. */
export interface SiteAssistantAccess {
	userId: string;
	clientId: string;
	assistantName: string | null;
	email: string | null;
	grantedAt: string;
	/** Dernière action de l'assistant sur ce site, ou null. */
	lastUsedAt: string | null;
	mine: boolean;
}

export const load: PageServerLoad = async (event) => {
	const { userId, role } = await requireSiteAccess(event, event.params.siteId, 'author');
	const db = env.AUTH_DB;
	const cms = getServerD1();
	const defaultAiSettings: SiteAiSettings = {
		provider: 'workers-ai',
		model: '',
		hasApiKey: false,
		keyHint: '',
		updatedAt: null,
		keys: {
			openrouter: { hasKey: false, keyHint: '', updatedAt: null },
			anthropic: { hasKey: false, keyHint: '', updatedAt: null },
			openai: { hasKey: false, keyHint: '', updatedAt: null },
			gemini: { hasKey: false, keyHint: '', updatedAt: null }
		}
	};
	const defaultAiUsage: MonthlyAiUsage = { calls: 0, inputTokens: 0, outputTokens: 0, estimatedCostUsd: 0 };
	const [aiSettings, aiUsage] = cms
		? await Promise.all([getSiteAiSettings(cms, event.params.siteId), getMonthlyAiUsage(cms, event.params.siteId)])
		: [defaultAiSettings, defaultAiUsage];
	const aiChatBlock = {
		aiSettings,
		aiUsage,
		canEditAiSettings: Boolean(cms) && roleAtLeast(role, 'admin'),
		hasWorkersAi: Boolean((env as unknown as Record<string, unknown>).AI)
	};
	const memory = { brief: '', briefMax: MAX_BRIEF_LENGTH, canEditBrief: false, canEraseNotes: false, notes: [] as AssistantNote[] };
	if (!db) {
		return { available: false as const, serverUrl: '', connections: [] as AiConnection[], siteAccess: [] as SiteAssistantAccess[], approvals: [], autonomy: { mode: 'ask' } as Autonomy, previewsRevokedAt: null as number | null, canRevokePreviews: false, ...memory, ...aiChatBlock };
	}

	const { results } = await db
		.prepare(
			`SELECT c.clientId AS clientId, o.name AS name, c.createdAt AS connectedAt
			 FROM oauthConsent c JOIN oauthClient o ON o.clientId = c.clientId
			 WHERE c.userId = ?1 ORDER BY c.createdAt DESC`
		)
		.bind(userId)
		.all<{ clientId: string; name: string | null; connectedAt: string | number }>();

	const siteGrants = cms ? await listSiteGrants(cms, event.params.siteId) : [];
	const myOpenClients = new Set(siteGrants.filter((grant) => grant.userId === userId).map((grant) => grant.clientId));
	// Un administrateur du site voit et coupe les assistants de tous les comptes ; les autres, les leurs.
	const shownGrants = roleAtLeast(role, 'admin') ? siteGrants : siteGrants.filter((grant) => grant.userId === userId);
	const siteAccess = await describeGrants(db, shownGrants, userId);
	const approvals = cms ? await listPendingApprovals(cms, userId, event.params.siteId) : [];
	const autonomy: Autonomy = cms ? await getAutonomy(cms, userId, event.params.siteId) : { mode: 'ask' };

	return {
		available: true as const,
		...aiChatBlock,
		// Consignes du site et carnet de travail : ce qu'une nouvelle conversation d'assistant reçoit d'entrée.
		brief: cms ? await getBrief(cms, event.params.siteId) : '',
		briefMax: MAX_BRIEF_LENGTH,
		canEditBrief: Boolean(cms) && roleAtLeast(role, 'admin'),
		canEraseNotes: Boolean(cms) && roleAtLeast(role, 'editor'),
		notes: cms ? await listNotes(cms, event.params.siteId) : [],
		serverUrl: mcpResourceUrl(event.url.origin),
		// Mises en ligne qu'un assistant attend de voir acceptées par ce compte.
		approvals: approvals.map((approval) => ({ id: approval.id, details: approval.details })),
		// Choix de ce compte : accord demandé avant une mise en ligne, ou assistant laissé libre.
		autonomy,
		// Liens d'aperçu : dernier retrait, et droit de les retirer.
		previewsRevokedAt: cms ? (await previewRevocations(cms, event.params.siteId)).all : null,
		canRevokePreviews: Boolean(cms),
		connections: (results ?? []).map(
			(row): AiConnection => ({
				clientId: row.clientId,
				name: row.name,
				host: URL.canParse(row.clientId) ? new URL(row.clientId).hostname : null,
				connectedAt: new Date(row.connectedAt).toISOString(),
				hasSite: myOpenClients.has(row.clientId)
			})
		),
		siteAccess
	};
};

/** Nom de l'assistant et adresse du compte pour chaque accès (comptes et assistants vivent dans la base d'authentification). */
async function describeGrants(db: NonNullable<typeof env.AUTH_DB>, grants: SiteGrant[], me: string): Promise<SiteAssistantAccess[]> {
	if (grants.length === 0) return [];
	const marks = (count: number) => Array.from({ length: count }, (_, index) => `?${index + 1}`).join(', ');
	const userIds = [...new Set(grants.map((grant) => grant.userId))];
	const clientIds = [...new Set(grants.map((grant) => grant.clientId))];
	const [users, clients] = await Promise.all([
		db.prepare(`SELECT id, email FROM user WHERE id IN (${marks(userIds.length)})`).bind(...userIds).all<{ id: string; email: string | null }>(),
		db.prepare(`SELECT clientId, name FROM oauthClient WHERE clientId IN (${marks(clientIds.length)})`).bind(...clientIds).all<{ clientId: string; name: string | null }>()
	]);
	const emails = new Map((users.results ?? []).map((row) => [row.id, row.email]));
	const names = new Map((clients.results ?? []).map((row) => [row.clientId, row.name]));
	return grants.map((grant) => ({
		userId: grant.userId,
		clientId: grant.clientId,
		assistantName: names.get(grant.clientId) ?? null,
		email: emails.get(grant.userId) ?? null,
		grantedAt: grant.grantedAt,
		lastUsedAt: grant.lastUsedAt,
		mine: grant.userId === me
	}));
}

export const actions: Actions = {
	/** Seule la personne, avec sa session, décide de laisser faire son assistant : aucun outil ne le peut. */
	autonomy: async (event) => {
		const { userId } = await requireSiteAccess(event, event.params.siteId, 'author');
		const db = getServerD1();
		const choice = (await event.request.formData()).get('choice');
		if (!db || !isAutonomyChoice(choice)) return fail(400, { message: m.common_invalid_request() });
		await setAutonomy(db, userId, event.params.siteId, choice);
		const journal = securityDb();
		if (journal) {
			await recordSecurityEvent(journal, {
				kind: 'assistant_autonomy_changed',
				context: requestContext(event),
				siteId: event.params.siteId,
				userId,
				email: (event.locals.user as { email?: string } | undefined)?.email ?? null,
				detail: { choice }
			});
		}
		return { autonomySaved: true };
	},
	/**
	 * Retire d'un coup tous les liens d'aperçu donnés pour ce site, à des personnes comme à un
	 * assistant. Même rôle que pour en partager un : qui peut donner un lien peut les reprendre.
	 */
	revokePreviews: async (event) => {
		const { userId, site } = await requireSiteAccess(event, event.params.siteId, 'author');
		const db = getServerD1();
		if (!db) return fail(400, { previewsError: m.common_invalid_request() });
		await revokePreviewLinks(db, site.id, userId);
		const journal = securityDb();
		if (journal) {
			await recordSecurityEvent(journal, {
				kind: 'preview_links_revoked',
				context: requestContext(event),
				siteId: site.id,
				userId,
				email: (event.locals.user as { email?: string } | undefined)?.email ?? null
			});
		}
		return { previewsRevoked: true };
	},
	/** Consignes permanentes du site : elles guident tout assistant, donc seul un administrateur les écrit. */
	brief: async (event) => {
		const { userId } = await requireSiteAccess(event, event.params.siteId, 'admin');
		const db = getServerD1();
		const brief = (await event.request.formData()).get('brief');
		if (!db || typeof brief !== 'string' || normalizeBrief(brief).length > MAX_BRIEF_LENGTH) return fail(400, { briefError: m.common_invalid_request() });
		await setBrief(db, event.params.siteId, brief, userId);
		return { briefSaved: true };
	},
	/** Efface une note du carnet, ou tout le carnet sans `noteId`. */
	eraseNotes: async (event) => {
		await requireSiteAccess(event, event.params.siteId, 'editor');
		const db = getServerD1();
		const noteId = (await event.request.formData()).get('noteId');
		if (!db || (noteId !== null && (typeof noteId !== 'string' || !noteId))) return fail(400, { notesError: m.common_invalid_request() });
		await deleteNotes(db, event.params.siteId, noteId ?? undefined);
		return { notesErased: true };
	},
	/** Ouvre ce site à un assistant déjà connecté à ce compte : un clic, avec la session de la personne. */
	grantSite: async (event) => {
		const { userId, site } = await requireSiteAccess(event, event.params.siteId, 'author');
		const db = env.AUTH_DB;
		const cms = getServerD1();
		const clientId = (await event.request.formData()).get('clientId');
		if (!db || !cms || typeof clientId !== 'string' || !clientId) return fail(400, { message: m.common_invalid_request() });
		// Seul un assistant que ce compte a autorisé peut recevoir un site.
		const consent = await db.prepare('SELECT id FROM oauthConsent WHERE userId = ?1 AND clientId = ?2 LIMIT 1').bind(userId, clientId).first<{ id: string }>();
		if (!consent) return fail(400, { message: m.common_invalid_request() });
		await grantSite(cms, { userId, clientId }, site.id, userId);
		await journalAccess(event, 'assistant_site_granted', site.id, userId, { clientId, by: 'admin' });
		return { siteGranted: true };
	},
	/** Ferme ce site à un assistant : le sien, ou celui d'un autre compte pour un administrateur du site. */
	revokeSite: async (event) => {
		const { userId, site, role } = await requireSiteAccess(event, event.params.siteId, 'author');
		const cms = getServerD1();
		const form = await event.request.formData();
		const clientId = form.get('clientId');
		const owner = form.get('userId') ?? userId;
		if (!cms || typeof clientId !== 'string' || !clientId || typeof owner !== 'string' || !owner) return fail(400, { message: m.common_invalid_request() });
		if (owner !== userId && !roleAtLeast(role, 'admin')) return fail(403, { message: m.common_invalid_request() });
		await revokeSite(cms, { userId: owner, clientId }, site.id);
		// L'assistant écarté garde les liens d'aperçu reçus pendant son travail : ils partent avec lui.
		await revokeAssistantPreviewLinks(cms, [site.id]);
		await journalAccess(event, 'assistant_site_revoked', site.id, userId, { clientId, owner, by: 'admin' });
		return { siteRevoked: true };
	},
	/** Réglages du chat IA intégré au constructeur (fournisseur, modèle libre ou preset, clé API chiffrée). */
	saveAiSettings: async (event) => {
		await requireSiteAccess(event, event.params.siteId, 'admin');
		const cms = getServerD1();
		if (!cms) return fail(400, { aiSettingsError: m.common_invalid_request() });
		const formData = await event.request.formData();
		const providerRaw = formData.get('provider');
		if (!isAiChatProvider(providerRaw)) {
			return fail(400, { aiSettingsError: m.common_invalid_request() });
		}
		const customModel = String(formData.get('customModel') ?? '').trim();
		const presetModel = String(formData.get('model') ?? '').trim();
		const chosenModel = customModel || presetModel;
		if (chosenModel && !isValidModelId(chosenModel)) {
			return fail(400, { aiSettingsError: m.common_invalid_request() });
		}
		const apiKeyRaw = String(formData.get('apiKey') ?? '').trim();
		const removeApiKey = formData.get('clearApiKey') === 'on';
		const instanceSecret = (env as unknown as Record<string, unknown>).BETTER_AUTH_SECRET;
		try {
			await saveSiteAiSettings(
				cms,
				event.params.siteId,
				{
					provider: providerRaw,
					model: chosenModel,
					apiKey: apiKeyRaw,
					removeApiKey
				},
				typeof instanceSecret === 'string' ? instanceSecret : ''
			);
		} catch (err) {
			return fail(400, { aiSettingsError: err instanceof Error ? err.message : m.common_invalid_request() });
		}
		return { aiSettingsSaved: true };
	},
	disconnect: async (event) => {
		const { userId } = await requireSiteAccess(event, event.params.siteId, 'author');
		const db = env.AUTH_DB;
		const cms = getServerD1();
		const clientId = (await event.request.formData()).get('clientId');
		if (!db || typeof clientId !== 'string' || !clientId) return fail(400, { message: m.common_invalid_request() });
		// Déconnecté du compte, l'assistant perd aussi tous les sites qu'on lui avait ouverts.
		if (cms) {
			await revokeAssistantPreviewLinks(cms, await revokeAllSites(cms, { userId, clientId }));
		}

		// Sans son autorisation, l'assistant est refusé tout de suite, même avec un jeton encore valable.
		await db.batch([
			db.prepare('DELETE FROM oauthAccessToken WHERE userId = ?1 AND clientId = ?2').bind(userId, clientId),
			db.prepare('DELETE FROM oauthRefreshToken WHERE userId = ?1 AND clientId = ?2').bind(userId, clientId),
			db.prepare('DELETE FROM oauthConsent WHERE userId = ?1 AND clientId = ?2').bind(userId, clientId)
		]);
		return { disconnected: true };
	}
};

async function journalAccess(
	event: Parameters<typeof requestContext>[0] & { locals: { user?: unknown } },
	kind: 'assistant_site_granted' | 'assistant_site_revoked',
	siteId: string,
	userId: string,
	detail: Record<string, string>
): Promise<void> {
	const journal = securityDb();
	if (!journal) return;
	await recordSecurityEvent(journal, {
		kind,
		context: requestContext(event),
		siteId,
		userId,
		email: (event.locals.user as { email?: string } | undefined)?.email ?? null,
		detail
	});
}
