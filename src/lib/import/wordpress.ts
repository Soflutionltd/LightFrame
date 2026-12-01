/**
 * LIGHTFRAME — Import d'un site WordPress (fichier d'export WXR : Outils > Exporter de WordPress).
 *
 * La lecture se fait dans le navigateur (DOMParser) : un export de plusieurs mégaoctets ne coûte
 * rien au Worker. Ce module transforme l'export en articles, pages, médias et commentaires prêts à
 * envoyer par lots au serveur ; le corps HTML de WordPress devient le texte riche de LightFrame
 * (articles) ou des blocs (pages). Tout ce qui sort d'ici reste une entrée non fiable : le serveur
 * nettoie de nouveau (cleanRichDoc, validation des champs).
 */
import type { Block } from '#lib/types/index.js';
import { cleanRichDoc, safeImageSrc, safeLinkHref, type RichDoc, type RichMark, type RichNode } from '#lib/utils/rich-text.js';

export interface WxrMedia {
	wpId: string;
	url: string;
	title: string;
	alt: string;
}

export interface WxrComment {
	wpId: string;
	parentWpId: string | null;
	author: string;
	email: string;
	date: string;
	content: string;
	status: 'approved' | 'pending' | 'spam';
}

export interface WxrEntry {
	wpId: string;
	type: 'post' | 'page';
	title: string;
	slug: string;
	/** Adresse publique sur WordPress (pour la redirection), chemin seul. */
	oldPath: string;
	status: 'published' | 'draft';
	date: string | null;
	html: string;
	excerpt: string;
	categories: string[];
	tags: string[];
	thumbnailWpId: string | null;
	comments: WxrComment[];
}

export interface WxrSite {
	title: string;
	link: string;
	posts: WxrEntry[];
	pages: WxrEntry[];
	media: WxrMedia[];
}

type ParserLike = { parseFromString(source: string, type: 'text/xml' | 'text/html'): Document };

/** Enfant direct par nom qualifié (`wp:post_type`) : les espaces de noms WXR varient selon les versions. */
function child(parent: Element, name: string): Element | null {
	for (const node of Array.from(parent.children)) if (node.nodeName === name) return node;
	return null;
}

function children(parent: Element, name: string): Element[] {
	return Array.from(parent.children).filter((node) => node.nodeName === name);
}

const textOf = (parent: Element, name: string) => child(parent, name)?.textContent?.trim() ?? '';

function pathOf(link: string): string {
	try {
		const url = new URL(link);
		const path = url.pathname.replace(/\/+$/, '') || '/';
		return url.search ? `${path}${url.search}` : path;
	} catch {
		return '';
	}
}

function slugify(value: string): string {
	return (
		value
			.normalize('NFD')
			.replace(/\p{M}/gu, '')
			.toLowerCase()
			.replace(/[^a-z0-9]+/g, '-')
			.replace(/^-+|-+$/g, '')
			.slice(0, 120) || 'sans-titre'
	);
}

function decodeSlug(raw: string): string {
	try {
		return slugify(decodeURIComponent(raw));
	} catch {
		return slugify(raw);
	}
}

/** Date GMT de WordPress (`2026-03-10 18:00:00`) en ISO, ou null pour « 0000-00-00 00:00:00 ». */
export function wpDate(raw: string): string | null {
	const match = raw.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})$/);
	if (!match || match[1] === '0000') return null;
	const time = Date.UTC(+match[1], +match[2] - 1, +match[3], +match[4], +match[5], +match[6]);
	return Number.isNaN(time) ? null : new Date(time).toISOString();
}

function metaOf(item: Element): Map<string, string> {
	const meta = new Map<string, string>();
	for (const entry of children(item, 'wp:postmeta')) meta.set(textOf(entry, 'wp:meta_key'), textOf(entry, 'wp:meta_value'));
	return meta;
}

function commentsOf(item: Element): WxrComment[] {
	return children(item, 'wp:comment')
		.filter((comment) => textOf(comment, 'wp:comment_type') === '' || textOf(comment, 'wp:comment_type') === 'comment')
		.map((comment) => {
			const approved = textOf(comment, 'wp:comment_approved');
			const parent = textOf(comment, 'wp:comment_parent');
			return {
				wpId: textOf(comment, 'wp:comment_id'),
				parentWpId: parent && parent !== '0' ? parent : null,
				author: textOf(comment, 'wp:comment_author'),
				email: textOf(comment, 'wp:comment_author_email'),
				date: wpDate(textOf(comment, 'wp:comment_date_gmt')) ?? new Date(0).toISOString(),
				content: child(comment, 'wp:comment_content')?.textContent ?? '',
				status: approved === '1' ? 'approved' : approved === 'spam' ? 'spam' : 'pending'
			};
		});
}

/**
 * Sections CDATA remplacées par leur texte échappé : tous les analyseurs XML ne les lisent pas, et
 * WordPress coupe un « ]]> » présent dans un texte en deux sections, recollées ici à l'identique.
 */
export function inlineCdata(xml: string): string {
	return xml.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, (_, text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'));
}

/** Lit un fichier d'export WordPress. Lève une erreur lisible si ce n'en est pas un. */
export function parseWxr(xml: string, parser: ParserLike): WxrSite {
	const doc = parser.parseFromString(inlineCdata(xml), 'text/xml');
	const channel = doc.getElementsByTagName('channel')[0];
	if (!channel || doc.getElementsByTagName('parsererror').length > 0) throw new Error('not_wxr');
	const site: WxrSite = { title: textOf(channel, 'title'), link: textOf(channel, 'link'), posts: [], pages: [], media: [] };
	for (const item of children(channel, 'item')) {
		const type = textOf(item, 'wp:post_type');
		const wpId = textOf(item, 'wp:post_id');
		if (type === 'attachment') {
			const url = textOf(item, 'wp:attachment_url');
			if (url) site.media.push({ wpId, url, title: textOf(item, 'title'), alt: metaOf(item).get('_wp_attachment_image_alt') ?? '' });
			continue;
		}
		if (type !== 'post' && type !== 'page') continue;
		const wpStatus = textOf(item, 'wp:status');
		if (wpStatus === 'trash' || wpStatus === 'auto-draft' || wpStatus === 'inherit') continue;
		const title = textOf(item, 'title');
		const categories = children(item, 'category');
		const entry: WxrEntry = {
			wpId,
			type,
			title,
			slug: textOf(item, 'wp:post_name') ? decodeSlug(textOf(item, 'wp:post_name')) : slugify(title),
			oldPath: pathOf(textOf(item, 'link')),
			// Programmé dans WordPress : publié avec sa date future, comme dans LightFrame.
			status: wpStatus === 'publish' || wpStatus === 'future' ? 'published' : 'draft',
			date: wpDate(textOf(item, 'wp:post_date_gmt')),
			html: child(item, 'content:encoded')?.textContent ?? '',
			excerpt: (child(item, 'excerpt:encoded')?.textContent ?? '').trim(),
			categories: categories.filter((node) => node.getAttribute('domain') === 'category').map((node) => node.textContent?.trim() ?? '').filter(Boolean),
			tags: categories.filter((node) => node.getAttribute('domain') === 'post_tag').map((node) => node.textContent?.trim() ?? '').filter(Boolean),
			thumbnailWpId: metaOf(item).get('_thumbnail_id') || null,
			comments: commentsOf(item)
		};
		(type === 'post' ? site.posts : site.pages).push(entry);
	}
	return site;
}

// ---- HTML de WordPress → texte riche

const BLOCK_TAGS = /<(p|div|h[1-6]|ul|ol|blockquote|figure|pre|table|hr)\b/i;

/** Contenu « classique » sans paragraphes : WordPress les ajoute à l'affichage (wpautop). */
export function autop(html: string): string {
	if (BLOCK_TAGS.test(html)) return html;
	return html
		.split(/\n\s*\n/)
		.map((chunk) => chunk.trim())
		.filter(Boolean)
		.map((chunk) => `<p>${chunk.replace(/\n/g, '<br>')}</p>`)
		.join('');
}

const MARKS: Record<string, RichMark['type']> = { STRONG: 'bold', B: 'bold', EM: 'italic', I: 'italic', U: 'underline', S: 'strike', DEL: 'strike', STRIKE: 'strike', CODE: 'code' };

function inline(node: Node, marks: RichMark[], out: RichNode[]): void {
	if (node.nodeType === 3) {
		const text = (node.textContent ?? '').replace(/\s+/g, ' ');
		if (text) out.push(marks.length ? { type: 'text', text, marks } : { type: 'text', text });
		return;
	}
	if (node.nodeType !== 1) return;
	const element = node as Element;
	const tag = element.tagName.toUpperCase();
	if (tag === 'BR') {
		out.push({ type: 'hardBreak' });
		return;
	}
	if (tag === 'IMG') {
		const src = safeImageSrc(element.getAttribute('src'));
		if (src) out.push({ type: 'image', attrs: { src, alt: element.getAttribute('alt') ?? '' } });
		return;
	}
	let next = marks;
	if (MARKS[tag] && !marks.some((mark) => mark.type === MARKS[tag])) next = [...marks, { type: MARKS[tag] }];
	if (tag === 'A') {
		const href = safeLinkHref(element.getAttribute('href'));
		if (href) next = [...marks.filter((mark) => mark.type !== 'link'), { type: 'link', attrs: { href } }];
	}
	for (const part of Array.from(element.childNodes)) inline(part, next, out);
}

/** Texte en ligne nettoyé : sans espaces de début et de fin ni sauts de ligne en bord. */
function trimInline(nodes: RichNode[]): RichNode[] {
	const list = [...nodes];
	while (list[0]?.type === 'hardBreak') list.shift();
	while (list.at(-1)?.type === 'hardBreak') list.pop();
	const first = list[0];
	if (first?.type === 'text' && first.text) list[0] = { ...first, text: first.text.replace(/^\s+/, '') };
	const lastIndex = list.length - 1;
	const last = list[lastIndex];
	if (last?.type === 'text' && last.text) list[lastIndex] = { ...last, text: last.text.replace(/\s+$/, '') };
	return list.filter((item) => item.type !== 'text' || item.text);
}

/**
 * Paragraphe d'un élément ; ses images, des blocs dans le texte riche, viennent à la suite.
 */
function paragraph(element: Node): RichNode[] {
	const content: RichNode[] = [];
	inline(element, [], content);
	const images = content.filter((node) => node.type === 'image');
	const kept = trimInline(content.filter((node) => node.type !== 'image'));
	return [...(kept.length ? [{ type: 'paragraph' as const, content: kept }] : []), ...images];
}

const HEADING_LEVEL: Record<string, number> = { H1: 2, H2: 2, H3: 3, H4: 4, H5: 4, H6: 4 };

function blocks(parent: Node, out: RichNode[]): void {
	let loose: Node[] = [];
	const flush = () => {
		if (loose.length === 0) return;
		const holder = parent.ownerDocument?.createElement('span');
		if (holder) {
			for (const node of loose) holder.appendChild(node.cloneNode(true));
			out.push(...paragraph(holder));
		}
		loose = [];
	};
	for (const node of Array.from(parent.childNodes)) {
		if (node.nodeType !== 1) {
			if (node.nodeType === 3 && node.textContent?.trim()) loose.push(node);
			continue;
		}
		const element = node as Element;
		const tag = element.tagName.toUpperCase();
		if (HEADING_LEVEL[tag]) {
			flush();
			const list: RichNode[] = [];
			inline(element, [], list);
			const content = trimInline(list.filter((node) => node.type !== 'image'));
			if (content.length) out.push({ type: 'heading', attrs: { level: HEADING_LEVEL[tag] }, content });
			out.push(...list.filter((node) => node.type === 'image'));
		} else if (tag === 'P') {
			flush();
			out.push(...paragraph(element));
		} else if (tag === 'UL' || tag === 'OL') {
			flush();
			const items = Array.from(element.children)
				.filter((li) => li.tagName.toUpperCase() === 'LI')
				.map((li) => {
					const inner: RichNode[] = [];
					blocks(li, inner);
					return { type: 'listItem' as const, content: inner.length ? inner : [{ type: 'paragraph' as const, content: [] }] };
				});
			if (items.length) out.push({ type: tag === 'UL' ? 'bulletList' : 'orderedList', content: items });
		} else if (tag === 'BLOCKQUOTE') {
			flush();
			const inner: RichNode[] = [];
			blocks(element, inner);
			if (inner.length) out.push({ type: 'blockquote', content: inner });
		} else if (tag === 'PRE') {
			flush();
			const text = element.textContent ?? '';
			if (text.trim()) out.push({ type: 'codeBlock', content: [{ type: 'text', text }] });
		} else if (tag === 'HR') {
			flush();
			out.push({ type: 'horizontalRule' });
		} else if (tag === 'IMG') {
			flush();
			const src = safeImageSrc(element.getAttribute('src'));
			if (src) out.push({ type: 'image', attrs: { src, alt: element.getAttribute('alt') ?? '' } });
		} else if (['DIV', 'FIGURE', 'SECTION', 'ARTICLE', 'MAIN', 'HEADER', 'FOOTER', 'ASIDE', 'FIGCAPTION', 'CENTER', 'TABLE', 'TBODY', 'THEAD', 'TR', 'TD', 'TH'].includes(tag)) {
			flush();
			blocks(element, out);
		} else if (['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'FORM', 'NOSCRIPT', 'SVG'].includes(tag)) {
			flush();
		} else {
			loose.push(node);
		}
	}
	flush();
}

/** Corps HTML d'un article WordPress en texte riche, nettoyé. */
export function htmlToRichDoc(html: string, parser: ParserLike): RichDoc {
	// Codes courts ([gallery], [caption]…) : sans équivalent, retirés plutôt qu'affichés tels quels.
	const source = autop(html.replace(/\[\/?[a-z_-]+(?:\s[^\]]*)?\]/gi, ''));
	const doc = parser.parseFromString(`<body>${source}</body>`, 'text/html');
	const content: RichNode[] = [];
	blocks(doc.body, content);
	return cleanRichDoc({ type: 'doc', content });
}

// ---- Adresses : médias et liens internes

/** Adresse d'origine d'une image redimensionnée par WordPress (`photo-1024x768.jpg` → `photo.jpg`). */
export function originalImageUrl(url: string): string {
	return url.replace(/-\d+x\d+(\.[a-z0-9]+)(\?.*)?$/i, '$1');
}

/** Remplace dans le texte riche les adresses des médias importés et des contenus déplacés. */
export function rewriteUrls(doc: RichDoc, media: Map<string, string>, links: Map<string, string>): RichDoc {
	const mediaUrl = (src: string) => media.get(src) ?? media.get(originalImageUrl(src)) ?? src;
	const linkUrl = (href: string) => links.get(href.replace(/\/+$/, '')) ?? links.get(href) ?? mediaUrl(href);
	const visit = (nodes: RichNode[]): RichNode[] =>
		nodes.map((node) => {
			const next: RichNode = { ...node };
			if (node.type === 'image' && typeof node.attrs?.src === 'string') next.attrs = { ...node.attrs, src: mediaUrl(node.attrs.src) };
			if (node.marks) next.marks = node.marks.map((mark) => (mark.type === 'link' && mark.attrs ? { ...mark, attrs: { href: linkUrl(mark.attrs.href) } } : mark));
			if (node.content) next.content = visit(node.content);
			return next;
		});
	return { type: 'doc', content: visit(doc.content) };
}

// ---- Pages : texte riche → blocs de l'éditeur visuel

function plainText(nodes: RichNode[] | undefined): string {
	return (nodes ?? [])
		.map((node) => (node.type === 'text' ? (node.text ?? '') : node.type === 'hardBreak' ? '\n' : plainText(node.content)))
		.join('');
}

/**
 * Corps d'une page en blocs modifiables : titres, textes, images. La mise en forme en ligne
 * (gras, liens) d'un paragraphe n'a pas d'équivalent dans le bloc Texte et n'est pas gardée.
 */
export function richDocToBlocks(doc: RichDoc, id: () => string): Block[] {
	const body: Block[] = [];
	const text = (content: string) => ({ id: id(), component: 'Text', props: { content }, styles: {} });
	for (const node of doc.content) {
		if (node.type === 'heading') {
			body.push({ id: id(), component: 'Heading', props: { text: plainText(node.content), level: `h${node.attrs?.level ?? 2}` }, styles: {} });
		} else if (node.type === 'image') {
			body.push({ id: id(), component: 'Image', props: { src: String(node.attrs?.src ?? ''), alt: String(node.attrs?.alt ?? '') }, styles: {} });
		} else if (node.type === 'paragraph') {
			const content = plainText(node.content).trim();
			if (content) body.push(text(content));
		} else if (node.type === 'bulletList' || node.type === 'orderedList') {
			const lines = (node.content ?? []).map((item, index) => `${node.type === 'bulletList' ? '•' : `${index + 1}.`} ${plainText(item.content).trim()}`);
			body.push(text(lines.join('\n')));
		} else if (node.type === 'blockquote' || node.type === 'codeBlock') {
			const content = plainText(node.content).trim();
			if (content) body.push(text(content));
		}
	}
	return [{ id: id(), component: 'Section', props: {}, styles: { padding: '64px 24px' }, children: [{ id: id(), component: 'Container', props: { maxWidth: '760px' }, styles: { margin: '0 auto' }, children: body }] }];
}
