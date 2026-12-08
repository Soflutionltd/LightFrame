/**
 * LIGHTFRAME - Audit SEO : nom de chaque règle et de chaque contrôle de site, dans la langue de
 * l'administration. Un `Record` complet : une règle ajoutée au moteur sans libellé ne compile pas.
 */
import { m } from '#lib/paraglide/messages.js';
import type { PageSeoRuleId, SiteCheckId } from '#lib/types/seo-audit.js';

export const SEO_RULE_LABELS: Record<PageSeoRuleId, () => string> = {
	noindex: m.seo_rule_noindex,
	'robots-blocked': m.seo_rule_robots_blocked,
	'canonical-missing': m.seo_rule_canonical_missing,
	'canonical-multiple': m.seo_rule_canonical_multiple,
	'canonical-relative': m.seo_rule_canonical_relative,
	'canonical-other-domain': m.seo_rule_canonical_other_domain,
	'canonical-noindex-target': m.seo_rule_canonical_noindex_target,
	'sitemap-not-indexable': m.seo_rule_sitemap_not_indexable,
	'sitemap-missing': m.seo_rule_sitemap_missing,
	'title-missing': m.seo_rule_title_missing,
	'title-short': m.seo_rule_title_short,
	'title-long': m.seo_rule_title_long,
	'title-duplicate': m.seo_rule_title_duplicate,
	'description-missing': m.seo_rule_description_missing,
	'description-short': m.seo_rule_description_short,
	'description-long': m.seo_rule_description_long,
	'description-duplicate': m.seo_rule_description_duplicate,
	'h1-missing': m.seo_rule_h1_missing,
	'h1-multiple': m.seo_rule_h1_multiple,
	'heading-skip': m.seo_rule_heading_skip,
	'lang-missing': m.seo_rule_lang_missing,
	'viewport-missing': m.seo_rule_viewport_missing,
	'og-image-missing': m.seo_rule_og_image_missing,
	'og-image-relative': m.seo_rule_og_image_relative,
	'og-title-missing': m.seo_rule_og_title_missing,
	'og-description-missing': m.seo_rule_og_description_missing,
	'thin-content': m.seo_rule_thin_content,
	'image-alt-missing': m.seo_rule_image_alt_missing,
	'link-broken': m.seo_rule_link_broken,
	'link-external-broken': m.seo_rule_link_external_broken,
	'link-empty-text': m.seo_rule_link_empty_text,
	'link-generic-text': m.seo_rule_link_generic_text,
	'link-insecure': m.seo_rule_link_insecure,
	'orphan-page': m.seo_rule_orphan_page,
	'hreflang-invalid': m.seo_rule_hreflang_invalid,
	'hreflang-no-self': m.seo_rule_hreflang_no_self,
	'hreflang-no-return': m.seo_rule_hreflang_no_return,
	'hreflang-no-x-default': m.seo_rule_hreflang_no_x_default,
	'hreflang-duplicate': m.seo_rule_hreflang_duplicate,
	'hreflang-lang-mismatch': m.seo_rule_hreflang_lang_mismatch,
	'jsonld-invalid': m.seo_rule_jsonld_invalid,
	'jsonld-no-type': m.seo_rule_jsonld_no_type,
	'jsonld-missing-property': m.seo_rule_jsonld_missing_property,
	'jsonld-recommended-property': m.seo_rule_jsonld_recommended_property,
	'jsonld-absent': m.seo_rule_jsonld_absent,
	'image-decorative-alt': m.seo_rule_image_decorative_alt,
	'video-autoplay-uncontrolled': m.seo_rule_video_autoplay_uncontrolled
};

export const SITE_CHECK_LABELS: Record<SiteCheckId, () => string> = {
	sitemap: m.seo_site_sitemap,
	'robots-txt': m.seo_site_robots,
	favicon: m.seo_site_favicon,
	'not-found-page': m.seo_site_not_found,
	'share-image': m.seo_site_share_image
};

/** Ce qui ne va pas, quand le contrôle de site échoue. `detail` : code HTTP reçu, s'il y en a un. */
export function siteCheckProblem(id: SiteCheckId, detail: string | null): string {
	switch (id) {
		case 'sitemap':
			return m.seo_site_sitemap_failed({ detail: detail ?? '-' });
		case 'robots-txt':
			return m.seo_site_robots_failed({ detail: detail ?? '-' });
		case 'favicon':
			return m.seo_site_favicon_failed();
		case 'not-found-page':
			return m.seo_site_not_found_failed({ detail: detail ?? '-' });
		case 'share-image':
			return m.seo_site_share_image_failed();
	}
}
