/**
 * LIGHTFRAME — Outil MCP : lecture de l'audit SEO du site entier, le même que l'écran Référencement.
 *
 * L'outil lit ce que la dernière analyse a enregistré ; il ne relit aucune page. Chaque défaut porte
 * sa fiche (pourquoi il compte, comment le corriger), pour que l'assistant corrige avec les outils
 * d'écriture habituels (page_update_settings, page_edit) et l'accord de la personne.
 */
import * as z from 'zod';
import { SEO_GUIDES, type SeoGuide } from 'lightframe-audit';
import { getServerD1, getServerDb } from '#lib/db/server.js';
import { requireSiteAccess } from '#lib/server/site-access.js';
import { SITE_CHECK_LEVELS, seoAuditTargets, siteSeoAudit } from '#lib/server/seo-site-audit.js';
import type { CmsPageRuleId, PageSeoRuleId, SiteCheckId } from '#lib/types/seo-audit.js';
import { READ_ONLY, defineTool, eventOf, failure, offsetSchema, pageOf, success } from './shared.js';

const NO_DATABASE = 'This site has no database: the SEO audit is not available.';

/** Fiches des règles propres au CMS, dans la forme de celles du moteur `lightframe-audit`. */
const CMS_GUIDES: Record<CmsPageRuleId, SeoGuide> = {
	'jsonld-absent': {
		title: 'No structured data',
		why: 'Structured data (JSON-LD) tells search engines what the page is about: an organisation, a person, an article, a product. Without it, the page cannot get rich results.',
		fix: 'Set the nature of the page in its search settings (page_update_settings, seo.schema_type) when it is a person, about or contact page. Other pages get the site-wide data from the site settings.'
	},
	'image-decorative-alt': {
		title: 'Decorative image with alternative text',
		why: 'An image marked as decorative (role "presentation" or "none") is hidden from assistive technologies, yet it carries an alt text: one of the two is wrong, and screen readers may behave unpredictably.',
		fix: 'If the image says something, keep its alt text and remove the decorative role. If it is pure decoration, empty its alt text.'
	},
	'video-autoplay-uncontrolled': {
		title: 'Autoplay video without muted or controls',
		why: 'A video that starts on its own with sound and without controls cannot be stopped by the visitor. Browsers block unmuted autoplay, so the video may not play at all.',
		fix: 'Mute the video (muted) for a background video, or show its controls (controls) so the visitor can pause it.'
	}
};

const SITE_GUIDES: Record<SiteCheckId, SeoGuide> = {
	sitemap: {
		title: 'Sitemap',
		why: 'The sitemap (/sitemap.xml) lists the pages search engines should crawl. Without it, new pages are found later, or not at all.',
		fix: 'LightFrame builds the sitemap from published pages. An empty sitemap usually means the site is set to "noindex" in its SEO settings: ask the owner before changing it.'
	},
	'robots-txt': {
		title: 'robots.txt',
		why: 'robots.txt tells crawlers what they may read and where the sitemap is. When it does not answer, crawlers guess.',
		fix: 'LightFrame serves robots.txt itself: an error here comes from the hosting or the domain. Tell the owner.'
	},
	favicon: {
		title: 'Site icon (favicon)',
		why: 'The icon identifies the site in browser tabs, bookmarks and search results. Without it, a generic icon is shown.',
		fix: 'Ask the owner to add an icon in the site settings. It cannot be set through these tools.'
	},
	'not-found-page': {
		title: '404 page',
		why: 'An address that does not exist must answer with the status 404. Otherwise search engines index an empty page for every mistyped or old address.',
		fix: 'A wrong status comes from the hosting or a catch-all redirect: tell the owner. Use redirects for old addresses rather than answering 200.'
	},
	'share-image': {
		title: 'Site sharing image',
		why: 'The default sharing image is used when a page has none of its own. Without it, links to the site appear on social networks without a picture.',
		fix: 'Ask the owner to add a default sharing image in the site SEO settings. A single page can get its own with page_update_settings (seo.image).'
	}
};

function guideOf(rule: PageSeoRuleId): SeoGuide {
	return rule in CMS_GUIDES ? CMS_GUIDES[rule as CmsPageRuleId] : SEO_GUIDES[rule as keyof typeof SEO_GUIDES];
}

const seoAudit = defineTool(
	{
		name: 'seo_audit',
		title: 'Read the SEO audit of the whole site',
		description:
			'Search engine audit of the whole site, as saved by the last analysis (the "SEO" screen of the administration reads every published page as a visitor would): site-wide checks (sitemap, robots.txt, icon, 404 page, sharing image) and, per page, issues such as missing or duplicate titles and descriptions, several h1, missing canonical address, missing sharing tags or structured data, broken internal links. Each rule comes with why it matters and how to fix it. Pages with issues come first. This tool reads only: fix with page_update_settings (seo.title, seo.description, seo.image) or page_edit, with the user\'s agreement for pages that are online. If analysed_at is old or pages_not_analysed is above 0, ask the user to run the analysis again on the SEO screen.',
		inputSchema: z.object({ site_id: z.string(), offset: offsetSchema }),
		annotations: READ_ONLY
	},
	async (caller, input) => {
		const { site } = await requireSiteAccess(eventOf(caller), input.site_id, 'author');
		const db = getServerD1();
		if (!db) return failure(NO_DATABASE);
		const targets = await seoAuditTargets(getServerDb(), site);
		const audit = await siteSeoAudit({ db, site, targets });
		const withIssues = audit.pages.filter((page) => page.issues.length > 0);
		const { slice, next_offset } = pageOf(withIssues, input.offset);
		const rules = new Set(slice.flatMap((page) => page.issues.map((issue) => issue.rule)));
		const failedChecks = audit.site.filter((check) => check.passed === false);
		const never = audit.siteCheckedAt === null && audit.pages.length === 0;
		return success({
			conclusion: never
				? 'The site has never been analysed: ask the user to run the analysis on the SEO screen of the administration.'
				: `${audit.totals.error} error(s), ${audit.totals.warning} warning(s), ${audit.totals.info} tip(s); ${withIssues.length} of ${audit.pages.length} analysed page(s) have issues${failedChecks.length ? `; ${failedChecks.length} site-wide check(s) failed` : ''}.`,
			analysed_at: audit.siteCheckedAt,
			pages_not_analysed: audit.unscanned,
			site_checks: audit.site.map((check) => ({
				check: check.id,
				passed: check.passed,
				level: SITE_CHECK_LEVELS[check.id],
				detail: check.detail,
				...(check.passed === false ? { guide: SITE_GUIDES[check.id] } : {})
			})),
			pages: slice.map((page) => ({
				path: page.path,
				title: page.label,
				kind: page.kind,
				...(page.kind === 'page' ? { page_id: page.editId } : { artwork_id: page.editId }),
				analysed_at: page.scannedAt,
				issues: page.issues.map((issue) => ({
					rule: issue.rule,
					level: issue.level,
					count: issue.count,
					...(issue.total !== undefined ? { total: issue.total } : {}),
					items: issue.items,
					...(issue.fix ? { fixable_field: `seo.${issue.fix}` } : {})
				}))
			})),
			guides: Object.fromEntries([...rules].map((rule) => [rule, guideOf(rule)])),
			next_offset
		});
	}
);

export const seoTools = [seoAudit];
