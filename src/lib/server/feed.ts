/**
 * LIGHTFRAME — Flux RSS 2.0 des articles.
 *
 * Servi à `/feed` dans la langue principale et à `/<langue>/feed` dans chaque langue secondaire :
 * titres, résumés et adresses y sont ceux de la langue du flux.
 */
import { escapeXml } from './seo.js';

/** Articles du flux : les plus récents. */
export const FEED_SIZE = 20;
export const FEED_PATH = '/feed';

export interface FeedItem {
	title: string;
	/** Adresse de l'article, sans l'origine. */
	path: string;
	summary: string;
	category: string;
	dateIso: string;
}

export interface FeedChannel {
	title: string;
	description: string;
	/** Origine publique du site (`https://exemple.fr`). */
	origin: string;
	/** Préfixe de la langue du flux : '' pour la principale, `/en` sinon. */
	prefix: string;
	lang: string;
	items: FeedItem[];
}

/** XML 1.0 refuse les caractères de contrôle : un texte collé depuis un autre logiciel peut en porter. */
function text(value: string): string {
	return escapeXml(value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, ''));
}

function rfc822(iso: string): string | null {
	const time = Date.parse(iso);
	return Number.isNaN(time) ? null : new Date(time).toUTCString();
}

export function buildRss(channel: FeedChannel): string {
	const home = `${channel.origin}${channel.prefix || '/'}`;
	const self = `${channel.origin}${channel.prefix}${FEED_PATH}`;
	const newest = channel.items.map((item) => rfc822(item.dateIso)).find((date) => date !== null);
	const items = channel.items.map((item) => {
		const link = `${channel.origin}${item.path}`;
		const date = rfc822(item.dateIso);
		return [
			'    <item>',
			`      <title>${text(item.title)}</title>`,
			`      <link>${text(link)}</link>`,
			`      <guid isPermaLink="true">${text(link)}</guid>`,
			date ? `      <pubDate>${date}</pubDate>` : '',
			item.category ? `      <category>${text(item.category)}</category>` : '',
			item.summary ? `      <description>${text(item.summary)}</description>` : '',
			'    </item>'
		]
			.filter(Boolean)
			.join('\n');
	});
	return [
		'<?xml version="1.0" encoding="UTF-8"?>',
		'<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">',
		'  <channel>',
		`    <title>${text(channel.title)}</title>`,
		`    <link>${text(home)}</link>`,
		`    <description>${text(channel.description || channel.title)}</description>`,
		`    <language>${text(channel.lang)}</language>`,
		`    <atom:link href="${text(self)}" rel="self" type="application/rss+xml"/>`,
		newest ? `    <lastBuildDate>${newest}</lastBuildDate>` : '',
		...items,
		'  </channel>',
		'</rss>',
		''
	]
		.filter((line) => line !== '')
		.join('\n')
		.concat('\n');
}
