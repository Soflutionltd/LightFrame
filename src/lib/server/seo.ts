/**
 * LIGHTFRAME — SEO technique : robots.txt et sitemap.xml.
 *
 * La liste des robots d'entraînement et la directive `Content-Signal`
 * reprennent EmDash (Cloudflare, licence MIT), qui suit le robots.txt géré
 * de Cloudflare.
 */

import type { Page, Site } from '#lib/types/index.js';
import { BLOG_PATH, postUrlPath } from '#lib/utils/blog.js';

export const AI_TRAINING_CRAWLERS = [
	'Amazonbot',
	'Applebot-Extended',
	'Bytespider',
	'CCBot',
	'ClaudeBot',
	'Google-Extended',
	'GPTBot',
	'meta-externalagent'
] as const;

const PRIVATE_PATHS = ['/admin', '/app', '/api/', '/lf-preview/', '/lf-speed/', '/setup'];

/**
 * Adresse provisoire de Cloudflare, jamais l'adresse de production d'un site : indexée, elle
 * ferait doublon avec le vrai domaine.
 */
export function isProvisionalHost(hostname: string): boolean {
	return /\.(workers|pages)\.dev$/i.test(hostname);
}

/** robots.txt d'un site servi à la racine (`site`), ou de l'instance produit (`null`). */
export function buildRobotsTxt(site: Pick<Site, 'seo_defaults'> | null, origin: string): string {
	if (isProvisionalHost(new URL(origin).hostname)) return 'User-agent: *\nDisallow: /\n';
	const disallowAiTraining = site?.seo_defaults?.disallowAiTraining === true;
	const lines = [
		'User-agent: *',
		// Un seul groupe `*` : deux groupes seraient fusionnés par les robots.
		...(disallowAiTraining ? ['Content-Signal: search=yes, ai-train=no'] : []),
		'Allow: /',
		...PRIVATE_PATHS.map((path) => `Disallow: ${path}`)
	];
	if (disallowAiTraining) {
		for (const agent of AI_TRAINING_CRAWLERS) lines.push('', `User-agent: ${agent}`, 'Disallow: /');
	}
	lines.push('', `Sitemap: ${origin}/sitemap.xml`, '');
	return lines.join('\n');
}

export interface SitemapEntry {
	path: string;
	lastmod?: string;
	/** Même contenu dans chaque langue du site (hreflang), langue principale comprise. */
	alternates?: Array<{ lang: string; path: string }>;
}

/** Chemin public d'une page (`''` = accueil), ou `null` si elle n'a rien à faire dans le sitemap. */
export function publicPagePath(page: Pick<Page, 'slug' | 'is_homepage' | 'status' | 'seo'>): string | null {
	if (page.status !== 'published' || page.seo?.noindex) return null;
	if (page.is_homepage) return '/';
	const slug = page.slug.replace(/^\/+|\/+$/g, '');
	// `_templates/…` et autres pages techniques ne sont jamais servies telles quelles.
	if (!slug || slug.split('/').some((segment) => segment.startsWith('_'))) return null;
	return `/${slug}`;
}

export function siteSitemapEntries(
	pages: Array<Pick<Page, 'slug' | 'is_homepage' | 'status' | 'seo' | 'updated_at'>>,
	extensionEntries: SitemapEntry[],
	posts: Array<{ slug: string; updated_at: string }> = []
): SitemapEntry[] {
	const entries: SitemapEntry[] = [];
	const seen = new Set<string>();
	for (const page of pages) {
		const path = publicPagePath(page);
		if (!path || seen.has(path)) continue;
		seen.add(path);
		entries.push({ path, lastmod: page.updated_at });
	}
	for (const entry of extensionEntries) {
		if (seen.has(entry.path)) continue;
		seen.add(entry.path);
		entries.push(entry);
	}
	if (posts.length && !seen.has(BLOG_PATH)) {
		const newest = posts.reduce((latest, post) => (post.updated_at > latest ? post.updated_at : latest), '');
		entries.push({ path: BLOG_PATH, lastmod: newest });
		seen.add(BLOG_PATH);
	}
	for (const post of posts) {
		const path = postUrlPath(post.slug);
		if (seen.has(path)) continue;
		seen.add(path);
		entries.push({ path, lastmod: post.updated_at });
	}
	return entries;
}

export function escapeXml(value: string): string {
	return value
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;')
		.replace(/'/g, '&apos;');
}

export function buildSitemapXml(origin: string, entries: SitemapEntry[]): string {
	const multilingual = entries.some((entry) => (entry.alternates?.length ?? 0) > 1);
	const urls = entries.map((entry) => {
		const lastmod = entry.lastmod ? `<lastmod>${escapeXml(entry.lastmod)}</lastmod>` : '';
		const links = (entry.alternates?.length ?? 0) > 1
			? (entry.alternates ?? []).map((alternate) => `<xhtml:link rel="alternate" hreflang="${escapeXml(alternate.lang)}" href="${escapeXml(origin + alternate.path)}"/>`).join('')
			: '';
		return `  <url><loc>${escapeXml(origin + entry.path)}</loc>${lastmod}${links}</url>`;
	});
	return [
		'<?xml version="1.0" encoding="UTF-8"?>',
		multilingual
			? '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">'
			: '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
		...urls,
		'</urlset>',
		''
	].join('\n');
}