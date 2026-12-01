/**
 * LIGHTFRAME — Lecture d'un site public à reprendre dans le CMS.
 *
 * Une page HTML, quelle que soit la technologie qui l'a produite, est ramenée à son contenu dans
 * l'ordre de lecture : titres, textes (liens gardés), listes, citations, images, vidéos, et à côté
 * le menu, le logo, les liens et le texte du pied de page. C'est ce plan qu'un assistant relit pour
 * rebâtir la page avec les blocs du CMS. Aucun script n'est exécuté : une page qui ne contient son
 * texte qu'après exécution de JavaScript rend un plan vide, et le dit.
 */
import { Parser } from 'htmlparser2';

export type OutlineItem =
	| { kind: 'heading'; level: number; text: string; link?: string }
	| { kind: 'text'; text: string }
	| { kind: 'quote'; text: string }
	| { kind: 'list'; items: string[] }
	| { kind: 'image'; url: string; alt: string; width?: number; height?: number; link?: string }
	| { kind: 'button'; text: string; url?: string }
	| { kind: 'video'; url: string }
	| { kind: 'form' };

export interface OutlineLink {
	text: string;
	url: string;
}

export interface PageOutline {
	url: string;
	title: string;
	description: string;
	lang: string;
	/** Image de partage annoncée par la page (og:image), souvent sa meilleure illustration. */
	shareImage: string;
	logo: string;
	menu: OutlineLink[];
	footerLinks: OutlineLink[];
	/** Lignes de texte du pied de page : adresse, téléphone, horaires. */
	footerText: string[];
	content: OutlineItem[];
	/** Toutes les adresses http(s) citées par la page, pour trouver les autres pages du site. */
	links: string[];
	/** Le plan a été coupé : la page dépasse ce qu'un assistant relit d'un coup. */
	truncated: boolean;
}

const MAX_ITEMS = 400;
const MAX_TEXT = 2000;
const MAX_TOTAL_CHARS = 60_000;
const MAX_LINKS = 60;
const MAX_LIST_ITEMS = 100;
const MAX_FOOTER_LINES = 30;
const MAX_PAGE_LINKS = 2000;
const MAX_SITEMAP_URLS = 5000;
/** En dessous, une image est un pictogramme ou un pixel de mesure, pas un contenu. */
const MIN_IMAGE_EDGE = 32;

const SKIPPED = new Set(['script', 'style', 'noscript', 'svg', 'template', 'select', 'button', 'dialog']);
const BLOCKS = new Set([
	'p', 'div', 'section', 'article', 'main', 'aside', 'header', 'footer', 'nav', 'ul', 'ol', 'li', 'dl', 'dt', 'dd',
	'table', 'thead', 'tbody', 'tr', 'figure', 'figcaption', 'blockquote', 'pre', 'address', 'details', 'summary',
	'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'hr', 'body'
]);
const SECTIONS = new Set(['main', 'section', 'article']);
const IMAGE_SOURCES = ['src', 'data-src', 'data-lazy-src', 'data-original'] as const;
const VIDEO_HOSTS = /(^|\.)(youtube\.com|youtube-nocookie\.com|youtu\.be|vimeo\.com|dailymotion\.com)$/;
const FILE_LINK = /\.(?:jpe?g|png|gif|webp|avif|svg|pdf|zip|mp4|mov|webm|mp3|docx?|xlsx?|css|js|xml|json|ico)$/i;
/** Classes qui donnent à un lien l'allure d'un bouton. `btn-link` et `button-group` n'en sont pas. */
const BUTTON_TOKEN = /^(?:btn|button|cta|wp-block-button__link|wp-element-button|btn-(?!link$|group$)[\w-]{1,30}|button-(?:primary|secondary|outline|cta)|[\w-]{1,30}-(?:btn|cta))$/i;
/**
 * Miette d'une ligne : un lien seul, ou un mot de liaison de quelques lettres (« par », « — »).
 * Une suite de miettes (date, auteur, rubrique d'un article) se lit comme une seule ligne.
 */
const CRUMB_LINK = /^\[[^\]]{1,80}\]\([^)]{0,2100}\)$/;
const CRUMB_WORD = 4;
const CRUMB_LINE = 120;
const HIDDEN_STYLE = /display\s*:\s*none|visibility\s*:\s*hidden/i;

const collapse = (value: string) => value.replace(/\s+/g, ' ').trim();

function absoluteUrl(raw: string | undefined, base: string): string {
	const value = raw?.trim();
	if (!value || /^(?:data|javascript|blob|about):/i.test(value)) return '';
	if (!URL.canParse(value, base)) return '';
	const url = new URL(value, base);
	return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : '';
}

/** Cible d'un lien : une page, une adresse e-mail ou un numéro de téléphone. */
function linkTarget(raw: string | undefined, base: string): string {
	const value = raw?.trim() ?? '';
	if (/^(?:mailto|tel):[^\s]{3,200}$/i.test(value)) return value;
	return absoluteUrl(value, base);
}

/**
 * Plus grande image annoncée par `srcset` (largeurs `w` ou densités `x`), sinon ''. Une adresse
 * peut contenir des virgules : un candidat finit à son descripteur, pas à la première virgule.
 */
function largestOfSrcset(srcset: string | undefined): string {
	if (!srcset) return '';
	// Un attribut démesuré n'est pas une liste d'images : seul son début est lu.
	srcset = srcset.slice(0, 8000);
	let best = '';
	let bestSize = -1;
	for (const match of srcset.matchAll(/(\S+)\s+(\d+(?:\.\d+)?)[wx]\s*(?:,|$)/g)) {
		const size = Number.parseFloat(match[2]);
		if (size > bestSize) {
			best = match[1].replace(/^,+/, '');
			bestSize = size;
		}
	}
	return best || (srcset.trim().split(/\s+/)[0] ?? '');
}

/** Dimension en pixels d'un attribut ; un pourcentage ou une valeur illisible ne dit rien. */
function edge(value: string | undefined): number | undefined {
	if (!value || !/^\s*\d+(?:px)?\s*$/i.test(value)) return undefined;
	const size = Number.parseInt(value, 10);
	return size > 0 ? size : undefined;
}

function isHidden(attributes: Record<string, string>): boolean {
	return attributes.hidden !== undefined || attributes['aria-hidden'] === 'true' || HIDDEN_STYLE.test(attributes.style ?? '');
}

interface OpenLink {
	href: string;
	/** Début du libellé dans le texte en cours. */
	at: number;
	/** Où le lien se range : dans le contenu, dans le menu, ou dans le pied de page. */
	place: 'content' | 'menu' | 'footer';
	label: string;
}

/** Plan d'une page HTML. `pageUrl` sert à rendre absolues les adresses relatives. */
export function outlinePage(html: string, pageUrl: string): PageOutline {
	const outline: PageOutline = {
		url: pageUrl,
		title: '',
		description: '',
		lang: '',
		shareImage: '',
		logo: '',
		menu: [],
		footerLinks: [],
		footerText: [],
		content: [],
		links: [],
		truncated: false
	};
	/** Contenu de `<main>` s'il existe, sinon tout ce qui n'est ni menu, ni bandeau, ni pied de page. */
	const inMain: OutlineItem[] = [];
	const elsewhere: OutlineItem[] = [];
	const pageLinks = new Set<string>();
	let base = pageUrl;
	let ogTitle = '';
	let skipDepth = 0;
	let inTitle = false;
	const depth = { main: 0, section: 0, header: 0, nav: 0, footer: 0, quote: 0, list: 0, form: 0, video: 0 };
	/** Un `<header>` ou un `<footer>` posé dans une section est du contenu, pas le bandeau du site. */
	const bannerStack: boolean[] = [];
	let buffer = '';
	let heading = 0;
	let headingLink = '';
	let listItems: string[] = [];
	/** La liste en cours porte des titres ou des images (cartes) : ses textes restent à leur place. */
	let richList = false;
	let videoEmitted = false;
	let link: OpenLink | null = null;
	/** Lien en forme de bouton ouvert, avec ou sans adresse, et le dernier refermé. */
	let openButton: { at: number; href: string } | null = null;
	let closedButton: { label: string; href: string } | null = null;
	let chars = 0;

	/** Longueur d'un texte tel qu'il se lit, adresses des liens exclues. */
	const shown = (text: string) => text.replace(/\]\([^)]{0,2100}\)/g, ']').length;
	const isCrumb = (text: string) => CRUMB_LINK.test(text) || text.length <= CRUMB_WORD;
	/** Dernier élément posé, s'il n'est fait que de miettes : la miette suivante s'y ajoute. */
	let crumbLine: OutlineItem | null = null;
	const isButtonClass = (value: string | undefined) => Boolean(value) && value!.length <= 400 && value!.split(/\s+/).some((token) => BUTTON_TOKEN.test(token));

	const inBanner = () => depth.main === 0 && (depth.header > 0 || depth.nav > 0 || depth.footer > 0);
	const inSiteFooter = () => depth.main === 0 && depth.footer > 0 && depth.nav === 0;

	function push(item: OutlineItem) {
		// Hors de `<main>`, le bandeau, le menu et le pied de page ne sont pas du contenu, sauf le titre principal.
		if (inBanner() && !(item.kind === 'heading' && item.level === 1 && depth.nav === 0)) return;
		const list = depth.main > 0 ? inMain : elsewhere;
		if (list.length >= MAX_ITEMS || chars >= MAX_TOTAL_CHARS) {
			outline.truncated = true;
			return;
		}
		// Miettes d'une même ligne (« 14 août », « par », « Untel », « dans », « Rubrique ») : recollées.
		// Deux textes ordinaires, même courts, restent à part : un prix, une carte, une adresse.
		const crumb = item.kind === 'text' && isCrumb(item.text);
		const last = list.at(-1);
		if (crumb && item.kind === 'text' && last !== undefined && last === crumbLine && last.kind === 'text' && shown(last.text) <= CRUMB_LINE) {
			chars += item.text.length + 1;
			last.text = `${last.text} ${item.text}`;
			return;
		}
		chars += 'text' in item ? item.text.length : 'items' in item ? item.items.join('').length : 80;
		list.push(item);
		crumbLine = crumb ? item : null;
	}

	function closeList() {
		if (listItems.length > 0) push({ kind: 'list', items: listItems });
		listItems = [];
	}

	/** Titre, image ou vidéo : la liste en cours se ferme d'abord, pour garder l'ordre de lecture. */
	function pushBlock(item: OutlineItem) {
		if (depth.list > 0) {
			closeList();
			richList = true;
		}
		push(item);
	}

	/** Range le libellé du lien ouvert accumulé jusqu'ici ; le lien reste ouvert pour la suite. */
	function settleLink() {
		if (!link) return;
		const label = collapse(buffer.slice(link.at)).replace(/[[\]]/g, '');
		if (label) {
			link.label = collapse(`${link.label} ${label}`);
			if (link.place === 'content') {
				if (heading > 0) headingLink = link.href;
				else buffer = `${buffer.slice(0, link.at)}[${label}](${link.href})`;
			}
		}
		link.at = buffer.length;
	}

	function flush() {
		settleLink();
		// Cellules d'un tableau : jointes par une barre, sans barre en fin de ligne.
		const text = collapse(buffer).replace(/(?:\s*\|)+$/, '').slice(0, MAX_TEXT);
		buffer = '';
		if (link) link.at = 0;
		// Un bloc s'ouvre ou se ferme dans le lien : c'est une carte cliquable, pas un bouton.
		openButton = null;
		const button = closedButton;
		closedButton = null;
		if (!text) return;
		// Un lien en forme de bouton, seul dans son bloc, est un bouton : avec son adresse s'il en a une.
		if (button && heading === 0 && depth.list === 0 && (text === button.label || text === `[${button.label}](${button.href})`)) {
			pushBlock({ kind: 'button', text: button.label, ...(button.href ? { url: button.href } : {}) });
			return;
		}
		if (heading > 0) {
			pushBlock({ kind: 'heading', level: heading, text, ...(headingLink ? { link: headingLink } : {}) });
			headingLink = '';
		} else if (inSiteFooter()) {
			if (outline.footerText.length < MAX_FOOTER_LINES) outline.footerText.push(text.slice(0, 300));
		} else if (depth.list > 0 && !richList) {
			if (listItems.length >= MAX_LIST_ITEMS) closeList();
			listItems.push(text);
		} else if (depth.quote > 0) push({ kind: 'quote', text });
		else push({ kind: 'text', text });
	}

	function addLink(list: OutlineLink[], text: string, url: string) {
		if (list.length < MAX_LINKS && !list.some((known) => known.url === url && known.text === text)) list.push({ text, url });
	}

	const parser = new Parser(
		{
			onopentag(name, attributes) {
				if (skipDepth > 0) {
					skipDepth += 1;
					return;
				}
				// Un bouton dans un lien porte son libellé ; ailleurs, c'est une commande de la page.
				if ((SKIPPED.has(name) && !(name === 'button' && link)) || isHidden(attributes)) {
					skipDepth = 1;
					return;
				}
				if (name === 'html') outline.lang = (attributes.lang ?? '').trim().slice(0, 16);
				else if (name === 'base') base = absoluteUrl(attributes.href, pageUrl) || pageUrl;
				else if (name === 'title') inTitle = true;
				else if (name === 'meta') {
					const key = (attributes.name ?? attributes.property ?? '').toLowerCase();
					const value = collapse(attributes.content ?? '');
					if (key === 'description' || (key === 'og:description' && !outline.description)) outline.description = value.slice(0, 500);
					else if (key === 'og:image') outline.shareImage = absoluteUrl(value, base);
					else if (key === 'og:title') ogTitle = value.slice(0, 300);
				}
				if (BLOCKS.has(name)) flush();
				if (SECTIONS.has(name)) depth.section += 1;
				if (name === 'main') depth.main += 1;
				else if (name === 'header' || name === 'footer') {
					const banner = depth.section === 0;
					bannerStack.push(banner);
					if (banner) depth[name] += 1;
				} else if (name === 'nav') depth.nav += 1;
				else if (name === 'blockquote') depth.quote += 1;
				else if (name === 'ul' || name === 'ol') depth.list += 1;
				else if (name === 'form') {
					if (depth.form === 0) push({ kind: 'form' });
					depth.form += 1;
				} else if (/^h[1-6]$/.test(name)) heading = Number(name[1]);
				else if (name === 'br') buffer += ' ';
				else if (name === 'a') {
					settleLink();
					const href = linkTarget(attributes.href, base);
					if (href.startsWith('http') && pageLinks.size < MAX_PAGE_LINKS) pageLinks.add(href);
					const place = depth.main === 0 && (depth.nav > 0 || depth.header > 0) ? 'menu' : inSiteFooter() ? 'footer' : 'content';
					link = href ? { href, at: buffer.length, place, label: '' } : null;
					openButton = place === 'content' && isButtonClass(attributes.class) ? { at: buffer.length, href } : null;
				} else if (name === 'img') {
					const candidates = [largestOfSrcset(attributes.srcset), largestOfSrcset(attributes['data-srcset']), ...IMAGE_SOURCES.map((key) => attributes[key])];
					let url = '';
					for (const candidate of candidates) {
						url = absoluteUrl(candidate, base);
						if (url) break;
					}
					const width = edge(attributes.width);
					const height = edge(attributes.height);
					if (!url || (width !== undefined && width < MIN_IMAGE_EDGE) || (height !== undefined && height < MIN_IMAGE_EDGE)) return;
					if (depth.main === 0 && (depth.header > 0 || depth.nav > 0)) {
						if (!outline.logo) outline.logo = url;
						return;
					}
					flush();
					pushBlock({
						kind: 'image',
						url,
						alt: collapse(attributes.alt ?? '').slice(0, 300),
						...(width ? { width } : {}),
						...(height ? { height } : {}),
						...(link?.place === 'content' ? { link: link.href } : {})
					});
				} else if (name === 'video' || name === 'source' || name === 'iframe') {
					if (name === 'video') {
						depth.video += 1;
						videoEmitted = false;
					}
					const url = absoluteUrl(attributes.src, base);
					if (!url) return;
					// Un lecteur déclare souvent le même film en plusieurs formats : un seul est gardé.
					const isVideoFile = name === 'video' || (name === 'source' && depth.video > 0 && !videoEmitted);
					if (isVideoFile || (name === 'iframe' && VIDEO_HOSTS.test(new URL(url).hostname))) {
						flush();
						pushBlock({ kind: 'video', url });
						if (name !== 'iframe') videoEmitted = true;
					}
				}
			},
			ontext(text) {
				if (skipDepth > 0) return;
				if (inTitle) outline.title = collapse(outline.title + text).slice(0, 300);
				else buffer += text;
			},
			onclosetag(name) {
				if (skipDepth > 0) {
					skipDepth -= 1;
					return;
				}
				if (name === 'title') inTitle = false;
				else if (name === 'td' || name === 'th') buffer += ' | ';
				if (name === 'a' && openButton) {
					const label = collapse(buffer.slice(openButton.at)).replace(/[[\]]/g, '');
					closedButton = label ? { label, href: openButton.href } : null;
					openButton = null;
				}
				if (name === 'a' && link) {
					settleLink();
					if (link.label && link.place !== 'content') {
						addLink(link.place === 'menu' ? outline.menu : outline.footerLinks, link.label.slice(0, 120), link.href);
					}
					link = null;
				}
				if (BLOCKS.has(name)) flush();
				if (SECTIONS.has(name)) depth.section = Math.max(0, depth.section - 1);
				if (/^h[1-6]$/.test(name)) heading = 0;
				else if (name === 'main') depth.main = Math.max(0, depth.main - 1);
				else if (name === 'header' || name === 'footer') {
					if (bannerStack.pop()) depth[name] = Math.max(0, depth[name] - 1);
				} else if (name === 'nav') depth.nav = Math.max(0, depth.nav - 1);
				else if (name === 'blockquote') depth.quote = Math.max(0, depth.quote - 1);
				else if (name === 'form') depth.form = Math.max(0, depth.form - 1);
				else if (name === 'video') depth.video = Math.max(0, depth.video - 1);
				else if (name === 'ul' || name === 'ol') {
					depth.list = Math.max(0, depth.list - 1);
					if (depth.list === 0) {
						closeList();
						richList = false;
					}
				}
			}
		},
		{ decodeEntities: true, lowerCaseTags: true, lowerCaseAttributeNames: true }
	);
	parser.write(html);
	parser.end();
	flush();
	closeList();

	outline.title ||= ogTitle;
	outline.content = inMain.length > 0 ? inMain : elsewhere;
	outline.links = [...pageLinks];
	return outline;
}

/** Adresses d'un plan de site XML, et s'il s'agit d'un index qui renvoie à d'autres plans. */
export function parseSitemap(xml: string): { index: boolean; urls: string[] } {
	const urls: string[] = [];
	// Lecture par repères, sans expression régulière : le temps reste proportionnel à la taille du
	// fichier, même s'il est fabriqué pour ralentir sa lecture.
	const lower = xml.toLowerCase();
	let at = 0;
	while (urls.length < MAX_SITEMAP_URLS) {
		const open = lower.indexOf('<loc>', at);
		if (open < 0) break;
		const close = lower.indexOf('</loc>', open + 5);
		if (close < 0) break;
		const address = xml
			.slice(open + 5, close)
			.replace('<![CDATA[', '')
			.replace(']]>', '')
			.trim()
			.replaceAll('&amp;', '&');
		if (address && !/[\s<>]/.test(address)) urls.push(address);
		at = close + 6;
	}
	return { index: lower.includes('<sitemapindex'), urls };
}

/** Adresses de plans de site annoncées par un fichier robots.txt. */
export function sitemapsOfRobots(robots: string): string[] {
	return [...robots.matchAll(/^[ \t]*sitemap[ \t]*:[ \t]*(\S+)/gim)].map((match) => match[1]);
}

/**
 * Adresses du site lu, une fois chacune : même nom (avec ou sans `www`), passées en HTTPS, sans
 * ancre. La première adresse vue d'une page est gardée.
 */
export function sameSiteUrls(addresses: Iterable<string>, siteUrl: string, max: number): string[] {
	const host = new URL(siteUrl).hostname.replace(/^www\./, '');
	const kept = new Map<string, string>();
	for (const address of addresses) {
		if (kept.size >= max) break;
		if (!URL.canParse(address)) continue;
		const url = new URL(address);
		if (url.hostname.replace(/^www\./, '') !== host || (url.protocol !== 'https:' && url.protocol !== 'http:')) continue;
		url.protocol = 'https:';
		url.hash = '';
		const key = `${url.pathname.replace(/\/$/, '')}${url.search}`;
		if (!kept.has(key)) kept.set(key, url.href);
	}
	return [...kept.values()];
}

/** Pages du site lu : ses adresses sans les fichiers (images, documents, feuilles de style), triées. */
export function pagesOfSite(addresses: Iterable<string>, siteUrl: string, max: number): string[] {
	const pages: string[] = [];
	for (const address of addresses) {
		if (URL.canParse(address) && !FILE_LINK.test(new URL(address).pathname)) pages.push(address);
	}
	return sameSiteUrls(pages, siteUrl, Number.MAX_SAFE_INTEGER)
		.sort((a, b) => a.length - b.length || a.localeCompare(b))
		.slice(0, max);
}

/**
 * Texte d'une page téléchargée. L'encodage est celui de l'en-tête, sinon celui que la page annonce
 * dans ses premières lignes, sinon UTF-8.
 */
export function decodeHtml(bytes: Uint8Array, contentType: string | null): string {
	const announced =
		/charset\s*=\s*["']?([\w-]+)/i.exec(contentType ?? '')?.[1] ??
		/<meta[^>]+charset\s*=\s*["']?([\w-]+)/i.exec(new TextDecoder('latin1').decode(bytes.subarray(0, 2048)))?.[1];
	if (announced) {
		try {
			return new TextDecoder(announced).decode(bytes);
		} catch (cause) {
			// Encodage inconnu de la plateforme : on lit en UTF-8, comme un navigateur le ferait à défaut.
			if (!(cause instanceof RangeError)) throw cause;
		}
	}
	return new TextDecoder().decode(bytes);
}
