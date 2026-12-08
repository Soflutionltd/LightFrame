/**
 * LIGHTFRAME - Vitesse : diagnostic maison d'une page, lu dans son HTML rendu.
 *
 * Aucun navigateur, aucun service tiers : le HTML que reçoit le visiteur est parcouru balise par
 * balise (htmlparser2, lecture au fil de l'eau) et chaque règle relève les ressources en défaut.
 * Aucune dépendance au CMS : le même code lit le HTML de n'importe quel site.
 *
 * Seules les règles vérifiables sans afficher la page sont ici. Ce qui dépend de la mise en page
 * (image au-dessus de la ligne de flottaison, élément LCP, sauts de mise en page) reste à Lighthouse.
 */
import { Parser } from 'htmlparser2';
import type { SpeedIssue, SpeedIssueResource, SpeedRuleId, SpeedScan } from '#lib/types/speed.js';

/** Les premières images sont en général visibles d'emblée : les charger tout de suite est voulu. */
const EAGER_ALLOWED = 3;
/** Sous cette largeur affichée, une seule taille de fichier suffit. */
const SRCSET_MIN_WIDTH = 600;
/** Quelques feuilles de style bloquantes sont normales ; au-delà, elles retardent le premier affichage. */
const BLOCKING_STYLES_ALLOWED = 4;
const MAX_RESOURCES = 40;
const MAX_URL_LENGTH = 400;
const MAX_LABEL_LENGTH = 120;

const LEGACY_IMAGE = /\.(jpe?g|png|gif|bmp)$/i;
const VECTOR_IMAGE = /\.svg$/i;

type Attributes = Record<string, string>;

function absoluteUrl(raw: string | undefined, pageUrl: string): string | null {
	const value = raw?.trim();
	if (!value || value.startsWith('data:') || value.startsWith('blob:')) return null;
	return URL.canParse(value, pageUrl) ? new URL(value, pageUrl).href.slice(0, MAX_URL_LENGTH) : null;
}

function labelOf(raw: string | undefined): string | null {
	const text = raw?.replace(/\s+/g, ' ').trim();
	return text ? text.slice(0, MAX_LABEL_LENGTH) : null;
}

/** `www.exemple.fr`, `exemple.fr` et `cdn.exemple.fr` sont le même site : seul un autre domaine est tiers. */
function sameSite(host: string, pageHost: string): boolean {
	const base = pageHost.replace(/^www\./, '');
	return host === base || host.endsWith(`.${base}`);
}

function relOf(attributes: Attributes): string[] {
	return (attributes.rel ?? '').toLowerCase().split(/\s+/).filter(Boolean);
}

/**
 * Parcourt le HTML rendu d'une page et relève ses défauts. `pageUrl` sert à résoudre les adresses
 * relatives et à reconnaître les scripts tiers.
 */
export function scanPageHtml(html: string, pageUrl: string): Omit<SpeedScan, 'path' | 'scannedAt' | 'checks' | 'seo'> {
	const pageHost = new URL(pageUrl).hostname;
	const found = new Map<SpeedRuleId, SpeedIssueResource[]>();
	const blockingStyles: SpeedIssueResource[] = [];
	const counts = { images: 0, scripts: 0, stylesheets: 0 };
	let inHead = false;
	let noscriptDepth = 0;
	let pictureDepth = 0;

	const report = (rule: SpeedRuleId, resource: SpeedIssueResource) => {
		const list = found.get(rule) ?? [];
		if (list.length < MAX_RESOURCES && !list.some((known) => known.url === resource.url)) list.push(resource);
		found.set(rule, list);
	};

	const onImage = (attributes: Attributes) => {
		const url = absoluteUrl(attributes.src, pageUrl);
		if (!url) return;
		counts.images += 1;
		const resource = { url, label: labelOf(attributes.alt) };
		const path = new URL(url).pathname;
		const vector = VECTOR_IMAGE.test(path);
		if (!attributes.width || !attributes.height) report('image-unsized', resource);
		// `loading="eager"` ou une priorité haute disent un choix : seule l'absence de consigne est relevée.
		if (counts.images > EAGER_ALLOWED && !attributes.loading && attributes.fetchpriority?.toLowerCase() !== 'high') {
			report('image-eager', resource);
		}
		if (vector) return;
		// Sans largeur connue, rien ne dit que l'image est grande : elle est déjà relevée comme sans dimensions.
		if (!attributes.srcset && pictureDepth === 0 && Number(attributes.width) >= SRCSET_MIN_WIDTH) report('image-no-srcset', resource);
		if (LEGACY_IMAGE.test(path)) report('image-legacy-format', resource);
	};

	const onScript = (attributes: Attributes) => {
		const url = absoluteUrl(attributes.src, pageUrl);
		if (!url) return;
		counts.scripts += 1;
		const resource = { url, label: null };
		const deferred = 'async' in attributes || 'defer' in attributes || attributes.type?.toLowerCase() === 'module';
		if (inHead && !deferred) report('script-blocking', resource);
		if (!sameSite(new URL(url).hostname, pageHost)) report('script-third-party', resource);
	};

	const onLink = (attributes: Attributes) => {
		const rel = relOf(attributes);
		const url = absoluteUrl(attributes.href, pageUrl);
		if (!url) return;
		if (rel.includes('stylesheet') && !rel.includes('alternate')) {
			counts.stylesheets += 1;
			const media = attributes.media?.trim().toLowerCase() ?? '';
			// Une feuille réservée à l'impression ou à une condition d'écran, ou désactivée, n'est pas comptée :
			// seule une feuille valable pour tout écran retarde l'affichage à coup sûr.
			const always = media === '' || media === 'all' || media === 'screen';
			if (inHead && always && !('disabled' in attributes)) blockingStyles.push({ url, label: null });
		}
		if (rel.includes('preload') && attributes.as?.toLowerCase() === 'font' && !('crossorigin' in attributes)) {
			// Sans `crossorigin`, le navigateur télécharge la police deux fois.
			report('font-preload-crossorigin', { url, label: null });
		}
	};

	const parser = new Parser(
		{
			onopentag(name, attributes) {
				if (name === 'noscript') noscriptDepth += 1;
				// Le contenu de <noscript> n'est lu que sans JavaScript : il double souvent les images de la page.
				if (noscriptDepth > 0) return;
				if (name === 'head') inHead = true;
				else if (name === 'picture') pictureDepth += 1;
				else if (name === 'img') onImage(attributes);
				else if (name === 'script') onScript(attributes);
				else if (name === 'link') onLink(attributes);
			},
			onclosetag(name) {
				if (name === 'noscript') noscriptDepth = Math.max(0, noscriptDepth - 1);
				else if (name === 'head') inHead = false;
				else if (name === 'picture') pictureDepth = Math.max(0, pictureDepth - 1);
			}
		},
		{ decodeEntities: true }
	);
	parser.write(html);
	parser.end();

	if (blockingStyles.length > BLOCKING_STYLES_ALLOWED) found.set('style-blocking', blockingStyles.slice(0, MAX_RESOURCES));

	const issues: SpeedIssue[] = [...found.entries()].filter(([, resources]) => resources.length > 0).map(([rule, resources]) => ({ rule, resources }));
	return { htmlBytes: new TextEncoder().encode(html).length, ...counts, issues };
}

/** Nombre de ressources en défaut d'une page : sert à classer les pages du site. */
export function issueCount(scan: Pick<SpeedScan, 'issues'>): number {
	return scan.issues.reduce((sum, issue) => sum + issue.resources.length, 0);
}
