import type { Page } from '#lib/types/page.js';
import { previewUrl } from '#lib/server/cms/pages.js';

export function withPreview<T extends { site_id?: string; slug?: string }>(
  entity: T,
  siteSlug: string | null | undefined,
  origin: string
) {
  const preview_url =
    siteSlug && entity.slug !== undefined
      ? previewUrl(siteSlug, entity.slug as string, origin)
      : null;
  return { ...entity, preview_url };
}

export function pageMutationResult(page: Page, siteSlug: string | null | undefined, origin: string) {
  return {
    page,
    preview_url: siteSlug ? previewUrl(siteSlug, page.slug, origin) : null
  };
}
