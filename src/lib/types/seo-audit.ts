/**
 * LIGHTFRAME - Audit SEO du site entier : types partagés par le serveur, l'écran et l'outil MCP.
 *
 * Les règles de page et de site viennent du moteur ouvert `lightframe-audit`. Le CMS y ajoute ce
 * que seul lui sait juger : les contrôles qui valent pour tout le site (plan du site, robots.txt,
 * favicon, page 404, image de partage) et trois règles de page encore absentes du moteur.
 */
import type { SeoLevel, SeoRuleId, SeoSiteFacts } from 'lightframe-audit';

/** Règles de page propres au CMS, en attendant leur report dans `lightframe-audit`. */
export const CMS_PAGE_RULE_IDS = ['jsonld-absent', 'image-decorative-alt', 'video-autoplay-uncontrolled'] as const;
export type CmsPageRuleId = (typeof CMS_PAGE_RULE_IDS)[number];

/** Contrôles qui valent pour tout le site. */
export const SITE_CHECK_IDS = ['sitemap', 'robots-txt', 'favicon', 'not-found-page', 'share-image'] as const;
export type SiteCheckId = (typeof SITE_CHECK_IDS)[number];

export type PageSeoRuleId = SeoRuleId | CmsPageRuleId;

/** Un défaut de page : le code de la règle et ses preuves, jamais une phrase. */
export type PageSeoIssue = {
	rule: PageSeoRuleId;
	count: number | null;
	total?: number;
	items: string[];
};

/** Ce que l'analyse d'une page garde pour l'audit SEO (colonne `speed_scans.seo`). */
export type PageSeoScan = {
	facts: SeoSiteFacts;
	/** Défauts relevés dans la page seule. */
	issues: PageSeoIssue[];
	/** La page déclare une icône (`<link rel="icon">`). */
	hasIcon: boolean;
	/** Chemins internes vérifiés introuvables ; `null` si les liens n'ont pas été vérifiés. */
	brokenLinks: string[] | null;
};

/** Résultat d'un contrôle de site ; `passed` vaut `null` quand il n'a pas pu être fait. */
export type SiteCheck = {
	id: SiteCheckId;
	passed: boolean | null;
	/** Preuve courte : code HTTP reçu, adresse lue. */
	detail: string | null;
};

/** Champ qu'un clic sur « Corriger » modifie, seul. */
export type SeoFixField = 'title' | 'description';

export type SeoAuditIssue = PageSeoIssue & { level: SeoLevel; fix: SeoFixField | null };

export type SeoAuditPage = {
	path: string;
	label: string;
	kind: 'page' | 'artwork';
	editId: string;
	scannedAt: string | null;
	issues: SeoAuditIssue[];
	/** Valeurs SEO enregistrées de la page (pages seulement), pour préremplir une correction. */
	seo: { title: string; description: string } | null;
};

export type SiteSeoAudit = {
	site: SiteCheck[];
	/** Date des contrôles de site ; `null` tant que le site n'a jamais été analysé. */
	siteCheckedAt: string | null;
	pages: SeoAuditPage[];
	/** Pages publiées sans analyse SEO enregistrée. */
	unscanned: number;
	totals: Record<SeoLevel, number>;
};
