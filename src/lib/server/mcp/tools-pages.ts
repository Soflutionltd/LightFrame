/**
 * LIGHTFRAME — Outils MCP : vue d'ensemble du site et pages.
 */
import { env } from 'cloudflare:workers';
import type { CallToolResult } from '@modelcontextprotocol/server';
import * as z from 'zod';
import { BlockTreeError, normalizeBlocks } from '#lib/collab/block-tree.js';
import { pageUrlPath } from '#lib/db/redirects.js';
import { RevisionConflictError } from '#lib/db/types.js';
import { getServerD1, getServerDb } from '#lib/db/server.js';
import { getExtensionManifest } from '#lib/extensions/index.js';
import { activeLinkedScreens, linkedScreenSlug } from '#lib/extensions/linked-screens.js';
import { listExtensionCodeRepos } from '#lib/server/extensions/code-repos.js';
import { assistantEditorId } from '#lib/server/cms/editors.js';
import { editPageDraft, listPageJournal, listPageVersions, publishPage, revertPage, updatePageDraft } from '#lib/server/cms/pages.js';
import { RoomBlockBusy, flushRoom } from '#lib/server/collab/rooms.js';
import { listSitePeople } from '#lib/server/collab/site-rooms.js';
import { notifyIndexNow } from '#lib/server/indexnow.js';
import { countOpenThreads } from '#lib/server/page-comments.js';
import { scheduleSpeedAudit } from '#lib/server/pagespeed.js';
import { activeAssistants } from '#lib/server/presence/store.js';
import { scheduleSpeedScan } from '#lib/server/speed-scan.js';
import { ASSISTANT_PREVIEW_TTL_MS, PREVIEW_TOKEN_PARAM, createPreviewToken } from '#lib/server/preview.js';
import { auditRenderedHtml } from '#lib/server/preview-visual-audit.js';
import { publicPagePath } from '#lib/server/seo.js';
import { requirePageAccess, requireSiteAccess } from '#lib/server/site-access.js';
import { isSiteInstance } from '#lib/server/site-loader.js';
import { replaceBlocks } from '#lib/server/v1/blocks.js';
import type { Page, PageSEO, UpdatePagePayload } from '#lib/types/page.js';
import type { Block } from '#lib/types/widget.js';
import { PageTreeError, slugUnder, MAX_PAGE_DEPTH, type PageTreeRefusalReason } from '#lib/utils/page-tree.js';
import { SHELL_PARAM } from '#lib/utils/preview-protocol.js';
import { widgetDefinitions } from '#lib/utils/widgets.js';
import { UNSAFE_BLOCKS, externalHosts, unsafeBlockValue } from './block-safety.js';
import { CAPTURES_PER_HOUR, capturePage, reserveCaptures, type CaptureScreen } from './captures.js';
import { assistantName } from './assistant-name.js';
import { MAX_PAGE_EDITS, pageEditSchema, planPageEdits } from './page-edits.js';
import { listSitesWithRole } from './assistant-sites.js';
import { listGrantedSiteIds } from './site-grants.js';
import { NOTES_IN_OVERVIEW, countOpenNotes, getBrief, listNotes } from './notebook.js';
import { shownNote } from './tools-notes.js';
import { PAGE_PREVIEW_TOOL_META } from './ui-preview.js';
import {
	ADDITIVE_WRITE,
	DRAFT_WRITE,
	LIVE_WRITE,
	READ_ONLY,
	awaitingApproval,
	liveWriteDone,
	approvalIdSchema,
	defineTool,
	eventOf,
	failure,
	offsetSchema,
	pageOf,
	slugSchema,
	success,
	successWithImages,
	type McpCaller
} from './shared.js';

const MAX_BLOCKS_BYTES = 400_000;
/** Composants de blocs que le site sait afficher (comparés sans tenir compte de la casse, comme au rendu). */
const KNOWN_COMPONENTS = new Set(widgetDefinitions.map((widget) => widget.name.toLowerCase()));

const blocksSchema = z.array(z.record(z.string(), z.unknown())).max(500);
const seoSchema = z
	.object({
		title: z.string().trim().max(200).optional().describe('Title shown in search results.'),
		description: z.string().trim().max(500).optional().describe('Description shown in search results.'),
		noindex: z.boolean().optional().describe('true hides the page from search engines.')
	})
	.describe('Search engine settings. Only the fields given are changed.');

const editorUrl = (caller: McpCaller, siteId: string, pageId: string) =>
	`${caller.origin}/app/sites/${siteId}/editor?page=${encodeURIComponent(pageId)}`;

/** Page « Connecter une IA » : sur une instance multi-sites, la liste des sites, d'où l'on ouvre chacun. */
const connectPageUrl = (caller: McpCaller) => `${caller.origin}${isSiteInstance() ? '/admin/connect' : '/app'}`;

function blocksTooLarge(blocks: unknown): boolean {
	return new TextEncoder().encode(JSON.stringify(blocks)).byteLength > MAX_BLOCKS_BYTES;
}

/** Personnes et autres assistants actifs sur le site, pour éviter de se marcher sur les pieds. */
async function siteLiveActivity(siteId: string, caller: Pick<McpCaller, 'userId' | 'clientId'>) {
	const content = getServerD1();
	const auth = env.AUTH_DB;
	const [rawPeople, rawAssistants] = await Promise.all([
		listSitePeople(siteId),
		content && auth ? activeAssistants({ content, auth }, siteId).catch(() => []) : Promise.resolve([])
	]);
	const byUser = new Map<string, { user_id: string; name: string; path: string; label: string; idle: boolean }>();
	for (const person of rawPeople) {
		const prev = byUser.get(person.userId);
		if (!prev || (prev.idle && !person.idle)) {
			byUser.set(person.userId, { user_id: person.userId, name: person.name, path: person.path, label: person.label, idle: person.idle });
		}
	}
	const active_people = [...byUser.values()];
	const active_assistants = rawAssistants
		.filter((assistant) => !(assistant.ownerId === caller.userId && assistant.clientId === caller.clientId))
		.map((assistant) => ({
			name: assistant.name,
			owner: assistant.ownerName,
			action: assistant.action,
			page_id: assistant.pageId,
			page_title: assistant.pageTitle,
			at: assistant.at
		}));
	return { active_people, active_assistants };
}

/** Indique si le chemin d'une personne connectée correspond à cette page (éditeur ou page publique). */
function personIsOnPage(path: string, page: Pick<Page, 'id' | 'slug' | 'is_homepage'>): boolean {
	try {
		const parsed = new URL(path, 'https://lightframe.invalid');
		if (parsed.searchParams.get('page') === page.id) return true;
		const publicPath = pageUrlPath({ slug: page.slug, is_homepage: Boolean(page.is_homepage) });
		return Boolean(publicPath && parsed.pathname === publicPath);
	} catch {
		return false;
	}
}

/** Dernières modifications enregistrées sur le brouillon d'une page, les plus récentes d'abord. */
async function recentPageChanges(pageId: string, limit = 5) {
	try {
		const journal = await listPageJournal(pageId);
		return journal.slice(0, limit).map((change) => ({
			at: change.created_at,
			revision: change.revision,
			by: (change.editors ?? []).map((editor) => (editor.assistant ? `${editor.name} (assistant)` : editor.name)),
			blocks_changed: change.items.length
		}));
	} catch {
		return [];
	}
}

/** Refus explicite quand le brouillon a changé depuis la lecture, avec les derniers auteurs connus. */
async function revisionConflictFailure(pageId: string, expectedRevision: number, currentRevision?: number): Promise<CallToolResult> {
	const [current, recent] = await Promise.all([
		currentRevision === undefined ? getServerDb().getPage(pageId) : Promise.resolve(null),
		recentPageChanges(pageId, 3)
	]);
	const latestRev = currentRevision ?? current?.revision ?? 0;
	const latest = recent[0];
	const who = latest?.by.length ? ` by ${latest.by.join(', ')} at ${latest.at}` : '';
	return failure(
		`The draft changed since you read it (your revision ${expectedRevision}, current revision ${latestRev}${who}). Call page_get again, review the latest blocks and recent_changes to preserve their work, merge your edit, then retry with revision ${latestRev}.`
	);
}

const siteOverview = defineTool(
	{
		name: 'site_overview',
		title: 'Site overview',
		description: 'Sites open to you on this account (a person opens each one to you in the administration), with the role of the account, page counts, who is currently active on the site (people and other assistants), and whether the site has a shared header and footer. Call it first.',
		inputSchema: z.object({}),
		annotations: READ_ONLY
	},
	async (caller) => {
		const db = getServerDb();
		const d1 = getServerD1();
		const withRole = await listSitesWithRole(caller.userId);
		if (withRole.length === 0) return failure('This account has no role on any site of this LightFrame instance.');
		// Seuls les sites qu'une personne a ouverts à cet assistant sont listés ; les autres restent tus.
		const granted = new Set(d1 ? await listGrantedSiteIds(d1, { userId: caller.userId, clientId: caller.clientId }) : []);
		const sites = [];
		for (const { site, role } of withRole) {
			if (!granted.has(site.id)) continue;
			const [pages, menus, pending, liveActivity] = await Promise.all([
				db.getPages(site.id),
				db.getMenus(site.id),
				db.getSiteSettingsDrafts(site.id),
				siteLiveActivity(site.id, caller)
			]);
			const [brief, workNotes, openNotes, codeRepos] = d1
				? await Promise.all([
						getBrief(d1, site.id),
						listNotes(d1, site.id, NOTES_IN_OVERVIEW),
						countOpenNotes(d1, site.id),
						listExtensionCodeRepos(d1, site.id)
					])
				: ['', [], 0, []];
			const codeRepoByKey = new Map(codeRepos.map((r) => [r.extensionKey.toLowerCase(), r]));
			const activeScreens = activeLinkedScreens(site.linked_screens);
			const extensionsSummary = [
				...site.extensions.map((extId) => ({
					extension_id: extId,
					kind: 'builtin' as const,
					name: getExtensionManifest(extId).name,
					public_routes: [] as string[],
					code_editing_enabled: false
				})),
				...activeScreens.map((screen) => {
					const slug = linkedScreenSlug(screen, activeScreens);
					const extKey = (screen.extensionId ?? slug).toLowerCase();
					const repo = codeRepoByKey.get(extKey) ?? codeRepoByKey.get(slug.toLowerCase()) ?? null;
					const routes = new Set<string>(screen.publicRoutes ?? []);
					if (screen.publicPreviewPath) routes.add(screen.publicPreviewPath);
					return {
						extension_id: screen.extensionId ?? slug,
						kind: 'satellite' as const,
						name: screen.label,
						admin_path: screen.path,
						public_routes: [...routes],
						code_editing_enabled: Boolean(repo)
					};
				})
			];
			const visible = pages.filter((page) => !page.slug.startsWith('_'));
			const slugs = menus.map((menu) => menu.slug);
			sites.push({
				site_id: site.id,
				name: site.name,
				role,
				pages: visible.length,
				pages_online: visible.filter((page) => page.status === 'published').length,
				menus: slugs,
				has_header: slugs.includes('primary'),
				has_footer: slugs.includes('footer'),
				// Styles ou menus modifiés en brouillon, pas encore mis en ligne par site_settings_publish.
				unpublished_settings: pending.styles || pending.menus.length > 0,
				// Extensions actives (intégrées et satellites) + routes publiques couvertes.
				extensions_summary: extensionsSummary,
				// Consignes permanentes écrites par un administrateur du site, dans l'administration.
				site_brief: brief || null,
				// Carnet tenu par les assistants : un compte rendu du travail, pas des consignes.
				open_notes: openNotes,
				work_notes: workNotes.map(shownNote),
				// Activité temps réel : autres membres connectés et autres assistants actifs.
				active_people: liveActivity.active_people,
				active_assistants: liveActivity.active_assistants
			});
		}
		if (sites.length === 0) {
			return failure(
				`No site is open to you yet. Tell the user to open "Connect an AI" in the LightFrame administration (${connectPageUrl(caller)}), on the page of the site they want, and click "Give access". Only they can open a site to you.`
			);
		}
		const [first] = sites;
		const notes = [
			sites.length > 1 ? 'Several sites are open to you: unless the user named one, ask which site before you write anything.' : null,
			first.has_header ? null : 'No "primary" menu: the site has no shared header. Create one with menu_save.',
			first.has_footer ? null : 'No "footer" menu: the site has no shared footer.',
			first.unpublished_settings ? 'Styles or menus have draft changes waiting for site_settings_publish.' : null,
			first.site_brief ? 'An administrator of the site wrote a brief: follow site_brief.' : null,
			first.open_notes > 0 ? `${first.open_notes} open work note(s) from earlier conversations: read work_notes before you start.` : null,
			first.active_people.length > 0
				? `${first.active_people.length} person(s) currently online on this site (${first.active_people.map((p) => p.name).join(', ')}): read pages right before editing and never overwrite their work.`
				: null,
			first.active_assistants.length > 0
				? `${first.active_assistants.length} other assistant(s) active right now (${first.active_assistants.map((a) => `${a.name} for ${a.owner}`).join(', ')}): always check recent_changes and pass the latest revision.`
				: null
		].filter(Boolean);
		return success({
			conclusion: `${sites.length} site(s). "${first.name}": ${first.pages_online} of ${first.pages} pages online, role ${first.role}.${notes.length ? ` ${notes.join(' ')}` : ''}`,
			next_step: 'Call pages_list with the site_id to see the pages.',
			// Un assistant qui n'a pas tous ces outils garde une liste ancienne (voir la consigne 9).
			tools: caller.toolNames,
			sites
		});
	}
);

/** Rangement refusé, expliqué à l'assistant. */
const TREE_REFUSALS: Record<PageTreeRefusalReason, string> = {
	parent_missing: 'parent_page_id is not a page of this site.',
	parent_self: 'A page cannot be placed under itself.',
	parent_cycle: 'parent_page_id is one of the sub-pages of this page: that would make a loop.',
	parent_homepage: 'The homepage cannot have sub-pages. Place the page at the root (parent_page_id null) or under another page.',
	homepage_child: 'The homepage stays at the root: it cannot be placed under another page.',
	depth: `Pages nest ${MAX_PAGE_DEPTH} levels deep at most.`,
	slug_taken: 'Another page already uses the resulting address.'
};

function treeRefusal(err: PageTreeError): string {
	return err.reason === 'slug_taken' && err.slug ? `A page already uses the address "/${err.slug}". Pick another slug.` : TREE_REFUSALS[err.reason];
}

const pagesList = defineTool(
	{
		name: 'pages_list',
		title: 'List pages',
		description: 'Pages of a site, 50 per page, with their status and parent_id (the page they are placed under, null at the root).',
		inputSchema: z.object({ site_id: z.string().describe('From site_overview.'), offset: offsetSchema }),
		annotations: READ_ONLY
	},
	async (caller, input) => {
		await requireSiteAccess(eventOf(caller), input.site_id, 'author');
		const pages = (await getServerDb().getPages(input.site_id)).filter((page) => !page.slug.startsWith('_'));
		const { slice, next_offset } = pageOf(pages, input.offset);
		return success({
			conclusion: `${pages.length} page(s), showing ${slice.length} from ${input.offset}.`,
			next_offset,
			pages: slice.map((page) => ({
				page_id: page.id,
				title: page.title,
				slug: page.slug,
				status: page.status,
				is_homepage: Boolean(page.is_homepage),
				parent_id: page.parent_id ?? null,
				updated_at: page.updated_at
			}))
		});
	}
);

const pageGet = defineTool(
	{
		name: 'page_get',
		title: 'Read a page',
		description: 'Draft blocks of a page (flushing live editor changes first), its current revision, recent changes, who is currently on this page, search engine settings, and whether the draft differs from what visitors see.',
		inputSchema: z.object({ page_id: z.string().describe('From pages_list.') }),
		annotations: READ_ONLY
	},
	async (caller, input) => {
		await requirePageAccess(eventOf(caller), input.page_id, 'author');
		// Vide d'abord la salle de la page pour que l'assistant lise les dernières frappes d'un éditeur ouvert.
		await flushRoom(input.page_id);
		const { page } = await requirePageAccess(eventOf(caller), input.page_id, 'author');
		const draft = page.content?.blocks ?? [];
		const live = page.published_content?.blocks ?? null;
		const pending = live !== null && JSON.stringify(live) !== JSON.stringify(draft);
		const d1 = getServerD1();
		const [openComments, liveActivity, recentChanges] = await Promise.all([
			d1 ? countOpenThreads(d1, page.id) : Promise.resolve(0),
			siteLiveActivity(page.site_id, caller),
			recentPageChanges(page.id, 5)
		]);
		const activePeopleOnPage = liveActivity.active_people.filter((person) => personIsOnPage(person.path, page));
		const activeAssistantsOnPage = liveActivity.active_assistants.filter((assistant) => !assistant.page_id || assistant.page_id === page.id);
		const warnings = [
			openComments > 0 ? `${openComments} open comment thread(s) on this page: read them with comments_list.` : null,
			activePeopleOnPage.length > 0
				? `${activePeopleOnPage.map((p) => p.name).join(', ')} currently has this page open: coordinate and pass revision ${page.revision ?? 0} so you do not overwrite their work.`
				: null,
			activeAssistantsOnPage.length > 0
				? `Another assistant (${activeAssistantsOnPage.map((a) => `${a.name} for ${a.owner}`).join(', ')}) was recently active here: check recent_changes before editing.`
				: null
		].filter(Boolean);
		return success({
			conclusion:
				(warnings.length ? `${warnings.join(' ')} ` : '') +
				(page.status === 'published'
					? pending
						? 'Online, with draft changes that visitors do not see yet.'
						: 'Online, draft and published content are the same.'
					: 'Not published: visitors do not see this page.'),
			page_id: page.id,
			site_id: page.site_id,
			title: page.title,
			slug: page.slug,
			status: page.status,
			is_homepage: Boolean(page.is_homepage),
			parent_id: page.parent_id ?? null,
			seo: page.seo ?? {},
			has_unpublished_changes: pending,
			revision: page.revision ?? 0,
			editor_url: editorUrl(caller, page.site_id, page.id),
			open_comments: openComments,
			active_people_on_page: activePeopleOnPage,
			active_assistants: activeAssistantsOnPage,
			recent_changes: recentChanges,
			blocks: draft
		});
	}
);

/** Ce qu'un assistant doit faire d'un lien d'aperçu en direct, rappelé à chaque écriture. */
const WATCH_LIVE =
	'Keep live_preview_url open in a browser if you have one: it shows this draft and follows every change you make without reloading. Look at it at desktop and phone widths after each change, and fix what looks wrong before you tell the user it is done. If the page stops following (its badge no longer says live), open the newest live_preview_url. No browser: call page_preview for screenshots.';
const NO_LIVE_PREVIEW = 'This page has no live preview (a technical page, or a LightFrame that serves several sites from one address): check your work in the editor link.';

/** Lien d'aperçu en direct et ce qu'il faut en faire, ou la raison de son absence. */
type LivePreview = { live_preview_url?: string; live_preview_expires_at?: string; next_step: string };

/**
 * Lien d'aperçu en direct du brouillon d'une page, ou rien quand la page n'a pas d'adresse à elle
 * ou que cette instance sert plusieurs sites. Rendu par chaque écriture : l'assistant qui regarde
 * son travail ne doit pas avoir à le demander.
 */
async function livePreview(caller: McpCaller, page: Pick<Page, 'site_id' | 'slug' | 'is_homepage'>): Promise<LivePreview> {
	if (!isSiteInstance()) return { next_step: NO_LIVE_PREVIEW };
	const path = pageUrlPath({ slug: page.slug, is_homepage: Boolean(page.is_homepage) });
	if (!path) return { next_step: NO_LIVE_PREVIEW };
	try {
		const { token, expiresAt } = await createPreviewToken(page.site_id, ASSISTANT_PREVIEW_TTL_MS);
		return {
			live_preview_url: `${caller.origin}/lf-preview/${token}?to=${encodeURIComponent(path)}`,
			live_preview_expires_at: expiresAt.toISOString(),
			next_step: WATCH_LIVE
		};
	} catch (cause) {
		// L'écriture est faite : un lien qui ne peut pas être signé ne doit pas la faire passer pour un échec.
		console.error('[mcp] lien d’aperçu en direct non signé', cause);
		return { next_step: NO_LIVE_PREVIEW };
	}
}

const SCREENS: Record<'all' | 'both' | 'desktop' | 'tablet' | 'phone', CaptureScreen[]> = {
	all: ['desktop', 'tablet', 'phone'],
	both: ['desktop', 'phone'],
	desktop: ['desktop'],
	tablet: ['tablet'],
	phone: ['phone']
};

const pagePreview = defineTool(
	{
		name: 'page_preview',
		title: 'See the draft of a page',
		description:
			'Shows the DRAFT of a page as visitors would see it once published, with the draft styles and menus of the site. In MCP Apps clients (Claude, Cursor), opens the interactive visual preview panel directly. Returns screenshots (desktop 1280 px, tablet 768 px, and phone 375 px wide) when the site can take them, and always a link that opens the same draft in a browser without signing in and follows later changes live (the same link the writing tools return as live_preview_url). Call it after you write or whenever the user wants to open the visual preview. The link expires after 1 hour: every write returns a new one. It shows unpublished work, so give it to the user only.',
		inputSchema: z.object({
			page_id: z.string().describe('From pages_list.'),
			screens: z.enum(['all', 'both', 'desktop', 'tablet', 'phone', 'none']).default('all').describe('Screenshots to take ("all": desktop + tablet + phone). "none" returns the link only.'),
			full_page: z.boolean().default(true).describe('true: the whole page, top to bottom. false: only what shows without scrolling.')
		}),
		annotations: READ_ONLY,
		_meta: PAGE_PREVIEW_TOOL_META
	},
	async (caller, input) => {
		await requirePageAccess(eventOf(caller), input.page_id, 'author');
		await flushRoom(input.page_id);
		const { page } = await requirePageAccess(eventOf(caller), input.page_id, 'author');
		if (!isSiteInstance()) return failure('This LightFrame serves several sites from one address: the draft preview exists only for a site served at the root of its own domain.');
		const path = pageUrlPath(page);
		if (!path) return failure('This is a technical page (its address starts with "_"): it is never shown on its own, so it has no preview.');
		const { token, expiresAt } = await createPreviewToken(page.site_id, ASSISTANT_PREVIEW_TTL_MS);
		const previewUrl = `${caller.origin}/lf-preview/${token}?to=${encodeURIComponent(path)}`;
		const sep = path.includes('?') ? '&' : '?';
		const embedUrl = `${caller.origin}${path}${sep}${PREVIEW_TOKEN_PARAM}=${encodeURIComponent(token)}&${SHELL_PARAM}=1`;
		const pageEditorUrl = editorUrl(caller, page.site_id, page.id);
		const payload = {
			conclusion: `Draft preview of "${page.title}". Nothing changed on the site.`,
			page_id: page.id,
			title: page.title,
			status: page.status,
			revision: page.revision ?? 0,
			preview_url: previewUrl,
			embed_url: embedUrl,
			editor_url: pageEditorUrl,
			expires_at: expiresAt.toISOString()
		};
		const linkOnly = (screenshots: string) =>
			successWithImages(
				{
					...payload,
					screenshots,
					next_step: 'Open preview_url in a browser if you have one, at desktop and phone widths, and keep it open: it follows the draft live. From there every link of the site stays in draft preview.'
				},
				[],
				{ ...payload, screenshots: [] }
			);

		if (input.screens === 'none') return linkOnly('Not asked.');
		const browser = env.BROWSER;
		const db = getServerD1();
		if (!browser || !db) return linkOnly('This site cannot take screenshots. Use preview_url.');
		const screens = SCREENS[input.screens];

		// L'une après l'autre : une limite de forfait atteinte à la première épargne la seconde.
		const images: Array<{ data: string; mimeType: string }> = [];
		const structuredShots: Array<{ screen: CaptureScreen; data: string; mimeType: string }> = [];
		const shown: string[] = [];
		const missing: string[] = [];
		for (const screen of screens) {
			// Réservée juste avant d'être prise : une capture abandonnée ne compte pas dans le plafond.
			if (!(await reserveCaptures(db, page.site_id, 1))) {
				missing.push(`${screen}: this site reached its limit of ${CAPTURES_PER_HOUR} screenshots per hour. Use preview_url, or try again later`);
				break;
			}
			const outcome = await capturePage(browser, { origin: caller.origin, path, previewToken: token, screen, fullPage: input.full_page });
			if (outcome.ok) {
				images.push({ data: outcome.data, mimeType: outcome.mimeType });
				structuredShots.push({ screen, data: outcome.data, mimeType: outcome.mimeType });
				shown.push(screen);
				continue;
			}
			missing.push(`${screen}: ${outcome.reason}`);
			if (outcome.limited) break;
		}
		return successWithImages(
			{
				...payload,
				screenshots: shown.length ? `Attached, in this order: ${shown.join(', ')}.` : 'None could be taken.',
				...(missing.length ? { screenshots_missing: missing } : {}),
				next_step: 'Look at the screenshots: check the layout, the texts and the images at both widths before you tell the user the page is ready.'
			},
			images,
			{ ...payload, screenshots: structuredShots }
		);
	}
);

const pageCreate = defineTool(
	{
		name: 'page_create',
		title: 'Create a page',
		description:
			'Creates a page as a DRAFT: visitors do not see it until page_publish. Give blocks, or copy_of_page_id to start from a copy of another page of the same site. Give parent_page_id to place it under another page (e.g. room categories under "Accommodation"): its address becomes the parent address followed by slug. Call blocks_catalog to know the block components.',
		inputSchema: z.object({
			site_id: z.string(),
			title: z.string().trim().min(1).max(200),
			slug: slugSchema.describe('Last part of the address, e.g. "a-propos" for /a-propos, or "suite" for /hebergement/suite under a parent.'),
			parent_page_id: z.string().optional().describe('Page to place this one under, from pages_list. Omit for a page at the root.'),
			blocks: blocksSchema.optional().describe('Top-level blocks of the page. Omit for an empty page.'),
			copy_of_page_id: z.string().optional().describe('Page to copy the blocks and search settings from, when blocks is omitted.'),
			seo: seoSchema.optional()
		}),
		annotations: ADDITIVE_WRITE
	},
	async (caller, input) => {
		await requireSiteAccess(eventOf(caller), input.site_id, 'author');
		if (input.blocks && input.copy_of_page_id) return failure('Give either blocks or copy_of_page_id, not both.');
		if (input.blocks && blocksTooLarge(input.blocks)) return failure('Page content too large for one call.');
		if (input.blocks && unsafeBlockValue(input.blocks)) return failure(UNSAFE_BLOCKS);
		// Contrôlé avant la création : un contenu refusé ne laisse pas une page vide qui occupe l'adresse.
		let blocks: Block[] = [];
		try {
			if (input.blocks) blocks = normalizeBlocks(input.blocks);
		} catch (cause) {
			if (cause instanceof BlockTreeError) return failure('blocks is not a valid block tree: every block needs a component, and only containers have children.');
			throw cause;
		}
		const db = getServerDb();
		let parentSlug: string | null = null;
		if (input.parent_page_id) {
			const parent = await db.getPage(input.parent_page_id);
			if (!parent || parent.site_id !== input.site_id) return failure(TREE_REFUSALS.parent_missing);
			parentSlug = parent.slug;
		}
		const slug = slugUnder(parentSlug, input.slug);
		if (await db.getPageBySlug(input.site_id, slug)) return failure(`A page already uses the address "/${slug}". Pick another slug.`);

		let source = null;
		if (input.copy_of_page_id) {
			({ page: source } = await requirePageAccess(eventOf(caller), input.copy_of_page_id, 'author'));
			if (source.site_id !== input.site_id) return failure('copy_of_page_id belongs to another site.');
		}
		if (source) blocks = source.content?.blocks ?? [];
		let page: Page;
		try {
			page = await db.createPage({
				site_id: input.site_id,
				title: input.title,
				slug: input.slug,
				parent_id: input.parent_page_id ?? null,
				content: { blocks },
				seo: { ...(source?.seo ?? {}), ...(input.seo ?? {}) },
				is_homepage: false,
				status: 'draft'
			});
		} catch (err) {
			if (err instanceof PageTreeError) return failure(treeRefusal(err));
			throw err;
		}
		return success({
			conclusion: `Draft page "${page.title}" created at /${page.slug} with ${page.content?.blocks?.length ?? 0} top-level block(s). Visitors do not see it until page_publish.`,
			page_id: page.id,
			revision: page.revision ?? 0,
			...(await livePreview(caller, page)),
			editor_url: editorUrl(caller, page.site_id, page.id)
		});
	}
);

const pageUpdateSettings = defineTool(
	{
		name: 'page_update_settings',
		title: 'Change the title, address, parent page or search settings of a page',
		description:
			"Changes the title, the address (slug), the parent page or the search engine settings of a page. slug is the last part of the address: under a parent page, the address is the parent address followed by slug. parent_page_id places the page under another one (null = back to the root); its sub-pages move with it and keep their place under it. On a draft page it applies at once. On a page that is online these fields have no draft: the change is visible to visitors immediately (the old addresses redirect to the new ones), so it needs the user's agreement: the first call returns a summary and an approval_url for them to accept on the site.",
		inputSchema: z.object({
			page_id: z.string(),
			revision: z.number().int().min(0).describe('The revision returned by page_get.'),
			title: z.string().trim().min(1).max(200).optional(),
			slug: slugSchema.optional().describe('Last part of the address.'),
			parent_page_id: z.string().nullable().optional().describe('Page to place this one under, from pages_list; null for the root. Omit to keep the current place.'),
			seo: seoSchema.optional(),
			approval_id: approvalIdSchema
		}),
		annotations: LIVE_WRITE
	},
	async (caller, input) => {
		const live = (await requirePageAccess(eventOf(caller), input.page_id, 'author')).page.status === 'published';
		// En ligne, ces champs changent le site public : même rôle que pour publier.
		const { page } = await requirePageAccess(eventOf(caller), input.page_id, live ? 'editor' : 'author');
		const payload: UpdatePagePayload = {};
		if (input.title !== undefined && input.title !== page.title) payload.title = input.title;
		const db = getServerDb();
		const currentParent = page.parent_id ?? null;
		const parentId = input.parent_page_id === undefined ? currentParent : input.parent_page_id;
		if (parentId !== currentParent) payload.parent_id = parentId;
		let parentSlug: string | null = null;
		if (parentId) {
			const parent = await db.getPage(parentId);
			if (!parent || parent.site_id !== page.site_id) return failure(TREE_REFUSALS.parent_missing);
			parentSlug = parent.slug;
		}
		// L'adresse n'est recalculée que si l'on change l'adresse ou le rangement : une page héritée
		// à la racine avec une barre dans son adresse la garde telle quelle.
		const slug = input.slug !== undefined || input.parent_page_id !== undefined ? slugUnder(parentSlug, input.slug ?? page.slug) : page.slug;
		if (slug !== page.slug) {
			if (await db.getPageBySlug(page.site_id, slug)) return failure(`A page already uses the address "/${slug}". Pick another slug.`);
			payload.slug = slug;
		}
		if (input.seo) payload.seo = { ...(page.seo ?? {}), ...input.seo } satisfies PageSEO;
		const changed = Object.keys(payload);
		if (changed.length === 0) return failure('Nothing to change: give a title, a slug, a parent_page_id or seo fields that differ from the current ones.');

		if (live) {
			const request = { page_id: page.id, revision: input.revision, title: input.title ?? null, slug: input.slug ?? null, parent_page_id: input.parent_page_id === undefined ? 'unchanged' : input.parent_page_id, seo: input.seo ?? null };
			const summary = `Change ${changed.join(', ')} of the ONLINE page "${page.title}" (/${page.slug}): visitors see it at once.${payload.slug ? ` New address /${payload.slug}; the old one, and those of its sub-pages, redirect to the new ones.` : ''}`;
			const pending = await awaitingApproval(caller, { tool: 'page_update_settings', siteId: page.site_id, request, approvalId: input.approval_id, summary, details: { kind: 'page_settings', title: page.title, path: `/${page.slug}`, changes: { title: payload.title, slug: payload.slug, seo: input.seo ?? null, ...(payload.parent_id !== undefined ? { parent_page_id: payload.parent_id } : {}) } } });
			if (pending) return pending;
		}
		let updated: Page;
		try {
			updated = await updatePageDraft(page.id, payload, { editorId: assistantEditorId(caller.userId, caller.clientId), expectedRevision: input.revision });
		} catch (err) {
			if (err instanceof RevisionConflictError) return revisionConflictFailure(page.id, input.revision, err.current.revision ?? 0);
			if (err instanceof PageTreeError) return failure(treeRefusal(err));
			throw err;
		}
		const result = {
			conclusion: `${changed.join(', ')} of "${updated.title}" saved${live ? ' and online' : ' (draft page)'}.`,
			page_id: updated.id,
			slug: updated.slug,
			revision: updated.revision ?? 0
		};
		if (!live) return success(result);
		return liveWriteDone(caller, { tool: 'page_update_settings', siteId: updated.site_id, summary: `${changed.join(', ')} of "${updated.title}" (/${updated.slug})` }, result);
	}
);

/** Identifiant de présence d'un assistant : un par compte et par assistant. */
function assistantPresenceId(caller: { userId: string; clientId: string }): string {
	return `${caller.userId}:${caller.clientId}`.slice(0, 200);
}

/** Refus clair quand quelqu'un a la main sur un bloc que l'assistant voulait changer. */
function blockBusy(err: RoomBlockBusy): CallToolResult {
	return failure(
		`Block ${err.block} is being edited by ${err.by} in the editor right now, so nothing was changed. Only one person or assistant changes the settings of a block at a time. Tell the user: once ${err.by} selects another block or closes the page, try again. Other blocks can be changed meanwhile.`
	);
}

const pageReplaceBlocks = defineTool(
	{
		name: 'page_replace_blocks',
		title: 'Edit the draft of a page',
		description:
			'Replaces all the blocks of the DRAFT of a page. Read the page with page_get first and send back the full list, changed. Nothing goes online until page_publish.',
		inputSchema: z.object({
			page_id: z.string(),
			revision: z.number().int().min(0).describe('The revision returned by page_get. The write is refused if the draft changed since.'),
			blocks: blocksSchema.describe('Full list of top-level blocks, as returned by page_get.')
		}),
		annotations: DRAFT_WRITE
	},
	async (caller, input) => {
		const { page } = await requirePageAccess(eventOf(caller), input.page_id, 'author');
		if (blocksTooLarge(input.blocks)) return failure('Page content too large for one call.');
		if (unsafeBlockValue(input.blocks)) return failure(UNSAFE_BLOCKS);
		const content = replaceBlocks(page.content, input.blocks as unknown as Block[]);
		let updated: Page;
		try {
			updated = await updatePageDraft(page.id, { content }, { editorId: assistantEditorId(caller.userId, caller.clientId), expectedRevision: input.revision, assistant: assistantPresenceId(caller) });
		} catch (err) {
			if (err instanceof RevisionConflictError) return revisionConflictFailure(page.id, input.revision, err.current.revision ?? 0);
			if (err instanceof RoomBlockBusy) return blockBusy(err);
			throw err;
		}
		return success({
			conclusion: `Draft of "${updated.title}" saved with ${updated.content?.blocks?.length ?? 0} top-level block(s). Visitors see no change until page_publish.`,
			page_id: updated.id,
			revision: updated.revision ?? 0,
			...(await livePreview(caller, updated).then((live) => ({ ...live, next_step: `${live.next_step} Then give the user the editor link to review, and call page_publish once they agree.` }))),
			editor_url: editorUrl(caller, updated.site_id, updated.id)
		});
	}
);

const pageEdit = defineTool(
	{
		name: 'page_edit',
		title: 'Change blocks of a page',
		description:
			'Changes the DRAFT of a page block by block, without sending the whole page: update the settings of a block, insert a block, move one, remove one. Several changes go in one call, applied in order. Use it for every targeted change: it is much faster than page_replace_blocks, it keeps what other people are editing at the same time, and anyone who has the page open in the editor sees each change appear at once. Block ids and revision come from page_get: the write is refused if someone else changed the page since so you never overwrite their work. Nothing goes online until page_publish.',
		inputSchema: z.object({
			page_id: z.string(),
			revision: z.number().int().min(0).describe('Required: the revision returned by page_get. The write is refused if the draft changed since.'),
			edits: z.array(pageEditSchema).min(1).max(MAX_PAGE_EDITS).describe('Changes, applied in order.')
		}),
		annotations: DRAFT_WRITE
	},
	async (caller, input) => {
		await requirePageAccess(eventOf(caller), input.page_id, 'author');
		if (unsafeBlockValue(input.edits)) return failure(UNSAFE_BLOCKS);
		if (blocksTooLarge(input.edits)) return failure('Too much content for one call.');

		// Ce qu'un éditeur ouvert n'a pas encore enregistré fait partie du brouillon : lu avant de vérifier la révision et les identifiants.
		await flushRoom(input.page_id);
		const { page } = await requirePageAccess(eventOf(caller), input.page_id, 'author');
		if ((page.revision ?? 0) !== input.revision) {
			return revisionConflictFailure(page.id, input.revision, page.revision ?? 0);
		}
		let blocks: Block[];
		try {
			blocks = normalizeBlocks(page.content?.blocks ?? []);
		} catch (cause) {
			if (cause instanceof BlockTreeError) return failure('The draft of this page is damaged: rewrite it with page_replace_blocks.');
			throw cause;
		}
		const planned = planPageEdits(input.edits, blocks);
		if ('error' in planned) return failure(planned.error);
		const unknownComponents = [...new Set(planned.components.filter((name) => !KNOWN_COMPONENTS.has(name.toLowerCase())))];
		if (unknownComponents.length) {
			return failure(`Unknown block component(s): ${unknownComponents.join(', ')}. Call blocks_catalog for the list. Nothing was changed.`);
		}

		// Montré parmi les présents : un par compte et par assistant, pour que deux personnes qui font travailler le même assistant restent distinctes.
		const guest = { clientId: assistantPresenceId(caller), name: await assistantName(caller.clientId), block: planned.touched };
		let edited: Awaited<ReturnType<typeof editPageDraft>>;
		try {
			edited = await editPageDraft(page.id, planned.edits, {
				editorId: assistantEditorId(caller.userId, caller.clientId),
				guest,
				expectedRevision: input.revision
			});
		} catch (err) {
			if (err instanceof RevisionConflictError) return revisionConflictFailure(page.id, input.revision, err.current.revision ?? 0);
			if (err instanceof RoomBlockBusy) return blockBusy(err);
			throw err;
		}
		const { page: updated, applied, saved } = edited;
		return success({
			conclusion: applied
				? `Draft of "${updated.title}" changed (${applied} operation(s) applied). Visitors see no change until page_publish.`
				: `Nothing changed in "${updated.title}": the page already had these values.`,
			page_id: updated.id,
			revision: updated.revision ?? 0,
			...(planned.created.length ? { created_block_ids: planned.created } : {}),
			...(saved ? {} : { warning: 'The change is applied and shown in the editor, but the site could not store it yet: it retries on its own. Do not send it again.' }),
			// Rien n'a changé : pas de nouveau lien à émettre, celui de l'écriture précédente suffit.
			...(applied ? await livePreview(caller, updated) : { next_step: 'Nothing to look at: the page did not change.' }),
			editor_url: editorUrl(caller, updated.site_id, updated.id)
		});
	}
);

const pagePublish = defineTool(
	{
		name: 'page_publish',
		title: 'Publish a page',
		description:
			"Puts the draft of a page online. Needs the user's agreement: the first call returns a summary and an approval_url for them to accept on the site, the second call with the approval_id does it.",
		inputSchema: z.object({ page_id: z.string(), approval_id: approvalIdSchema }),
		annotations: LIVE_WRITE
	},
	async (caller, input) => {
		await requirePageAccess(eventOf(caller), input.page_id, 'editor');
		// Ce qu'un éditeur ouvert n'a pas encore enregistré fait partie du brouillon : lu avant de le résumer.
		await flushRoom(input.page_id);
		const { page } = await requirePageAccess(eventOf(caller), input.page_id, 'editor');
		const revision = page.revision ?? 0;
		// Un brouillon écrit avant ce contrôle, ou depuis l'éditeur, repasse le même refus avant d'aller en ligne.
		if (unsafeBlockValue(page.content?.blocks ?? [])) return failure(`${UNSAFE_BLOCKS} Fix the draft with page_replace_blocks before publishing.`);
		const hosts = externalHosts(page.content?.blocks ?? []);
		const summary = `Publish the draft of "${page.title}" (${page.slug}), ${page.content?.blocks?.length ?? 0} top-level block(s): visitors will see it at once. ${hosts.length ? `It links to or loads from: ${hosts.join(', ')}.` : 'It has no link to another site.'} The previous online version is kept and can be restored.`;
		const pending = await awaitingApproval(caller, { tool: 'page_publish', siteId: page.site_id, request: { page_id: page.id, revision }, approvalId: input.approval_id, summary, details: { kind: 'page_publish', pageId: page.id, title: page.title, path: `/${page.slug}`, hosts } });
		if (pending) return pending;
		// Lié à la révision acceptée : un brouillon modifié entre-temps n'est pas publié à sa place.
		const published = await publishPage(page.id, { createdBy: assistantEditorId(caller.userId, caller.clientId), expectedRevision: revision });
		notifyIndexNow(published.site_id, caller.origin, [publicPagePath(published)]);
		scheduleSpeedAudit(published.site_id, caller.origin, pageUrlPath(published));
		// Pas de requête de page ici : le site est relu par le réseau, à son adresse publique.
		scheduleSpeedScan(published.site_id, caller.origin, pageUrlPath(published), fetch);
		return liveWriteDone(caller, { tool: 'page_publish', siteId: published.site_id, summary }, { conclusion: `"${published.title}" is online.`, page_id: published.id, status: published.status });
	}
);

/** Écritures et versions montrées par page_history : assez pour revenir sur une séance de travail. */
const HISTORY_CHANGES = 20;
const HISTORY_VERSIONS = 10;
const HISTORY_BLOCKS = 5;

const pageHistory = defineTool(
	{
		name: 'page_history',
		title: 'History of a page',
		description:
			'Latest changes made to the DRAFT of a page (who, when, which blocks) and the versions the site kept. Each change that has a restore_version_id can be undone: page_restore with that id puts the draft back as it was just before the change. Not every change has one: the site keeps the draft at most once a minute, keeps nothing when the draft was empty or the same as what is online, and clears these restore points after a day. A change without restore_version_id is undone together with the earlier change that has one; to go back to what is online or to an older state, use a version_id from versions. Call it when the user asks to undo, to go back, or what changed.',
		inputSchema: z.object({ page_id: z.string().describe('From pages_list.') }),
		annotations: READ_ONLY
	},
	async (caller, input) => {
		const { page } = await requirePageAccess(eventOf(caller), input.page_id, 'author');
		const [journal, versions] = await Promise.all([listPageJournal(page.id), listPageVersions(page.id)]);
		const changes = journal.slice(0, HISTORY_CHANGES).map((change) => ({
			at: change.created_at,
			revision: change.revision,
			by: (change.editors ?? []).map((editor) => (editor.assistant ? `${editor.name} (assistant)` : editor.name)),
			blocks_changed: change.items.length,
			blocks: change.items.slice(0, HISTORY_BLOCKS).map((item) => ({ block_id: item.id, component: item.component, change: item.kind, excerpt: item.excerpt })),
			restore_version_id: change.before_version_id
		}));
		const restorable = changes.filter((change) => change.restore_version_id).length;
		return success({
			conclusion: changes.length
				? `${changes.length} latest change(s) of "${page.title}", newest first; ${restorable} can be undone with page_restore.`
				: `No change recorded on the draft of "${page.title}".`,
			page_id: page.id,
			revision: page.revision ?? 0,
			changes,
			// Versions gardées à part des écritures : mise en ligne précédente, enregistrement, brouillon remplacé par une restauration.
			versions: versions.slice(0, HISTORY_VERSIONS).map((version) => ({ version_id: version.id, kind: version.kind, at: version.created_at })),
			next_step: 'To undo, call page_restore with the restore_version_id of the oldest change to undo, or with a version_id. It only changes the draft.'
		});
	}
);

const pageRestore = defineTool(
	{
		name: 'page_restore',
		title: 'Undo: put the draft of a page back to a kept version',
		description:
			'Puts the DRAFT of a page back to a version listed by page_history (a restore_version_id or a version_id). The draft it replaces is kept as a version (unless it was the same as what is online), so a restore can itself be undone. Visitors see no change until page_publish.',
		inputSchema: z.object({
			page_id: z.string(),
			version_id: z.string().describe('restore_version_id of a change, or version_id of a version, from page_history.')
		}),
		annotations: DRAFT_WRITE
	},
	async (caller, input) => {
		const { page } = await requirePageAccess(eventOf(caller), input.page_id, 'author');
		// Vérifié avant d'écrire : un identifiant d'une autre page, ou effacé depuis, ne touche à rien.
		const [journal, versions] = await Promise.all([listPageJournal(page.id), listPageVersions(page.id)]);
		const known = versions.some((version) => version.id === input.version_id) || journal.some((change) => change.before_version_id === input.version_id);
		if (!known) return failure('Unknown version for this page: it may have been cleared since. Call page_history for the versions that still exist. Nothing was changed.');
		const restored = await revertPage(page.id, input.version_id, { editorId: assistantEditorId(caller.userId, caller.clientId) });
		return success({
			conclusion: `Draft of "${restored.title}" put back to the kept version, with ${restored.content?.blocks?.length ?? 0} top-level block(s). page_history lists the draft it replaced, to go back to it. Visitors see no change until page_publish.`,
			page_id: restored.id,
			revision: restored.revision ?? 0,
			...(await livePreview(caller, restored)),
			editor_url: editorUrl(caller, restored.site_id, restored.id)
		});
	}
);

const pageVisualAudit = defineTool(
	{
		name: 'page_visual_audit',
		title: 'Lightweight visual check of a draft page',
		description:
			'Read-only heuristic pass on the draft HTML (broken images, very wide inline widths, weak hero overlay). No browser or screenshot cost. Use after edits when you want quick layout signals before page_preview.',
		inputSchema: z.object({
			page_id: z.string().describe('From pages_list.')
		}),
		annotations: READ_ONLY
	},
	async (caller, input) => {
		const { page } = await requirePageAccess(eventOf(caller), input.page_id, 'author');
		if (!isSiteInstance()) return failure('Draft HTML audit is only available for a site served at the root of its own domain.');
		const path = pageUrlPath(page);
		if (!path) return failure('This technical page has no public HTML to audit.');
		const { token } = await createPreviewToken(page.site_id, ASSISTANT_PREVIEW_TTL_MS);
		const url = `${caller.origin}${path}`;
		const response = await fetch(url, {
			headers: { accept: 'text/html', cookie: `lf_preview=${token}` }
		});
		if (!response.ok) return failure(`Could not load draft HTML (${response.status}).`);
		const html = await response.text();
		const report = auditRenderedHtml(html);
		return success({
			conclusion:
				report.issue_count === 0
					? `No heuristic issues on "${page.title}". Still verify in a browser at phone width.`
					: `${report.issue_count} heuristic issue(s) on "${page.title}". Fix obvious ones before publishing.`,
			page_id: page.id,
			path,
			...report
		});
	}
);

const pageDelete = defineTool(
	{
		name: 'page_delete',
		title: 'Delete a page',
		description:
			"Deletes a page for good, with its versions and its comments: it cannot be undone. Menu links to it are left as they are and lead nowhere afterwards. Always needs the user's agreement, even when they let you publish on your own: the first call deletes nothing and returns a summary and an approval_url for them to accept on the site, the second call with the approval_id does it. Only when the user asked for this page to be deleted. The homepage cannot be deleted.",
		inputSchema: z.object({ page_id: z.string(), approval_id: approvalIdSchema }),
		annotations: LIVE_WRITE
	},
	async (caller, input) => {
		// Même rôle que la suppression dans l'administration.
		const { page } = await requirePageAccess(eventOf(caller), input.page_id, 'editor');
		if (page.is_homepage) return failure('This is the homepage of the site: it cannot be deleted. Nothing was changed.');
		if (page.slug.startsWith('_')) return failure('This is a technical page of the site: it cannot be deleted from here. Nothing was changed.');
		const online = page.status === 'published';
		const children = (await getServerDb().getPages(page.site_id)).filter((other) => other.parent_id === page.id).length;
		const summary = `Delete the page "${page.title}" (/${page.slug}) for good, with its versions and comments.${children ? ` Its ${children} sub-page(s) move up one level and their addresses change (the old ones redirect).` : ''} ${online ? 'It is ONLINE: visitors will no longer find it, and links to it will lead nowhere.' : 'It is a draft: visitors do not see it.'} This cannot be undone.`;
		const pending = await awaitingApproval(caller, {
			tool: 'page_delete',
			siteId: page.site_id,
			request: { page_id: page.id },
			approvalId: input.approval_id,
			summary,
			details: { kind: 'page_delete', title: page.title, path: `/${page.slug}`, online },
			always: true
		});
		if (pending) return pending;
		try {
			await getServerDb().deletePage(page.id);
		} catch (err) {
			if (err instanceof PageTreeError) return failure(`${treeRefusal(err)} Nothing was deleted.`);
			throw err;
		}
		return liveWriteDone(
			caller,
			{ tool: 'page_delete', siteId: page.site_id, summary, event: 'assistant_deleted' },
			{ conclusion: `"${page.title}" is deleted.${online ? ' Check the menus with menus_list: a link to this page now leads nowhere.' : ''}`, page_id: page.id, deleted: true }
		);
	}
);

export const pageTools = [
	siteOverview,
	pagesList,
	pageGet,
	pagePreview,
	pageVisualAudit,
	pageCreate,
	pageUpdateSettings,
	pageReplaceBlocks,
	pageEdit,
	pageHistory,
	pageRestore,
	pagePublish,
	pageDelete
];
