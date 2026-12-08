/**
 * LIGHTFRAME - Vitesse : contrôles Accessibilité, Bonnes pratiques et SEO d'une page, lus dans son
 * HTML rendu et ses en-têtes, sans navigateur ni service tiers.
 *
 * Chaque contrôle reprend un audit de Lighthouse du même nom (identifiant, règle et cas sans objet),
 * dans la limite de ce qu'on peut vérifier sans afficher la page : le contraste des couleurs, la
 * taille des zones tactiles ou les erreurs de la console ne sont pas contrôlés. Un contrôle sans
 * objet sur la page (aucune vidéo pour les sous-titres) n'est pas rendu, comme chez Lighthouse.
 *
 * Règles SEO (`link-text`, `crawlable-anchors`, `canonical`, `hreflang`, `is-crawlable`,
 * `robots-txt`) reprises de Lighthouse 13.7.0, Copyright Google LLC, sous licence Apache 2.0.
 */
import { Parser } from 'htmlparser2';
import type { SpeedCheck, SpeedCheckId, SpeedIssueResource } from '#lib/types/speed.js';

const MAX_RESOURCES = 40;
const MAX_URL_LENGTH = 400;
const MAX_LABEL_LENGTH = 120;
/** Lighthouse lit la déclaration d'encodage dans les 1024 premiers octets du document. */
const CHARSET_WINDOW = 1024;
/** `meta refresh` : axe tolère un délai nul ou d'au moins 20 heures. */
const REFRESH_MAX_SECONDS = 72_000;

/** Textes de lien jugés sans information par Lighthouse (`core/audits/seo/link-text.js`), par langue. */
const NON_DESCRIPTIVE_LINK_TEXTS: Record<string, ReadonlySet<string>> = {
	en: new Set(['click here', 'click this', 'go', 'here', 'information', 'learn more', 'more', 'more info', 'more information', 'right here', 'read more', 'see more', 'start', 'this']),
	ja: new Set(['ここをクリック', 'こちらをクリック', 'リンク', '続きを読む', '続く', '全文表示']),
	es: new Set(['click aquí', 'click aqui', 'clicka aquí', 'clicka aqui', 'pincha aquí', 'pincha aqui', 'aquí', 'aqui', 'más', 'mas', 'más información', 'más informacion', 'mas información', 'mas informacion', 'este', 'enlace', 'este enlace', 'empezar']),
	pt: new Set(['clique aqui', 'ir', 'mais informação', 'mais informações', 'mais', 'veja mais']),
	ko: new Set(['여기', '여기를 클릭', '클릭', '링크', '자세히', '자세히 보기', '계속', '이동', '전체 보기']),
	sv: new Set(['här', 'klicka här', 'läs mer', 'mer', 'mer info', 'mer information']),
	de: new Set(['klicke hier', 'hier klicken', 'hier', 'mehr', 'siehe', 'dies', 'das', 'weiterlesen']),
	ta: new Set(['அடுத்த பக்கம்', 'மறுபக்கம்', 'முந்தைய பக்கம்', 'முன்பக்கம்', 'மேலும் அறிக', 'மேலும் தகவலுக்கு', 'மேலும் தரவுகளுக்கு', 'தயவுசெய்து இங்கே அழுத்தவும்', 'இங்கே கிளிக் செய்யவும்']),
	fa: new Set(['اطلاعات بیشتر', 'اطلاعات', 'این', 'اینجا بزنید', 'اینجا کلیک کنید', 'اینجا', 'برو', 'بیشتر بخوانید', 'بیشتر بدانید', 'بیشتر', 'شروع'])
};

/** Attributs propres à un lien : sans `href`, leur présence dit qu'un lien était voulu (`crawlable-anchors`). */
const HREF_ASSOCIATED_ATTRIBUTES = ['target', 'download', 'ping', 'rel', 'hreflang', 'type', 'referrerpolicy'];

/** Rôles ARIA 1.2 concrets (les rôles abstraits sont refusés), plus les modules DPUB et graphiques. */
const ARIA_ROLES = new Set(
	(
		'alert alertdialog application article banner blockquote button caption cell checkbox code columnheader combobox ' +
		'comment complementary contentinfo definition deletion dialog directory document emphasis feed figure form generic ' +
		'grid gridcell group heading img insertion link list listbox listitem log main mark marquee math menu menubar ' +
		'menuitem menuitemcheckbox menuitemradio meter navigation none note option paragraph presentation progressbar radio ' +
		'radiogroup region row rowgroup rowheader scrollbar search searchbox separator slider spinbutton status strong ' +
		'subscript suggestion superscript switch tab table tablist tabpanel term textbox time timer toolbar tooltip tree ' +
		'treegrid treeitem graphics-document graphics-object graphics-symbol'
	).split(' ')
);

/** Éléments sans contenu : htmlparser2 les ferme aussitôt ouverts. */
const FORM_FIELD_TYPES_WITHOUT_LABEL = new Set(['hidden', 'submit', 'reset', 'button', 'image']);

/** Sous-ressources d'une page HTTPS servies en clair (`is-on-https`) : balise et attribut d'adresse. */
const SUBRESOURCE_ATTRIBUTES: Record<string, string> = { img: 'src', script: 'src', iframe: 'src', source: 'src', video: 'src', audio: 'src', embed: 'src', track: 'src' };

type Attributes = Record<string, string>;

type Frame = {
	name: string;
	attributes: Attributes;
	/** Nom accessible accumulé (texte, `alt` des images, `aria-label` des enfants) pour un lien ou un bouton. */
	text: string[] | null;
	/** Ce sous-arbre n'est pas affiché (`hidden`, `aria-hidden`) : il n'est pas contrôlé. */
	hidden: boolean;
	lang: string | null;
};

type Field = { kind: 'label' | 'select-name'; id: string | null; labelled: boolean; resource: SpeedIssueResource };

/** Une langue bien formée : sous-étiquette principale de 2 ou 3 lettres, reconnue par `Intl`. */
export function isValidLang(raw: string): boolean {
	const lang = raw.trim();
	if (!/^[a-z]{2,3}(-[a-z0-9]{1,8})*$/i.test(lang)) return false;
	try {
		return Intl.getCanonicalLocales(lang).length === 1;
	} catch {
		return false;
	}
}

function primaryLang(raw: string): string {
	return raw.trim().toLowerCase().split('-')[0];
}

function clean(raw: string | undefined): string {
	return (raw ?? '').replace(/\s+/g, ' ').trim();
}

function labelOf(raw: string): string | null {
	const text = clean(raw);
	return text ? text.slice(0, MAX_LABEL_LENGTH) : null;
}

function urlOf(raw: string | undefined, pageUrl: string): string {
	const value = raw?.trim() ?? '';
	if (!value || !URL.canParse(value, pageUrl)) return '';
	return new URL(value, pageUrl).href.slice(0, MAX_URL_LENGTH);
}

/** Élément désigné par ses attributs les plus parlants, quand il n'a pas d'adresse. */
function describe(name: string, attributes: Attributes): string {
	const parts = ['id', 'name', 'type', 'class']
		.filter((key) => attributes[key])
		.map((key) => `${key}="${attributes[key].slice(0, 40)}"`);
	return `<${[name, ...parts].join(' ')}>`.slice(0, MAX_LABEL_LENGTH);
}

function hasOwnName(attributes: Attributes): boolean {
	return Boolean(clean(attributes['aria-label']) || clean(attributes['aria-labelledby']) || clean(attributes.title));
}

function isPresentational(attributes: Attributes): boolean {
	const role = clean(attributes.role).toLowerCase().split(' ')[0];
	return role === 'presentation' || role === 'none';
}

class Results {
	private readonly results = new Map<SpeedCheckId, { failed: SpeedIssueResource[]; applicable: boolean }>();

	/** Le contrôle s'applique à la page ; il réussit tant qu'aucun échec n'est relevé. */
	apply(id: SpeedCheckId): void {
		const entry = this.results.get(id) ?? { failed: [], applicable: true };
		entry.applicable = true;
		this.results.set(id, entry);
	}

	fail(id: SpeedCheckId, resource: SpeedIssueResource): void {
		this.apply(id);
		const entry = this.results.get(id);
		if (entry && entry.failed.length < MAX_RESOURCES && !entry.failed.some((known) => known.url === resource.url && known.label === resource.label)) {
			entry.failed.push(resource);
		}
	}

	list(): SpeedCheck[] {
		return [...this.results.entries()].map(([id, entry]) => ({ id, passed: entry.failed.length === 0, resources: entry.failed }));
	}
}

/** Ce que le CMS a relevé autour de la page, en plus de son HTML. */
export type PageContext = {
	/** En-tête `Content-Type` de la réponse, qui peut déclarer l'encodage. */
	contentType: string;
	/** En-tête `X-Robots-Tag` de la réponse. */
	robotsHeader: string | null;
	/** Réponse de `/robots.txt` ; `null` si le fichier n'a pas pu être lu du tout. */
	robots: { status: number; content: string } | null;
	/** La version `http://` de la page renvoie vers `https://` ; `null` si elle n'a pas été vérifiée. */
	httpRedirects: boolean | null;
};

/**
 * Contrôles d'une page à partir de son HTML rendu et, s'il est connu, de son contexte (en-têtes,
 * robots.txt, redirection de `http://`). `pageUrl` est l'adresse finale de la page.
 */
export function checkPage(html: string, pageUrl: string, context: PageContext | null = null): SpeedCheck[] {
	const page = new URL(pageUrl);
	const results = new Results();
	const stack: Frame[] = [];
	const ids = new Map<string, number>();
	const referencedIds = new Set<string>();
	const labelFor = new Set<string>();
	const fields: Field[] = [];
	const accessKeys = new Map<string, number>();
	const skipLinks: Array<{ target: string; resource: SpeedIssueResource }> = [];
	const canonicals: string[] = [];
	const hreflangUrls = new Set<string>();
	let canonicalInvalid = false;
	let htmlLang: string | null = null;
	let title: string[] | null = null;
	let titleFound = false;
	let hasMain = false;
	let hasHeading = false;
	let previousHeading = 0;
	let doctype = false;
	let metaDescription = false;
	let metaCharset = false;
	let robotsBlocked = false;
	let googlebotBlocked = false;
	let googlebotMeta = false;
	let noscriptDepth = 0;
	let templateDepth = 0;
	/** Un lien vers une autre adresse a été vu : les ancres qui suivent ne sont plus des liens d'évitement. */
	let realLinkSeen = false;

	// Les contrôles toujours applicables, comme chez Lighthouse : ils réussissent faute d'échec.
	for (const id of ['html-has-lang', 'document-title', 'landmark-one-main', 'bypass', 'aria-hidden-body', 'is-on-https', 'doctype', 'charset', 'paste-preventing-inputs', 'meta-description', 'link-text', 'crawlable-anchors', 'hreflang', 'is-crawlable', 'http-status-code'] as const) {
		results.apply(id);
	}
	// Lighthouse tient l'hôte local pour sûr : seul un site public servi en clair échoue.
	if (page.protocol !== 'https:' && !['localhost', '127.0.0.1', '[::1]'].includes(page.hostname)) results.fail('is-on-https', { url: page.href, label: null });

	const parent = () => stack.at(-1) ?? null;
	const hidden = () => stack.some((frame) => frame.hidden);
	const langOf = () => [...stack].reverse().find((frame) => frame.lang)?.lang ?? htmlLang;
	const addName = (text: string) => {
		for (const frame of stack) frame.text?.push(text);
	};

	const onAnchor = (attributes: Attributes, frame: Frame) => {
		const raw = attributes.href;
		const role = clean(attributes.role);
		// `crawlable-anchors` : un lien que les robots ne peuvent pas suivre.
		const rawHref = (raw ?? '').replace(/\s/g, '');
		const resource = { url: urlOf(raw, pageUrl), label: describe('a', attributes) };
		if (!role && !rawHref.startsWith('mailto:') && !(rawHref === '' && attributes.id)) {
			if (rawHref.startsWith('file:')) results.fail('crawlable-anchors', resource);
			else if (!clean(attributes.name)) {
				if (raw === undefined) {
					const associated = HREF_ASSOCIATED_ATTRIBUTES.some((name) => name in attributes);
					if (associated || Object.keys(attributes).some((name) => name === 'onclick')) results.fail('crawlable-anchors', resource);
				} else if (/javascript:void(\(|)0(\)|)/.test(rawHref) || !URL.canParse(rawHref, pageUrl)) {
					results.fail('crawlable-anchors', resource);
				}
			}
		}
		if (raw === undefined) return;
		// Comme axe, seul un lien d'évitement (ancre placée avant tout autre lien) est contrôlé par `skip-link`.
		if (raw.startsWith('#') && raw.length > 1) {
			if (!realLinkSeen) skipLinks.push({ target: decodedFragment(raw.slice(1)), resource });
		} else if (raw.trim()) realLinkSeen = true;
		if (!frame.hidden) frame.text = [];
	};

	const onAnchorClose = (frame: Frame) => {
		if (!frame.text || frame.attributes.href === undefined) return;
		const text = clean(frame.text.join(' '));
		const url = urlOf(frame.attributes.href, pageUrl);
		if (!text && !hasOwnName(frame.attributes)) results.fail('link-name', { url, label: describe('a', frame.attributes) });
		else results.apply('link-name');
		// `link-text` : ni lien `nofollow`, ni script, ni courriel, ni ancre vers la page elle-même.
		const href = frame.attributes.href.toLowerCase().trim();
		const rel = clean(frame.attributes.rel).toLowerCase().split(' ');
		const samePage = url !== '' && new URL(url).href.split('#')[0] === page.href.split('#')[0];
		if (!href || rel.includes('nofollow') || href.startsWith('javascript:') || href.startsWith('mailto:') || samePage) return;
		const searchTerm = text.toLowerCase();
		if (!searchTerm) return;
		const lang = frame.lang ?? langOf();
		const lists = lang ? [NON_DESCRIPTIVE_LINK_TEXTS[primaryLang(lang)]].filter(Boolean) : Object.values(NON_DESCRIPTIVE_LINK_TEXTS);
		if (lists.some((list) => list.has(searchTerm))) results.fail('link-text', { url, label: labelOf(text) });
	};

	const onField = (name: string, attributes: Attributes) => {
		const type = clean(attributes.type).toLowerCase() || 'text';
		const resource = { url: '', label: describe(name, attributes) };
		if (name === 'input' && type === 'image') {
			if (!clean(attributes.alt) && !hasOwnName(attributes)) results.fail('input-image-alt', resource);
			else results.apply('input-image-alt');
			return;
		}
		if (name === 'input' && (type === 'button' || type === 'submit' || type === 'reset')) {
			// Envoi et remise à zéro ont un libellé par défaut, sauf `value` vide explicite.
			const value = attributes.value;
			const named = hasOwnName(attributes) || (value !== undefined ? Boolean(clean(value)) : type !== 'button');
			if (!named) results.fail('input-button-name', resource);
			else results.apply('input-button-name');
			return;
		}
		if (name === 'input' && FORM_FIELD_TYPES_WITHOUT_LABEL.has(type)) return;
		const wrapped = stack.some((frame) => frame.name === 'label');
		const placeholder = name !== 'select' && Boolean(clean(attributes.placeholder));
		fields.push({
			kind: name === 'select' ? 'select-name' : 'label',
			id: clean(attributes.id) || null,
			labelled: wrapped || placeholder || hasOwnName(attributes) || isPresentational(attributes),
			resource
		});
		if (name !== 'select' && attributes.onpaste && /preventDefault|return\s+false/.test(attributes.onpaste)) {
			results.fail('paste-preventing-inputs', resource);
		}
	};

	const onMeta = (attributes: Attributes) => {
		const name = clean(attributes.name).toLowerCase();
		const content = attributes.content ?? '';
		const equiv = clean(attributes['http-equiv']).toLowerCase();
		if ('charset' in attributes || (equiv === 'content-type' && /charset\s*=/i.test(content))) metaCharset = true;
		if (name === 'description' && clean(content)) metaDescription = true;
		if (name === 'viewport') {
			const settings = Object.fromEntries(
				content
					.toLowerCase()
					.split(/[,;]/)
					.map((part) => part.split('=').map((piece) => piece.trim()))
					.filter((pair) => pair.length === 2)
			);
			const scalable = settings['user-scalable'];
			const maximum = Number(settings['maximum-scale']);
			const blocked = scalable === 'no' || scalable === '0' || (Number.isFinite(maximum) && settings['maximum-scale'] !== undefined && maximum < 2);
			if (blocked) results.fail('meta-viewport', { url: '', label: `<meta name="viewport" content="${content.slice(0, 80)}">` });
			else results.apply('meta-viewport');
		}
		if (equiv === 'refresh') {
			const delay = Number.parseFloat(content);
			if (Number.isFinite(delay) && delay > 0 && delay < REFRESH_MAX_SECONDS) results.fail('meta-refresh', { url: '', label: `<meta http-equiv="refresh" content="${content.slice(0, 80)}">` });
			else results.apply('meta-refresh');
		}
		// `is-crawlable` : la balise propre à Googlebot l'emporte, sinon la balise générique.
		const blocking = content
			.split(',')
			.map((directive) => directive.toLowerCase().trim())
			.some((directive) => directive === 'noindex' || directive === 'none' || isUnavailable(directive));
		if (name === 'robots' && blocking) robotsBlocked = true;
		if (name === 'googlebot') {
			googlebotMeta = true;
			googlebotBlocked = blocking;
		}
	};

	const onLink = (attributes: Attributes) => {
		// Une balise <link> dans le corps n'est pas une référence pour les moteurs de recherche.
		if (stack.some((frame) => frame.name === 'body')) return;
		const rel = clean(attributes.rel).toLowerCase().split(' ');
		const raw = attributes.href ?? '';
		if (rel.includes('canonical') && raw) {
			if (!URL.canParse(raw, 'https://example.com')) canonicalInvalid = true;
			else if (!URL.canParse(raw)) canonicalInvalid = true;
			else canonicals.push(new URL(raw).href);
		}
		if (rel.includes('alternate') && attributes.hreflang !== undefined) {
			const lang = clean(attributes.hreflang);
			if (URL.canParse(raw, pageUrl)) hreflangUrls.add(new URL(raw, pageUrl).href);
			const qualified = /^https?:/.test(raw.toLowerCase());
			if ((lang.toLowerCase() !== 'x-default' && !isValidLang(lang)) || !qualified) {
				results.fail('hreflang', { url: urlOf(raw, pageUrl), label: `hreflang="${lang}"` });
			}
		}
	};

	const parser = new Parser(
		{
			onprocessinginstruction(name, data) {
				if (name.toLowerCase() === '!doctype' && /^!doctype\s+html\s*$/i.test(data.trim())) doctype = true;
			},
			onopentag(name, attributes) {
				if (name === 'noscript') noscriptDepth += 1;
				if (name === 'template') templateDepth += 1;
				const frameHidden =
					noscriptDepth > 0 || templateDepth > 0 || 'hidden' in attributes || clean(attributes['aria-hidden']).toLowerCase() === 'true';
				const lang = attributes.lang !== undefined ? attributes.lang : null;
				const frame: Frame = { name, attributes, text: null, hidden: frameHidden, lang };
				const up = parent();
				const isHidden = hidden() || frameHidden;

				if (name === 'html') {
					htmlLang = clean(attributes.lang) || clean(attributes['xml:lang']) || null;
					if (!htmlLang) results.fail('html-has-lang', { url: '', label: '<html>' });
					else {
						if (isValidLang(htmlLang)) results.apply('html-lang-valid');
						else results.fail('html-lang-valid', { url: '', label: `lang="${htmlLang}"` });
						const xmlLang = clean(attributes['xml:lang']);
						if (clean(attributes.lang) && xmlLang) {
							if (primaryLang(xmlLang) === primaryLang(attributes.lang)) results.apply('html-xml-lang-mismatch');
							else results.fail('html-xml-lang-mismatch', { url: '', label: `lang="${attributes.lang}" xml:lang="${xmlLang}"` });
						}
					}
				} else if (lang !== null && !isHidden) {
					if (isValidLang(lang)) results.apply('valid-lang');
					else results.fail('valid-lang', { url: '', label: `${describe(name, attributes)} lang="${lang}"` });
				}

				if (name === 'body' && clean(attributes['aria-hidden']).toLowerCase() === 'true') results.fail('aria-hidden-body', { url: '', label: '<body aria-hidden="true">' });

				const id = clean(attributes.id);
				if (id) ids.set(id, (ids.get(id) ?? 0) + 1);
				for (const key of ['aria-labelledby', 'aria-describedby']) {
					for (const ref of clean(attributes[key]).split(' ').filter(Boolean)) referencedIds.add(ref);
				}
				if (name === 'label' && clean(attributes.for)) {
					labelFor.add(clean(attributes.for));
					referencedIds.add(clean(attributes.for));
				}

				if (!isHidden) {
					const role = clean(attributes.role).toLowerCase();
					if (role) {
						if (ARIA_ROLES.has(role.split(' ')[0]) || role.startsWith('doc-')) results.apply('aria-roles');
						else results.fail('aria-roles', { url: '', label: `${describe(name, attributes)} role="${role}"` });
					}
					if (name === 'main' || role === 'main') hasMain = true;
					const tabindex = Number.parseInt(attributes.tabindex ?? '', 10);
					if (attributes.tabindex !== undefined) {
						if (tabindex > 0) results.fail('tabindex', { url: '', label: `${describe(name, attributes)} tabindex="${attributes.tabindex}"` });
						else results.apply('tabindex');
					}
					const accessKey = clean(attributes.accesskey).toLowerCase();
					if (accessKey) accessKeys.set(accessKey, (accessKeys.get(accessKey) ?? 0) + 1);

					const heading = /^h([1-6])$/.exec(name);
					if (heading) {
						const level = Number(heading[1]);
						hasHeading = true;
						if (previousHeading > 0 && level > previousHeading + 1) results.fail('heading-order', { url: '', label: `<h${previousHeading}> → <${name}>` });
						else results.apply('heading-order');
						previousHeading = level;
					}

					// Listes : enfants permis d'une liste, parent attendu d'un élément de liste.
					if (up && (up.name === 'ul' || up.name === 'ol') && !['li', 'script', 'template'].includes(name)) {
						results.fail('list', { url: '', label: describe(up.name, up.attributes) });
					}
					if (name === 'ul' || name === 'ol') results.apply('list');
					if (name === 'li') {
						const listParent = up && (['ul', 'ol', 'menu'].includes(up.name) || clean(up.attributes.role).toLowerCase() === 'list');
						if (listParent) results.apply('listitem');
						else results.fail('listitem', { url: '', label: describe(name, attributes) });
					}
					if (up && up.name === 'dl' && !['dt', 'dd', 'div', 'script', 'template'].includes(name)) {
						results.fail('definition-list', { url: '', label: describe('dl', up.attributes) });
					}
					if (name === 'dl') results.apply('definition-list');
					if (name === 'dt' || name === 'dd') {
						const grand = stack.at(-2);
						const inList = up && (up.name === 'dl' || (up.name === 'div' && grand?.name === 'dl'));
						if (inList) results.apply('dlitem');
						else results.fail('dlitem', { url: '', label: describe(name, attributes) });
					}

					if (name === 'img') {
						const alt = attributes.alt;
						if (alt !== undefined) addName(alt);
						if (alt === undefined && !hasOwnName(attributes) && !isPresentational(attributes)) {
							results.fail('image-alt', { url: urlOf(attributes.src, pageUrl), label: null });
						} else results.apply('image-alt');
					}
					if (clean(attributes['aria-label'])) addName(attributes['aria-label']);
					if (name === 'button') frame.text = [];
					if (name === 'a') onAnchor(attributes, frame);
					if (name === 'input' || name === 'select' || name === 'textarea') onField(name, attributes);
					if (name === 'iframe' || name === 'frame') {
						if (clean(attributes.title) || clean(attributes['aria-label'])) results.apply('frame-title');
						else results.fail('frame-title', { url: urlOf(attributes.src, pageUrl), label: null });
					}
					if (name === 'object') frame.text = [];
					if (name === 'video' && !('muted' in attributes)) frame.text = [];
				}

				if (name === 'track' && up?.name === 'video' && up.text && ['captions', 'subtitles'].includes(clean(attributes.kind).toLowerCase())) up.text.push('\u0000captions');

				if (name === 'title' && !stack.some((frame) => frame.name === 'svg' || frame.name === 'body')) {
					titleFound = true;
					frame.text = [];
				}
				if (name === 'meta') onMeta(attributes);
				if (name === 'link') onLink(attributes);

				// Sous-ressource servie en clair sur une page sécurisée.
				const attribute = SUBRESOURCE_ATTRIBUTES[name] ?? (name === 'link' && clean(attributes.rel).toLowerCase().includes('stylesheet') ? 'href' : null);
				if (attribute && page.protocol === 'https:' && (attributes[attribute] ?? '').trim().toLowerCase().startsWith('http://')) {
					results.fail('is-on-https', { url: urlOf(attributes[attribute], pageUrl), label: null });
				}
				stack.push(frame);
			},
			ontext(text) {
				if (hidden()) return;
				addName(text);
			},
			onclosetag(name) {
				const frame = stack.pop();
				if (name === 'noscript') noscriptDepth = Math.max(0, noscriptDepth - 1);
				if (name === 'template') templateDepth = Math.max(0, templateDepth - 1);
				if (!frame) return;
				if (frame.name === 'title' && frame.text) {
					if (!title) title = frame.text;
				}
				if (frame.name === 'a') onAnchorClose(frame);
				if (frame.name === 'button' && frame.text) {
					if (clean(frame.text.join(' ')) || hasOwnName(frame.attributes) || isPresentational(frame.attributes)) results.apply('button-name');
					else results.fail('button-name', { url: '', label: describe('button', frame.attributes) });
				}
				if (frame.name === 'object' && frame.text) {
					if (clean(frame.text.join(' ')) || hasOwnName(frame.attributes)) results.apply('object-alt');
					else results.fail('object-alt', { url: urlOf(frame.attributes.data, pageUrl), label: null });
				}
				if (frame.name === 'video' && frame.text) {
					if (frame.text.includes('\u0000captions')) results.apply('video-caption');
					else results.fail('video-caption', { url: urlOf(frame.attributes.src, pageUrl), label: null });
				}
			}
		},
		{ decodeEntities: true, recognizeSelfClosing: true }
	);
	parser.write(html);
	parser.end();

	const titleText = clean((title as string[] | null)?.join(' ') ?? '');
	if (!titleFound || !titleText) results.fail('document-title', { url: '', label: '<title>' });
	if (!hasMain) results.fail('landmark-one-main', { url: '', label: '<main>' });
	if (!hasMain && !hasHeading && !skipLinks.some((link) => ids.has(link.target))) results.fail('bypass', { url: '', label: '<main>' });
	if (!doctype) results.fail('doctype', { url: '', label: '<!DOCTYPE html>' });
	const head = new TextDecoder().decode(new TextEncoder().encode(html).slice(0, CHARSET_WINDOW));
	const charsetEarly = metaCharset && /<meta[^>]+charset/i.test(head);
	if (!/charset\s*=/i.test(context?.contentType ?? '') && !charsetEarly && !html.startsWith('\uFEFF')) results.fail('charset', { url: '', label: '<meta charset="utf-8">' });
	if (!metaDescription) results.fail('meta-description', { url: '', label: '<meta name="description">' });

	// `is-crawlable` : bloquée seulement si un robot quelconque et Googlebot le sont tous deux.
	const robotsTxt = context?.robots && context.robots.status >= 200 && context.robots.status < 300 && context.robots.content !== '' ? context.robots.content : null;
	const robotsUrl = new URL('/robots.txt', page).href;
	const header = context?.robotsHeader ?? '';
	const blockers = (agent: string | null, metaBlocked: boolean): SpeedIssueResource[] => [
		...(metaBlocked ? [{ url: '', label: '<meta name="robots" content="noindex">' }] : []),
		...(headerBlocks(header, agent) ? [{ url: '', label: `X-Robots-Tag: ${header.slice(0, 80)}` }] : []),
		...(robotsTxt !== null && !robotsAllows(robotsTxt, page.href, agent ?? '*') ? [{ url: robotsUrl, label: null }] : [])
	];
	const generic = blockers(null, robotsBlocked);
	const googlebot = blockers('googlebot', googlebotMeta ? googlebotBlocked : robotsBlocked);
	if (generic.length > 0 && googlebot.length > 0) for (const resource of generic) results.fail('is-crawlable', resource);

	if (context) {
		const { robots, httpRedirects } = context;
		if (!robots || robots.status >= 500 || robots.status === 429) results.fail('robots-txt', { url: robotsUrl, label: robots ? `HTTP ${robots.status}` : null });
		else if (robotsTxt !== null) {
			if (robotsErrors(robotsTxt) === 0) results.apply('robots-txt');
			else results.fail('robots-txt', { url: robotsUrl, label: null });
		}
		if (httpRedirects === true) results.apply('redirects-http');
		else if (httpRedirects === false) results.fail('redirects-http', { url: page.href.replace(/^https:/, 'http:'), label: null });
	}

	for (const field of fields) {
		const labelled = field.labelled || (field.id !== null && labelFor.has(field.id));
		if (labelled) results.apply(field.kind);
		else results.fail(field.kind, field.resource);
	}
	for (const ref of referencedIds) {
		const count = ids.get(ref) ?? 0;
		if (count === 0) continue;
		if (count > 1) results.fail('duplicate-id-aria', { url: '', label: `id="${ref}"` });
		else results.apply('duplicate-id-aria');
	}
	for (const count of accessKeys.values()) {
		if (count > 1) results.fail('accesskeys', { url: '', label: 'accesskey' });
		else results.apply('accesskeys');
	}
	for (const link of skipLinks) {
		if (ids.has(link.target)) results.apply('skip-link');
		else results.fail('skip-link', link.resource);
	}

	// `canonical` : une seule adresse absolue, ni vers une autre langue, ni vers l'accueil depuis une page intérieure.
	const unique = [...new Set(canonicals)];
	if (canonicalInvalid || unique.length > 1) results.fail('canonical', { url: '', label: '<link rel="canonical">' });
	else if (unique.length === 1) {
		const canonical = new URL(unique[0]);
		const crossLanguage = hreflangUrls.has(page.href) && hreflangUrls.has(canonical.href) && page.href !== canonical.href;
		const toRoot = canonical.origin === page.origin && canonical.pathname === '/' && page.pathname !== '/';
		if (crossLanguage || toRoot) results.fail('canonical', { url: canonical.href, label: null });
		else results.apply('canonical');
	}
	return results.list();
}

function isUnavailable(directive: string): boolean {
	const parts = directive.split(':');
	if (parts.length <= 1 || parts[0] !== 'unavailable_after') return false;
	const date = Date.parse(parts.slice(1).join(':'));
	return !Number.isNaN(date) && date < Date.now();
}

/**
 * L'en-tête `X-Robots-Tag` bloque-t-il l'indexation pour ce robot (`null` : un robot quelconque) ?
 * Une directive préfixée (`googlebot: noindex`) ne vaut que pour le robot qu'elle nomme.
 */
function headerBlocks(header: string, agent: string | null): boolean {
	let scope: string | null = null;
	for (const segment of header.split(',')) {
		const prefixed = /^\s*([^:\s]+)\s*:(.*)$/.exec(segment);
		let directive = segment;
		if (prefixed && prefixed[1].toLowerCase() !== 'unavailable_after') {
			scope = prefixed[1].toLowerCase();
			directive = prefixed[2];
		}
		directive = directive.trim().toLowerCase();
		if ((scope === null || scope === agent) && (directive === 'noindex' || directive === 'none' || isUnavailable(directive))) return true;
	}
	return false;
}

function decodedFragment(raw: string): string {
	try {
		return decodeURIComponent(raw);
	} catch {
		return raw;
	}
}

type RobotsGroup = { agents: string[]; rules: Array<{ allow: boolean; pattern: string }> };

const ROBOTS_DIRECTIVES = new Set(['user-agent', 'disallow', 'allow', 'sitemap', 'crawl-delay', 'clean-param', 'host', 'request-rate', 'visit-time', 'noindex', 'content-signal', 'license', 'agentmap']);

/** Erreurs de syntaxe d'un robots.txt, selon les règles de Lighthouse (`robots-txt`). */
export function robotsErrors(content: string): number {
	let errors = 0;
	let inGroup = false;
	for (const rawLine of content.split(/\r\n|\r|\n/)) {
		const line = rawLine.split('#')[0].trim();
		if (!line) continue;
		const colon = line.indexOf(':');
		if (colon === -1) {
			errors += 1;
			continue;
		}
		const directive = line.slice(0, colon).trim().toLowerCase();
		const value = line.slice(colon + 1).trim();
		let valid = ROBOTS_DIRECTIVES.has(directive);
		if (valid && directive === 'sitemap') valid = URL.canParse(value) && ['https:', 'http:', 'ftp:'].includes(new URL(value).protocol);
		if (valid && directive === 'user-agent') valid = value !== '';
		if (valid && (directive === 'allow' || directive === 'disallow')) {
			const dollar = value.indexOf('$');
			valid = (value === '' || value[0] === '/' || value[0] === '*') && (dollar === -1 || dollar === value.length - 1);
		}
		if (!valid) {
			errors += 1;
			continue;
		}
		if (directive === 'user-agent') inGroup = true;
		else if (!inGroup && (directive === 'allow' || directive === 'disallow')) errors += 1;
	}
	return errors;
}

function robotsGroups(content: string): RobotsGroup[] {
	const groups: RobotsGroup[] = [];
	let current: RobotsGroup | null = null;
	let collectingAgents = false;
	for (const rawLine of content.split(/\r\n|\r|\n/)) {
		const line = rawLine.split('#')[0].trim();
		const colon = line.indexOf(':');
		if (colon === -1) continue;
		const directive = line.slice(0, colon).trim().toLowerCase();
		const value = line.slice(colon + 1).trim();
		if (directive === 'user-agent') {
			if (!collectingAgents || !current) {
				current = { agents: [], rules: [] };
				groups.push(current);
			}
			current.agents.push(value.toLowerCase());
			collectingAgents = true;
		} else if ((directive === 'allow' || directive === 'disallow') && current) {
			collectingAgents = false;
			if (value) current.rules.push({ allow: directive === 'allow', pattern: value });
		} else {
			collectingAgents = false;
		}
	}
	return groups;
}

function patternMatches(pattern: string, path: string): boolean {
	const anchored = pattern.endsWith('$');
	const body = (anchored ? pattern.slice(0, -1) : pattern).split('*').map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&'));
	return new RegExp(`^${body.join('.*')}${anchored ? '$' : ''}`).test(path);
}

/** La page est-elle permise à ce robot (`*` pour un robot quelconque) ? La règle la plus longue l'emporte, `Allow` à égalité. */
export function robotsAllows(content: string, url: string, agent: string): boolean {
	const groups = robotsGroups(content);
	const target = agent.toLowerCase();
	const group = groups.find((entry) => entry.agents.some((name) => name !== '*' && target.includes(name))) ?? groups.find((entry) => entry.agents.includes('*'));
	if (!group) return true;
	const parsed = new URL(url);
	const path = `${parsed.pathname}${parsed.search}`;
	let best: { allow: boolean; length: number } | null = null;
	for (const rule of group.rules) {
		if (!patternMatches(rule.pattern, path)) continue;
		const length = rule.pattern.length;
		if (!best || length > best.length || (length === best.length && rule.allow)) best = { allow: rule.allow, length };
	}
	return best?.allow ?? true;
}
