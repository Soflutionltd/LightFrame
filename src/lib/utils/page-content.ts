/**
 * Helpers purs page content (safe client + server).
 */

import type { Page, PageContent } from '#lib/types/page.js';

/** Contenu servi au public (live), jamais le brouillon non publié. */
export function publicPageContent(page: Page): PageContent {
  if (page.status === 'published' && page.published_content) {
    return page.published_content;
  }
  // Fallback legacy : pages publiées avant migration published_content
  if (page.status === 'published') return page.content;
  return { blocks: [] };
}
