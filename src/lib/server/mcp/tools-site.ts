/**
 * LIGHTFRAME — Outils MCP : menus, apparence du site, mise en ligne des réglages, catalogue de blocs.
 */
import * as z from 'zod';
import { getServerD1, getServerDb } from '#lib/db/server.js';
import { requestTranslation } from '#lib/server/content-i18n/context.js';
import { requireSiteAccess } from '#lib/server/site-access.js';
import type { MenuItem } from '#lib/types/content.js';
import type { GlobalStyles } from '#lib/types/site.js';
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
			motion: styles.motion ?? 'none'
		});
	}
);

const stylesUpdate = defineTool(
	{
		name: 'styles_update',
		title: 'Change the look of the site',
		description:
			'Changes colours, fonts, corner radius or scroll animations of the whole site, as a DRAFT: visitors see nothing until site_settings_publish. Only the fields given are changed. Pass the version returned by styles_get so you never overwrite someone else\'s edits. Needs the admin role.',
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
			motion: z.enum(['none', 'reveal']).optional().describe('"reveal" fades blocks in while scrolling.')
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

export const siteTools = [menusList, menuSave, stylesGet, stylesUpdate, siteSettingsPublish, blocksCatalog];
