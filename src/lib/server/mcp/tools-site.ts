/**
 * LIGHTFRAME — Outils MCP : menus, apparence du site, mise en ligne des réglages, catalogue de blocs.
 */
import * as z from 'zod';
import { getServerD1, getServerDb } from '#lib/db/server.js';
import { EXTENSIONS, isExtensionId, type ExtensionId } from '#lib/extensions/index.js';
import { requestTranslation } from '#lib/server/content-i18n/context.js';
import { requireSiteAccess } from '#lib/server/site-access.js';
import type { MenuItem } from '#lib/types/content.js';
import { TEMPLATE_PART_AREAS, type GlobalStyles, type PageContent, type SEODefaults, type SiteSettings } from '#lib/types/index.js';
import { SITE_LANGUAGES, type SiteLanguage } from '#lib/utils/site-settings.js';
import { UNSAFE_BLOCKS, unsafeBlockValue } from './block-safety.js';
import { sanitizeCustomCss } from '#lib/utils/custom-css.js';
import { FONT_OPTIONS } from '#lib/utils/fonts.js';
import { safeLinkHref } from '#lib/utils/rich-text.js';
import { createBlockFromWidget, widgetDefinitions } from '#lib/utils/widgets.js';
import {
	DRAFT_WRITE,
	LIVE_WRITE,
	READ_ONLY,
	awaitingApproval,
	liveWriteDone,
	approvalIdSchema,
	defineTool,
	eventOf,
	failure,
	settingsVersion,
	success
} from './shared.js';

const MAX_MENU_ITEMS = 40;

const MAX_SUB_ITEMS = 20;

const menuLinkSchema = z.object({
	label: z.string().trim().min(1).max(80).describe('Text shown in the menu.'),
	// Un lien de menu part tel quel dans le href du site public : seuls les schémas sans exécution passent.
	url: z
		.string()
		.trim()
		.min(1)
		.max(500)
		.regex(/^(\/(?![/\\])|#|https:\/\/|mailto:|tel:)/i, 'Use a site path starting with /, an anchor, or an https://, mailto: or tel: address.')
		// Même contrôle que l'écran Menus : une tabulation ou un saut de ligne ferait de `/…/hôte` un lien vers un autre site.
		.refine((value) => safeLinkHref(value) !== null, 'This address is not allowed in a menu.')
		.describe('Site path such as /contact, or a full https:// address.')
});

const menuItemSchema = menuLinkSchema.extend({
	children: z
		.array(menuLinkSchema)
		.max(MAX_SUB_ITEMS)
		.optional()
		.describe('Sub-links, one level only. In the header they drop down under this link; in the footer they form a column titled by it.')
});

type MenuLinkInput = z.output<typeof menuLinkSchema>;

/** Liens tels qu'ils sont rangés : chacun reçoit un identifiant, les sous-liens suivent leur parent. */
export function toStoredMenuItems(items: Array<MenuLinkInput & { children?: MenuLinkInput[] }>): MenuItem[] {
	return items.map((item) => ({
		id: crypto.randomUUID(),
		label: item.label,
		url: item.url,
		...(item.children?.length ? { children: item.children.map((child) => ({ id: crypto.randomUUID(), label: child.label, url: child.url })) } : {})
	}));
}

/** Nombre de liens, sous-liens compris. */
const countLinks = (items: MenuItem[]): number => items.reduce((total, item) => total + 1 + (item.children?.length ?? 0), 0);

// Une couleur part dans la feuille de style du site public : rien d'autre qu'une couleur ne passe.
const colorSchema = z
	.string()
	.trim()
	.regex(/^(#[0-9a-f]{3,8}|(?:rgb|rgba|hsl|hsla|oklch)\([0-9a-z.,%\s/]+\)|transparent)$/i, 'Use a hex colour such as #1a1a1a, or rgb(), hsl() or oklch().');
const fontLabels = FONT_OPTIONS.map((option) => option.label);
const fontSchema = z.enum(fontLabels as [string, ...string[]]);
const fontStack = (label: string) => FONT_OPTIONS.find((option) => option.label === label)?.value;
const fontLabel = (stack: string | undefined) => FONT_OPTIONS.find((option) => option.value === stack)?.label ?? stack ?? null;

/** Liens d'un menu à plat, sous-menus compris, pour les montrer avant une mise en ligne. */
function flatMenuItems(items: MenuItem[], depth = 0): Array<{ label: string; url: string; depth: number }> {
	return items.flatMap((item) => [{ label: item.label, url: item.url, depth }, ...flatMenuItems(item.children ?? [], depth + 1)]);
}

const menusList = defineTool(
	{
		name: 'menus_list',
		title: 'List menus',
		description: 'Menus of a site. "primary" feeds the header, "footer" the footer.',
		inputSchema: z.object({ site_id: z.string() }),
		annotations: READ_ONLY
	},
	async (caller, input) => {
		await requireSiteAccess(eventOf(caller), input.site_id, 'author');
		const menus = await getServerDb().getMenus(input.site_id);
		return success({
			conclusion: menus.length
				? `${menus.length} menu(s): ${menus.map((menu) => menu.slug).join(', ')}.`
				: 'No menu: the site has neither shared header nor shared footer.',
			menus: menus.map((menu) => ({
				menu_id: menu.id,
				name: menu.name,
				slug: menu.slug,
				version: settingsVersion(menu.items),
				items: menu.items,
				// Présent seulement quand un brouillon attend : c'est alors ce que voient encore les visiteurs.
				online_items: menu.published_items ?? null
			}))
		});
	}
);

const menuSave = defineTool(
	{
		name: 'menu_save',
		title: 'Create or edit a menu',
		description:
			'Saves the links of a menu, found by its slug, as a DRAFT: visitors see no change until site_settings_publish. A menu that does not exist yet is created as a draft too, so a new "primary" menu shows no header online before it is published. When updating an existing menu, pass the version returned by menus_list so you never overwrite someone else\'s changes.',
		inputSchema: z.object({
			site_id: z.string(),
			slug: z
				.string()
				.trim()
				.regex(/^[a-z][a-z0-9-]{0,39}$/)
				.describe('"primary" for the header, "footer" for the footer.'),
			name: z.string().trim().max(80).optional().describe('Name shown in the admin when the menu is created.'),
			version: z.string().trim().min(1).max(64).optional().describe('Required when updating an existing menu: the version returned by menus_list. Omit only when creating a new menu.'),
			items: z.array(menuItemSchema).min(1).max(MAX_MENU_ITEMS).describe('Links, in display order. The whole menu is replaced: send every link you want to keep, with its children.')
		}),
		annotations: DRAFT_WRITE
	},
	async (caller, input) => {
		await requireSiteAccess(eventOf(caller), input.site_id, 'editor');
		const db = getServerDb();
		const existing = await db.getMenuBySlug(input.site_id, input.slug);
		const items = toStoredMenuItems(input.items);
		const links = countLinks(items);

		if (existing) {
			const currentVersion = settingsVersion(existing.items);
			if (!input.version) {
				return failure(
					`Menu "${existing.slug}" already exists: call menus_list first and pass its version (${currentVersion}) so you do not overwrite someone else's links.`
				);
			}
			if (input.version !== currentVersion) {
				return failure(
					`Menu "${existing.slug}" changed since you read it (expected ${input.version}, current ${currentVersion}). Call menus_list again, merge your changes with the latest links, then retry with the new version.`
				);
			}
			await db.updateMenu(existing.id, items);
			return success({
				conclusion: `Draft of menu "${existing.slug}" saved with ${links} link(s). Visitors keep the previous links until site_settings_publish.`,
				menu_id: existing.id,
				version: settingsVersion(items)
			});
		}
		const menu = await db.createMenu(input.site_id, input.name?.trim() || input.slug, input.slug, items);
		return success({
			conclusion: `Menu "${menu.slug}" created as a draft with ${links} link(s). It is not online: visitors see it after site_settings_publish.`,
			next_step: 'The user can check the result in the editor, then call site_settings_publish once they agree.',
			menu_id: menu.id,
			version: settingsVersion(items)
		});
	}
);

const stylesGet = defineTool(
	{
		name: 'styles_get',
		title: 'Read the look of the site',
		description: 'Colours, fonts and corner radius of the site (draft values), and whether they differ from what visitors see.',
		inputSchema: z.object({ site_id: z.string() }),
		annotations: READ_ONLY
	},
	async (caller, input) => {
		const { site } = await requireSiteAccess(eventOf(caller), input.site_id, 'author');
		const styles = site.global_styles ?? {};
		const pending = (await getServerDb().getSiteSettingsDrafts(input.site_id)).styles;
		return success({
			conclusion: pending ? 'The styles have draft changes that visitors do not see yet.' : 'The styles shown are the ones online.',
			version: settingsVersion(styles),
			has_unpublished_changes: pending,
			colors: styles.colors ?? {},
			fonts: { heading: fontLabel(styles.fonts?.heading), body: fontLabel(styles.fonts?.body) },
			available_fonts: fontLabels,
			border_radius: styles.borderRadius ?? null,
			motion: styles.motion ?? 'none',
			custom_css: styles.customCss ?? ''
		});
	}
);

const stylesUpdate = defineTool(
	{
		name: 'styles_update',
		title: 'Change the look of the site',
		description:
			'Changes colours, fonts, corner radius, scroll animations or custom CSS of the whole site, as a DRAFT: visitors see nothing until site_settings_publish. Only the fields given are changed. Pass the version returned by styles_get so you never overwrite someone else\'s edits. Needs the admin role.',
		inputSchema: z.object({
			site_id: z.string(),
			version: z.string().trim().min(1).max(64).describe('Required: the version returned by styles_get. The write is refused if styles changed since.'),
			colors: z
				.object({
					primary: colorSchema.optional(),
					secondary: colorSchema.optional(),
					accent: colorSchema.optional(),
					background: colorSchema.optional(),
					text: colorSchema.optional(),
					muted: colorSchema.optional(),
					border: colorSchema.optional()
				})
				.optional(),
			fonts: z.object({ heading: fontSchema.optional(), body: fontSchema.optional() }).optional().describe('Font names from styles_get available_fonts.'),
			border_radius: z
				.string()
				.trim()
				.regex(/^\d{1,3}(?:\.\d{1,2})?(?:px|rem|em)$/)
				.optional()
				.describe('Corner radius, e.g. "8px".'),
			motion: z.enum(['none', 'reveal']).optional().describe('"reveal" fades blocks in while scrolling.'),
			custom_css: z.string().max(32768).optional().describe('Optional custom CSS rules scoped to the site (sanitized server-side).')
		}),
		annotations: DRAFT_WRITE
	},
	async (caller, input) => {
		// Même rôle que l'écran Apparence de l'administration.
		const { site } = await requireSiteAccess(eventOf(caller), input.site_id, 'admin');
		const current = site.global_styles ?? {};
		const currentVersion = settingsVersion(current);
		if (input.version !== currentVersion) {
			return failure(
				`Site styles changed since you read them (expected ${input.version}, current ${currentVersion}). Call styles_get again, merge your changes with the latest styles, then retry with the new version.`
			);
		}
		const next: GlobalStyles = { ...current };
		if (input.colors) next.colors = { ...current.colors, ...input.colors };
		if (input.fonts) {
			next.fonts = { ...current.fonts };
			if (input.fonts.heading) next.fonts.heading = fontStack(input.fonts.heading);
			if (input.fonts.body) next.fonts.body = fontStack(input.fonts.body);
		}
		if (input.border_radius !== undefined) next.borderRadius = input.border_radius;
		if (input.motion !== undefined) next.motion = input.motion;
		if (input.custom_css !== undefined) {
			const clean = sanitizeCustomCss(input.custom_css);
			next.customCss = clean || undefined;
		}
		if (JSON.stringify(next) === JSON.stringify(current)) return failure('Nothing to change: the values given are the current ones.');
		await getServerDb().updateSite(input.site_id, { global_styles: next });
		return success({
			conclusion: 'Draft of the site styles saved. Visitors see no change until site_settings_publish.',
			version: settingsVersion(next),
			next_step: 'The user can check the result in the editor preview, then call site_settings_publish once they agree.'
		});
	}
);

const siteSettingsPublish = defineTool(
	{
		name: 'site_settings_publish',
		title: 'Put styles and menus online',
		description:
			"Puts online the draft changes of the site styles and of the menus, on every page at once. Needs the user's agreement: the first call returns a summary and an approval_url for them to accept on the site, the second call with the approval_id does it.",
		inputSchema: z.object({ site_id: z.string(), approval_id: approvalIdSchema }),
		annotations: LIVE_WRITE
	},
	async (caller, input) => {
		const { site } = await requireSiteAccess(eventOf(caller), input.site_id, 'editor');
		const db = getServerDb();
		const d1 = getServerD1();
		if (!d1) return failure('The site database is not available.');
		const drafts = await db.getSiteSettingsDrafts(input.site_id);
		if (!drafts.styles && drafts.menus.length === 0) return failure('Nothing to publish: styles and menus are already the ones online.');
		const styles = drafts.styles ? (site.global_styles ?? {}) : null;
		const pendingMenus = (await db.getMenus(input.site_id)).filter((menu) => drafts.menus.includes(menu.name)).map((menu) => ({ id: menu.id, slug: menu.slug, items: menu.items }));
		const shownMenus = pendingMenus.map((menu) => ({ slug: menu.slug, items: flatMenuItems(menu.items) }));
		const parts = [drafts.styles ? 'the site styles' : null, drafts.menus.length ? `the menu(s) ${drafts.menus.join(', ')}` : null].filter(Boolean);
		const shownStyles = styles
			? { colors: styles.colors ?? {}, fonts: { heading: fontLabel(styles.fonts?.heading), body: fontLabel(styles.fonts?.body) }, border_radius: styles.borderRadius ?? null, motion: styles.motion ?? 'none' }
			: null;
		const details = [
			shownStyles ? `Styles: ${JSON.stringify(shownStyles)}.` : null,
			...shownMenus.map((menu) => `Menu "${menu.slug}": ${menu.items.map((item) => `${item.label} → ${item.url}`).join(', ')}.`)
		].filter(Boolean);
		const summary = `Put online ${parts.join(' and ')}: every page of the public site changes at once. ${details.join(' ')}`;
		// La demande porte les valeurs elles-mêmes : un brouillon modifié après le résumé l'invalide.
		const pending = await awaitingApproval(caller, { tool: 'site_settings_publish', siteId: input.site_id, request: { site_id: input.site_id, styles, menus: pendingMenus }, approvalId: input.approval_id, summary, details: { kind: 'settings_publish', styles: shownStyles, menus: shownMenus } });
		if (pending) return pending;
		// Les valeurs acceptées sont réécrites dans la même instruction que leur mise en ligne : ce qui
		// part en ligne est exactement ce qui a été montré, même si un brouillon a changé entre-temps.
		// Un menu modifié seulement après la demande reste en brouillon.
		const now = new Date().toISOString();
		if (styles) {
			await d1.prepare('UPDATE sites SET global_styles = ?1, published_global_styles = NULL, updated_at = ?2 WHERE id = ?3').bind(JSON.stringify(styles), now, input.site_id).run();
		}
		for (const menu of pendingMenus) {
			await d1.prepare('UPDATE menus SET items = ?1, published_items = NULL, updated_at = ?2 WHERE id = ?3 AND site_id = ?4').bind(JSON.stringify(menu.items), now, menu.id, input.site_id).run();
		}
		await requestTranslation(pendingMenus.map((menu) => ({ siteId: input.site_id, type: 'menu' as const, id: menu.id })), { now: true });
		return liveWriteDone(caller, { tool: 'site_settings_publish', siteId: input.site_id, summary }, { conclusion: `${parts.join(' and ')} are online.` });
	}
);

const blocksCatalog = defineTool(
	{
		name: 'blocks_catalog',
		title: 'Block components',
		description:
			'Without argument: the block components a page can use. With component: its settings (props and styles) and a ready-to-use example block. Call it before writing blocks you have not seen in page_get.',
		inputSchema: z.object({ component: z.string().optional().describe('Component name from the list, e.g. "Hero".') }),
		annotations: READ_ONLY
	},
	async (_caller, input) => {
		if (!input.component) {
			return success({
				conclusion: `${widgetDefinitions.length} block components. Call blocks_catalog with a component name for its settings.`,
				block_shape: 'A block is { id, component, props, styles, children? }. Only containers have children. Give every new block a unique id.',
				components: widgetDefinitions.map((widget) => ({
					component: widget.name,
					category: widget.category,
					description: widget.description ?? '',
					container: widget.isContainer === true
				}))
			});
		}
		const wanted = input.component.toLowerCase();
		const widget = widgetDefinitions.find((candidate) => candidate.name.toLowerCase() === wanted || candidate.id === wanted);
		if (!widget) return failure(`Unknown component "${input.component}". Call blocks_catalog without argument for the list.`);
		const describe = (schema: typeof widget.propsSchema) =>
			schema.map((field) => ({ key: field.key, label: field.label, type: field.type, options: field.options?.map((option) => option.value), default: field.default }));
		return success({
			conclusion: `"${widget.name}" ${widget.isContainer ? 'is a container: it holds other blocks in children' : 'is a leaf block: no children'}.`,
			component: widget.name,
			props: describe(widget.propsSchema),
			styles: describe(widget.stylesSchema ?? []),
			example: createBlockFromWidget(widget.id)
		});
	}
);

const areaSchema = z.enum(TEMPLATE_PART_AREAS);

const templatePartGet = defineTool(
	{
		name: 'template_part_get',
		title: 'Read a global template part',
		description:
			'Returns the draft and published block tree for a site template part (header, footer, or overlay), or all template parts when area is omitted.',
		inputSchema: z.object({
			site_id: z.string(),
			area: areaSchema.optional().describe('Template part area to inspect: header, footer, or overlay.')
		}),
		annotations: READ_ONLY
	},
	async (caller, input) => {
		await requireSiteAccess(eventOf(caller), input.site_id, 'editor');
		const db = getServerDb();
		if (input.area) {
			const part = await db.getTemplatePart(input.site_id, input.area);
			return success({
				conclusion: part
					? `Template part "${input.area}" (${part.status}, ${part.content.blocks.length} top-level block(s)).`
					: `No custom template part for "${input.area}" (default layout active).`,
				template_part: part
			});
		}
		const parts = await db.getTemplateParts(input.site_id);
		return success({
			conclusion: `${parts.length} custom template part(s) configured.`,
			template_parts: parts
		});
	}
);

const templatePartSave = defineTool(
	{
		name: 'template_part_save',
		title: 'Save a template part draft',
		description:
			'Creates or updates a site template part (header, footer, or overlay) in draft without affecting the live site. Call template_part_publish to push it live. Needs the admin role.',
		inputSchema: z.object({
			site_id: z.string(),
			area: areaSchema.describe('Template part area: header, footer, or overlay.'),
			title: z.string().trim().max(120).optional().describe('Optional label for this template part.'),
			blocks: z.array(z.record(z.string(), z.unknown())).describe('Top-level block tree for this template part.')
		}),
		annotations: DRAFT_WRITE
	},
	async (caller, input) => {
		await requireSiteAccess(eventOf(caller), input.site_id, 'admin');
		const content = { blocks: input.blocks } as unknown as PageContent;
		const unsafe = unsafeBlockValue(content.blocks);
		if (unsafe !== null) return failure(`${UNSAFE_BLOCKS} (${unsafe})`);
		const db = getServerDb();
		const part = await db.upsertTemplatePart(input.site_id, input.area, content, {
			title: input.title
		});
		return success({
			conclusion: `Template part "${input.area}" saved as draft (${part.content.blocks.length} block(s)). Call template_part_publish to put it live.`,
			template_part: part
		});
	}
);

const templatePartPublish = defineTool(
	{
		name: 'template_part_publish',
		title: 'Publish a template part',
		description:
			'Publishes the draft of a template part (header, footer, or overlay) to the live site. Needs the user\'s agreement before writing live.',
		inputSchema: z.object({
			site_id: z.string(),
			area: areaSchema.describe('Template part area to publish: header, footer, or overlay.'),
			approval_id: approvalIdSchema
		}),
		annotations: LIVE_WRITE
	},
	async (caller, input) => {
		await requireSiteAccess(eventOf(caller), input.site_id, 'admin');
		const db = getServerDb();
		const current = await db.getTemplatePart(input.site_id, input.area);
		if (!current) return failure(`Template part "${input.area}" does not exist yet. Call template_part_save first.`);
		const summary = `Put online the "${input.area}" template part (${current.content.blocks.length} top-level block(s)): every page of the public site changes at once.`;
		const pending = await awaitingApproval(caller, {
			tool: 'template_part_publish',
			siteId: input.site_id,
			request: { site_id: input.site_id, area: input.area, updated_at: current.updated_at },
			approvalId: input.approval_id,
			summary,
			details: { kind: 'settings_publish', styles: null, menus: [] }
		});
		if (pending) return pending;
		const published = await db.publishTemplatePart(input.site_id, input.area);
		if (!published) return failure(`Template part "${input.area}" could not be published.`);
		return liveWriteDone(
			caller,
			{ tool: 'template_part_publish', siteId: input.site_id, summary },
			{ conclusion: `Template part "${input.area}" is now live.`, template_part: published }
		);
	}
);

const SITE_LANG_IDS = SITE_LANGUAGES.map((entry) => entry.id) as [SiteLanguage, ...SiteLanguage[]];
const siteLangSchema = z.enum(SITE_LANG_IDS);

const siteSettingsGet = defineTool(
	{
		name: 'site_settings_get',
		title: 'Read site general settings',
		description:
			'Reads general settings of a site: name, slug, favicon, SEO defaults, primary language, translation languages and auto-detect setting, tagline, logo, comments, inquiry email, and active built-in extensions.',
		inputSchema: z.object({ site_id: z.string().describe('Site id from site_overview.') }),
		annotations: READ_ONLY
	},
	async (caller, input) => {
		const { site } = await requireSiteAccess(eventOf(caller), input.site_id, 'author');
		return success({
			conclusion: `General settings of "${site.name}".`,
			site_id: site.id,
			name: site.name,
			slug: site.slug,
			favicon_url: site.favicon_url ?? null,
			seo_defaults: site.seo_defaults,
			settings: site.settings,
			extensions: site.extensions,
			available_extensions: EXTENSIONS.map((ext) => ({ id: ext.id, name: ext.name, description: ext.description })),
			is_published: site.is_published
		});
	}
);

const siteSettingsUpdate = defineTool(
	{
		name: 'site_settings_update',
		title: 'Update site general settings',
		description:
			'Updates general site settings: site name, favicon, default SEO metadata (title, description, image, noindex, disallowAiTraining), language & translations (language, translationEnabled, languages, autoDetectLanguage), tagline, logo, inquiryEmail, comments, footerWordmark, or active built-in extensions. Needs admin role and user approval.',
		inputSchema: z.object({
			site_id: z.string().describe('Site id from site_overview.'),
			name: z.string().trim().min(1).max(120).optional(),
			favicon_url: z.string().trim().max(500).nullable().optional(),
			seo_defaults: z
				.object({
					title: z.string().trim().max(120).optional(),
					description: z.string().trim().max(320).optional(),
					image: z.string().trim().max(500).optional(),
					disallowAiTraining: z.boolean().optional(),
					noindex: z.boolean().optional()
				})
				.optional(),
			settings: z
				.object({
					tagline: z.string().trim().max(160).optional(),
					language: siteLangSchema.optional(),
					translationEnabled: z.boolean().optional(),
					languages: z.array(siteLangSchema).max(26).optional(),
					autoDetectLanguage: z.boolean().optional(),
					postsPerPage: z.number().int().min(1).max(50).optional(),
					inquiryEmail: z.string().trim().max(160).optional(),
					comments: z.boolean().optional(),
					logo: z.string().trim().max(500).optional(),
					footerWordmark: z.boolean().optional()
				})
				.optional(),
			extensions: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
			approval_id: approvalIdSchema
		}),
		annotations: LIVE_WRITE
	},
	async (caller, input) => {
		const { site } = await requireSiteAccess(eventOf(caller), input.site_id, 'admin');
		const changed: string[] = [];

		let nextExtensions: ExtensionId[] | undefined;
		if (input.extensions !== undefined) {
			const invalid = input.extensions.filter((id) => !isExtensionId(id));
			if (invalid.length > 0) {
				return failure(`Unknown built-in extension(s): ${invalid.join(', ')}. Call site_settings_get to see available_extensions.`);
			}
			nextExtensions = [...new Set(input.extensions)] as ExtensionId[];
			changed.push(`extensions=[${nextExtensions.join(', ')}]`);
		}

		if (input.name !== undefined) changed.push(`name="${input.name}"`);
		if (input.favicon_url !== undefined) changed.push('favicon_url');
		if (input.seo_defaults !== undefined) changed.push('seo_defaults');
		if (input.settings !== undefined) changed.push(`settings(${Object.keys(input.settings).join(', ')})`);

		if (changed.length === 0) return failure('Nothing to update: provide at least one setting field.');

		const summary = `Update general settings of "${site.name}": ${changed.join(', ')}. Changes take effect immediately on the public site.`;
		const request = {
			site_id: site.id,
			name: input.name,
			favicon_url: input.favicon_url,
			seo_defaults: input.seo_defaults,
			settings: input.settings,
			extensions: nextExtensions
		};
		const pending = await awaitingApproval(caller, {
			tool: 'site_settings_update',
			siteId: site.id,
			request,
			approvalId: input.approval_id,
			summary,
			details: { kind: 'site_settings_update', summary }
		});
		if (pending) return pending;

		const nextSeo: SEODefaults | undefined = input.seo_defaults
			? { ...site.seo_defaults, ...input.seo_defaults }
			: undefined;
		const nextSettings: SiteSettings | undefined = input.settings
			? {
					...site.settings,
					...input.settings,
					...(input.settings.languages
						? {
								languages: [...new Set(input.settings.languages)].filter(
									(lang) => lang !== (input.settings?.language ?? site.settings.language ?? 'fr')
								)
							}
						: {})
				}
			: undefined;

		const updated = await getServerDb().updateSite(site.id, {
			...(input.name !== undefined ? { name: input.name } : {}),
			...(input.favicon_url !== undefined ? { favicon_url: input.favicon_url ?? '' } : {}),
			...(nextSeo !== undefined ? { seo_defaults: nextSeo } : {}),
			...(nextSettings !== undefined ? { settings: nextSettings } : {}),
			...(nextExtensions !== undefined ? { extensions: nextExtensions } : {})
		});

		return liveWriteDone(
			caller,
			{ tool: 'site_settings_update', siteId: site.id, summary },
			{
				conclusion: `General settings of "${updated.name}" updated.`,
				name: updated.name,
				seo_defaults: updated.seo_defaults,
				settings: updated.settings,
				extensions: updated.extensions
			}
		);
	}
);

const menuDelete = defineTool(
	{
		name: 'menu_delete',
		title: 'Delete a menu',
		description:
			'Permanently deletes a menu of the site (identified by slug from menus_list). Needs editor role and user approval.',
		inputSchema: z.object({
			site_id: z.string().describe('Site id from site_overview.'),
			slug: z.string().trim().min(1).max(60).describe('Menu slug from menus_list.'),
			approval_id: approvalIdSchema
		}),
		annotations: { ...LIVE_WRITE, destructiveHint: true }
	},
	async (caller, input) => {
		const { site } = await requireSiteAccess(eventOf(caller), input.site_id, 'editor');
		const db = getServerDb();
		const menu = await db.getMenuBySlug(site.id, input.slug);
		if (!menu) return failure(`No menu with slug "${input.slug}" on this site.`);

		const summary = `Permanently delete the menu "${menu.name}" (${menu.slug}) on "${site.name}".`;
		const pending = await awaitingApproval(caller, {
			tool: 'menu_delete',
			siteId: site.id,
			request: { site_id: site.id, menu_id: menu.id, slug: menu.slug },
			approvalId: input.approval_id,
			summary,
			details: { kind: 'menu_delete', slug: menu.slug, name: menu.name }
		});
		if (pending) return pending;

		await db.deleteMenu(menu.id);
		return liveWriteDone(
			caller,
			{ tool: 'menu_delete', siteId: site.id, summary },
			{ conclusion: `Menu "${menu.name}" (${menu.slug}) deleted.` }
		);
	}
);

export const siteTools = [
	menusList,
	menuSave,
	menuDelete,
	stylesGet,
	stylesUpdate,
	siteSettingsGet,
	siteSettingsUpdate,
	siteSettingsPublish,
	blocksCatalog,
	templatePartGet,
	templatePartSave,
	templatePartPublish
];
