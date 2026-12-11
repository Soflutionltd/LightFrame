/**
 * LIGHTFRAME — Compilateur CSS pur pour les styles responsive, `:hover` et visibilité
 * par appareil de chaque bloc.
 *
 * Génère une feuille `<style>` minimale ciblant `[data-lf-block="<id>"]` :
 * - zéro JavaScript ajouté sur le site publié (100 % compatible rendu statique) ;
 * - filtrage strict des propriétés et valeurs CSS (aucune injection de balise ou règle).
 */
import type { Block } from '#lib/types/index.js';

const SAFE_PROP_RE = /^(--[a-z0-9-]+|[a-z-]+)$/i;
const SAFE_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;
const UNSAFE_VALUE_RE = /<\/style|@import|expression\s*\(|javascript\s*:|[{};]/i;

function toKebabCase(key: string): string {
	if (key.startsWith('--')) return key;
	return key.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
}

function serializeDeclarations(styles: Record<string, string> | undefined, important: boolean): string {
	if (!styles) return '';
	const parts: string[] = [];
	for (const [rawKey, rawVal] of Object.entries(styles)) {
		if (typeof rawVal !== 'string') continue;
		const value = rawVal.trim();
		if (!value || UNSAFE_VALUE_RE.test(value)) continue;
		const prop = toKebabCase(rawKey.trim());
		if (!SAFE_PROP_RE.test(prop)) continue;
		parts.push(`${prop}:${value}${important ? ' !important' : ''}`);
	}
	return parts.join(';');
}

interface CompiledBuckets {
	base: string[];
	desktopOnly: string[];
	tabletOnly: string[];
	tablet: string[];
	mobile: string[];
	hasAnimations: boolean;
}

const ANIM_BASE_CSS =
	'[data-lf-anim]{opacity:0;will-change:opacity,transform;transition:opacity var(--lf-anim-dur,550ms) cubic-bezier(0.22,1,0.36,1) var(--lf-anim-delay,0ms),transform var(--lf-anim-dur,550ms) cubic-bezier(0.22,1,0.36,1) var(--lf-anim-delay,0ms)}' +
	'[data-lf-anim="slide-up"]{transform:translateY(24px)}' +
	'[data-lf-anim="slide-left"]{transform:translateX(24px)}' +
	'[data-lf-anim="slide-right"]{transform:translateX(-24px)}' +
	'[data-lf-anim="scale-in"]{transform:scale(0.95)}' +
	'[data-lf-anim].lf-anim-in{opacity:1;transform:none}' +
	'@media (prefers-reduced-motion:reduce){[data-lf-anim]{opacity:1 !important;transform:none !important;transition:none !important}}';

function walkBlocks(blocks: Block[] | undefined, buckets: CompiledBuckets) {
	if (!blocks?.length) return;
	for (const block of blocks) {
		if (SAFE_ID_RE.test(block.id)) {
			const sel = `[data-lf-block="${block.id}"]`;

			if (block.animation?.type && block.animation.type !== 'none') {
				buckets.hasAnimations = true;
				const dur = Math.max(100, Math.min(3000, Number(block.animation.durationMs) || 550));
				const delay = Math.max(0, Math.min(2000, Number(block.animation.delayMs) || 0));
				buckets.base.push(`${sel}{--lf-anim-dur:${dur}ms;--lf-anim-delay:${delay}ms}`);
			}

			const hoverDecls = serializeDeclarations(block.hoverStyles, true);
			if (hoverDecls) {
				if (!block.styles?.transition) {
					buckets.base.push(`${sel}>:first-child{transition:all 180ms ease}`);
				}
				buckets.base.push(`${sel}:hover>:first-child{${hoverDecls}}`);
			}

			if (block.visibility?.desktop === false) {
				buckets.desktopOnly.push(`${sel}{display:none !important}`);
			}
			if (block.visibility?.tablet === false) {
				buckets.tabletOnly.push(`${sel}{display:none !important}`);
			}
			if (block.visibility?.mobile === false) {
				buckets.mobile.push(`${sel}{display:none !important}`);
			}

			const tabletDecls = serializeDeclarations(block.responsive?.tablet?.styles, true);
			if (tabletDecls) {
				buckets.tablet.push(`${sel}>:first-child{${tabletDecls}}`);
			}

			const mobileDecls = serializeDeclarations(block.responsive?.mobile?.styles, true);
			if (mobileDecls) {
				buckets.mobile.push(`${sel}>:first-child{${mobileDecls}}`);
			}
		}

		if (block.children?.length) {
			walkBlocks(block.children, buckets);
		}
	}
}

/**
 * Compile tous les styles avancés (`hoverStyles`, `visibility`, `responsive.tablet/mobile.styles`)
 * des arbres de blocs fournis (page + template parts) en une chaîne CSS compacte.
 * Retourne `''` si aucun bloc n'utilise ces fonctionnalités.
 */
export function compileBlocksCss(blockTrees: Array<Block[] | undefined>): string {
	const buckets: CompiledBuckets = {
		base: [],
		desktopOnly: [],
		tabletOnly: [],
		tablet: [],
		mobile: [],
		hasAnimations: false
	};

	for (const tree of blockTrees) {
		walkBlocks(tree, buckets);
	}

	const sections: string[] = [];
	if (buckets.hasAnimations) sections.push(ANIM_BASE_CSS);
	if (buckets.base.length) sections.push(buckets.base.join(''));
	if (buckets.desktopOnly.length) {
		sections.push(`@media (min-width:1025px){${buckets.desktopOnly.join('')}}`);
	}
	if (buckets.tabletOnly.length) {
		sections.push(`@media (min-width:641px) and (max-width:1024px){${buckets.tabletOnly.join('')}}`);
	}
	if (buckets.tablet.length) {
		sections.push(`@media (max-width:1024px){${buckets.tablet.join('')}}`);
	}
	if (buckets.mobile.length) {
		sections.push(`@media (max-width:640px){${buckets.mobile.join('')}}`);
	}
	return sections.join('');
}
