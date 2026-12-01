/**
 * LIGHTFRAME — Titre, description et image annoncés aux moteurs pour une page.
 * Partagé par le rendu public et les aperçus de l'éditeur, qui doivent afficher la même chose.
 */
import type { Page, Site } from '#lib/types/index.js';

type MetaSite = Pick<Site, 'name' | 'seo_defaults'>;
type MetaPage = Pick<Page, 'title' | 'is_homepage' | 'seo'>;

function filled(value: string | null | undefined): string | undefined {
	const trimmed = value?.trim();
	return trimmed ? trimmed : undefined;
}

/** Titre SEO de la page, sinon « Titre de la page — Site » : deux pages n'ont jamais le même titre par défaut. */
export function pageMetaTitle(site: MetaSite, page: MetaPage): string {
	const custom = filled(page.seo?.title);
	if (custom) return custom;
	if (page.is_homepage) return filled(site.seo_defaults?.title) ?? site.name;
	const title = filled(page.title);
	return title ? `${title} — ${site.name}` : site.name;
}

export function pageMetaDescription(site: MetaSite, page: MetaPage): string {
	return filled(page.seo?.description) ?? filled(site.seo_defaults?.description) ?? '';
}

export function pageMetaImage(site: MetaSite, page: MetaPage): string {
	return filled(page.seo?.image) ?? filled(site.seo_defaults?.image) ?? '';
}
