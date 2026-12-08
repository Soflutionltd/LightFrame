/**
 * LIGHTFRAME - Audit SEO : règles de page propres au CMS, en attendant leur report dans le moteur
 * ouvert `lightframe-audit`. Lues dans le même HTML rendu que le reste de l'audit.
 */
import { Parser } from 'htmlparser2';
import type { SeoPageFacts } from 'lightframe-audit';
import type { PageSeoIssue } from '#lib/types/seo-audit.js';

/** Éléments relevés au plus par règle : assez pour retrouver chacun, sans gonfler la base. */
const MAX_ITEMS = 10;

export type CmsPageFindings = {
	/** La page déclare une icône (`<link rel="icon">`, `apple-touch-icon` compris). */
	hasIcon: boolean;
	/** Images marquées décoratives (rôle `presentation` ou `none`) qui portent pourtant un texte alternatif. */
	decorativeWithAlt: string[];
	/** Vidéos en lecture automatique sans `muted` ni `controls` : du son imposé que personne ne peut couper. */
	uncontrolledAutoplay: string[];
};

function absolute(raw: string | undefined, pageUrl: string): string {
	const value = raw?.trim() ?? '';
	return value && URL.canParse(value, pageUrl) ? new URL(value, pageUrl).href : value;
}

/** Relève en une passe ce que les règles propres au CMS jugent. */
export function cmsPageFindings(html: string, pageUrl: string): CmsPageFindings {
	const findings: CmsPageFindings = { hasIcon: false, decorativeWithAlt: [], uncontrolledAutoplay: [] };
	// Vidéo ouverte en défaut : sa source peut venir d'un `<source>` enfant.
	let pendingVideo: { src: string } | null = null;
	const parser = new Parser(
		{
			onopentag(name, attributes) {
				if (name === 'link') {
					const rel = (attributes.rel ?? '').toLowerCase().split(/\s+/);
					if (rel.includes('icon') || rel.includes('apple-touch-icon')) findings.hasIcon = true;
				} else if (name === 'img') {
					const role = (attributes.role ?? '').trim().toLowerCase();
					if ((role === 'presentation' || role === 'none') && (attributes.alt ?? '').trim()) {
						findings.decorativeWithAlt.push(absolute(attributes.src, pageUrl) || '<img>');
					}
				} else if (name === 'video') {
					pendingVideo = 'autoplay' in attributes && !('muted' in attributes) && !('controls' in attributes) ? { src: absolute(attributes.src, pageUrl) } : null;
				} else if (name === 'source' && pendingVideo && !pendingVideo.src) {
					pendingVideo.src = absolute(attributes.src, pageUrl);
				}
			},
			onclosetag(name) {
				if (name !== 'video' || !pendingVideo) return;
				findings.uncontrolledAutoplay.push(pendingVideo.src || '<video>');
				pendingVideo = null;
			}
		},
		{ decodeEntities: true, lowerCaseTags: true, lowerCaseAttributeNames: true }
	);
	parser.write(html);
	parser.end();
	return findings;
}

function listed(rule: PageSeoIssue['rule'], items: string[]): PageSeoIssue[] {
	const unique = [...new Set(items)];
	return unique.length ? [{ rule, count: unique.length, items: unique.slice(0, MAX_ITEMS) }] : [];
}

/** Défauts de la page selon les règles propres au CMS. */
export function cmsPageIssues(facts: Pick<SeoPageFacts, 'jsonLd'>, findings: CmsPageFindings): PageSeoIssue[] {
	return [
		...(facts.jsonLd.length === 0 ? [{ rule: 'jsonld-absent' as const, count: null, items: [] }] : []),
		...listed('image-decorative-alt', findings.decorativeWithAlt),
		...listed('video-autoplay-uncontrolled', findings.uncontrolledAutoplay)
	];
}
