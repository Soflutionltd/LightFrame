/**
 * LIGHTFRAME — Optimisations de contexte et de coût pour les moteurs IA du CMS.
 *
 * 1. Court-circuit à 0 token des salutations / messages de test triviaux.
 * 2. Compaction sans perte sémantique de l'arbre de blocs envoyé au LLM :
 *    - retire les props et styles égaux aux valeurs par défaut du widget ;
 *    - retire les valeurs vides (null, undefined, "", {}) et `children: []` ;
 *    - remplace les blobs `data:image/...;base64,...` par un marqueur court ;
 *    - sur une grande page avec un bloc sélectionné, garde le détail complet
 *      autour du bloc sélectionné (ancêtres, frères directs, descendants) et
 *      résume les branches éloignées (sauf demande globale).
 * 3. Catalogue compact et déterministe des widgets (préfixe 100 % stable pour
 *    maximiser le taux de hit du Prompt Caching Anthropic / OpenAI / Gemini).
 */

import { isComponentAvailable, type ExtensionId } from '#lib/extensions/index.js';
import type { Block, WidgetDefinition } from '#lib/types/widget.js';
import { widgetDefinitions } from '#lib/utils/widgets.js';

const TRIVIAL_GREETING_PATTERN =
	/^(?:bonjour|bonsoir|salut|coucou|hello|hi|hey|yo|allo|allô|hola|hallo|ciao|olá|ola|test(?:\s+\d+)?|ping)$/;

const ENGLISH_GREETING_PATTERN = /^(?:hello|hi|hey|yo)$/;
const SPANISH_GREETING_PATTERN = /^hola$/;
const GERMAN_GREETING_PATTERN = /^hallo$/;
const ITALIAN_GREETING_PATTERN = /^ciao$/;
const PORTUGUESE_GREETING_PATTERN = /^(?:olá|ola)$/;

const WHOLE_PAGE_HINT_PATTERN =
	/\b(?:toute la page|ensemble|global|partout|tous les|toutes les|palette|th[eè]me|theme|header|footer|pied de page|en-t[eê]te|logo|menu|navigation|entire page|whole page|all blocks|everywhere|reorgani|refonte|redesign)\b/i;

const COMMON_STYLE_KEYS = new Set([
	'padding',
	'margin',
	'backgroundColor',
	'color',
	'maxWidth',
	'textAlign',
	'fontSize',
	'fontWeight',
	'borderRadius',
	'gap'
]);

const BASE64_IMAGE_PATTERN = /^data:image\/[a-z0-9.+-]+;base64,/i;
const FOCUS_BLOCK_THRESHOLD = 22;

const WIDGET_MAP: ReadonlyMap<string, WidgetDefinition> = new Map(
	widgetDefinitions.map((widget) => [widget.name, widget])
);

/**
 * Détecte un message de salutation ou de test trivial (sans aucune consigne d'édition)
 * afin d'y répondre instantanément à 0 token.
 */
export function matchTrivialGreeting(message: string, siteLanguage = 'fr'): string | null {
	const normalized = message
		.trim()
		.replace(/[.!?…\s]+$/g, '')
		.replace(/\s+/g, ' ')
		.toLowerCase();

	if (!normalized || normalized.length > 24 || !TRIVIAL_GREETING_PATTERN.test(normalized)) {
		return null;
	}

	const lang = ENGLISH_GREETING_PATTERN.test(normalized)
		? 'en'
		: SPANISH_GREETING_PATTERN.test(normalized)
			? 'es'
			: GERMAN_GREETING_PATTERN.test(normalized)
				? 'de'
				: ITALIAN_GREETING_PATTERN.test(normalized)
					? 'it'
					: PORTUGUESE_GREETING_PATTERN.test(normalized)
						? 'pt'
						: (siteLanguage || 'fr').slice(0, 2).toLowerCase();

	switch (lang) {
		case 'en':
			return "Hello, I'm the LightFrame AI assistant. What changes would you like to make?";
		case 'es':
			return 'Hola, soy el asistente de IA de LightFrame. ¿Qué modificación deseas hacer?';
		case 'de':
			return 'Hallo, ich bin der KI-Assistent von LightFrame. Welche Änderung möchten Sie vornehmen?';
		case 'it':
			return "Ciao, sono l'assistente IA di LightFrame. Quale modifica desideri fare?";
		case 'pt':
			return 'Olá, sou o assistente de IA do LightFrame. Que alteração gostaria de fazer?';
		default:
			return "Bonjour, je suis l'assistant IA de LightFrame. Que souhaitez-vous faire comme modification ?";
	}
}

function deepEqual(a: unknown, b: unknown): boolean {
	if (Object.is(a, b)) return true;
	if (typeof a !== typeof b || a === null || b === null) return false;
	if (Array.isArray(a)) {
		if (!Array.isArray(b) || a.length !== b.length) return false;
		for (let i = 0; i < a.length; i++) {
			if (!deepEqual(a[i], b[i])) return false;
		}
		return true;
	}
	if (typeof a === 'object' && typeof b === 'object') {
		const recA = a as Record<string, unknown>;
		const recB = b as Record<string, unknown>;
		const keysA = Object.keys(recA);
		const keysB = Object.keys(recB);
		if (keysA.length !== keysB.length) return false;
		for (const key of keysA) {
			if (!Object.prototype.hasOwnProperty.call(recB, key)) return false;
			if (!deepEqual(recA[key], recB[key])) return false;
		}
		return true;
	}
	return false;
}

function sanitizeValueForPrompt(value: unknown): unknown {
	if (typeof value === 'string') {
		if (value.length > 140 && BASE64_IMAGE_PATTERN.test(value)) {
			return `[data-image-omitted:${value.length}B]`;
		}
		return value;
	}
	if (Array.isArray(value)) {
		return value.map((item) => sanitizeValueForPrompt(item));
	}
	if (value && typeof value === 'object') {
		const out: Record<string, unknown> = {};
		for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
			if (v === undefined || v === null || v === '') continue;
			out[k] = sanitizeValueForPrompt(v);
		}
		return out;
	}
	return value;
}

function compactRecord(
	source: Record<string, unknown> | undefined,
	defaults: Record<string, unknown> | undefined
): Record<string, unknown> | undefined {
	if (!source) return undefined;
	const out: Record<string, unknown> = {};
	for (const [key, value] of Object.entries(source)) {
		if (value === undefined || value === null) continue;
		const defVal = defaults?.[key];
		if (defVal !== undefined && deepEqual(value, defVal)) continue;
		if (defVal === undefined && value === '') continue;
		if (typeof value === 'object' && !Array.isArray(value) && Object.keys(value as Record<string, unknown>).length === 0) {
			continue;
		}
		out[key] = sanitizeValueForPrompt(value);
	}
	return Object.keys(out).length > 0 ? out : undefined;
}

function countBlocks(blocks: readonly Block[]): number {
	let total = 0;
	for (const block of blocks) {
		total += 1;
		if (block.children?.length) total += countBlocks(block.children);
	}
	return total;
}

function collectFocusIds(blocks: readonly Block[], selectedId: string): Set<string> {
	const focused = new Set<string>();

	const addSubtree = (node: Block) => {
		focused.add(node.id);
		if (node.children) {
			for (const child of node.children) addSubtree(child);
		}
	};

	const walk = (nodes: readonly Block[], ancestors: string[]): boolean => {
		for (const node of nodes) {
			if (node.id === selectedId) {
				for (const anc of ancestors) focused.add(anc);
				for (const sibling of nodes) focused.add(sibling.id);
				addSubtree(node);
				return true;
			}
			if (node.children?.length && walk(node.children, [...ancestors, node.id])) {
				return true;
			}
		}
		return false;
	};

	walk(blocks, []);
	return focused;
}

function summarizeDistantBlock(block: Block): Record<string, unknown> {
	const summary: Record<string, unknown> = { id: block.id, component: block.component };
	const props = block.props as Record<string, unknown> | undefined;
	if (props) {
		for (const key of ['title', 'heading', 'text', 'label', 'content', 'alt', 'src', 'partSlug']) {
			const val = props[key];
			if (typeof val === 'string' && val.trim()) {
				const clean = val.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
				if (clean) {
					summary.preview = clean.length > 64 ? `${clean.slice(0, 64)}…` : clean;
					break;
				}
			}
		}
	}
	if (block.children?.length) {
		summary.children = block.children.map((child) => summarizeDistantBlock(child));
	}
	return summary;
}

function compactBlockNode(block: Block, focusIds: Set<string> | null): Record<string, unknown> {
	if (focusIds && !focusIds.has(block.id)) {
		return summarizeDistantBlock(block);
	}

	const def = WIDGET_MAP.get(block.component);
	const out: Record<string, unknown> = {
		id: block.id,
		component: block.component
	};

	const props = compactRecord(
		block.props as Record<string, unknown> | undefined,
		def?.defaultProps as Record<string, unknown> | undefined
	);
	if (props) out.props = props;

	const styles = compactRecord(
		block.styles as Record<string, unknown> | undefined,
		def?.defaultStyles as Record<string, unknown> | undefined
	);
	if (styles) out.styles = styles;

	if (block.children?.length) {
		out.children = block.children.map((child) => compactBlockNode(child, focusIds));
	}
	return out;
}

/**
 * Sérialise l'arbre de blocs de façon compacte pour réduire drastiquement les tokens
 * tout en préservant les `id`, les noms de composants et toutes les valeurs non par défaut.
 */
export function compactBlocksForPrompt(
	blocks: readonly Block[],
	options?: { selectedBlockId?: string | null; userMessage?: string }
): Record<string, unknown>[] {
	const selectedId = options?.selectedBlockId?.trim() || null;
	const userMessage = options?.userMessage ?? '';
	const shouldFocus =
		Boolean(selectedId) &&
		countBlocks(blocks) >= FOCUS_BLOCK_THRESHOLD &&
		!WHOLE_PAGE_HINT_PATTERN.test(userMessage);

	const focusIds = shouldFocus && selectedId ? collectFocusIds(blocks, selectedId) : null;
	return blocks.map((block) => compactBlockNode(block, focusIds));
}

/**
 * Catalogue compact et 100 % déterministe des widgets actifs :
 * - omet les clés de style CSS standards communes (mentionnées une seule fois en en-tête) ;
 * - reste identique d'un tour à l'autre pour maximiser les hits de Prompt Caching.
 */
export function buildCompactWidgetCatalog(extensions: readonly ExtensionId[]): string {
	const lines = widgetDefinitions
		.filter((widget) => isComponentAvailable(widget.name, extensions))
		.map((widget) => {
			const propKeys = Object.keys(widget.defaultProps).join(',');
			const extraStyleKeys = Object.keys(widget.defaultStyles)
				.filter((key) => !COMMON_STYLE_KEYS.has(key))
				.join(',');
			const tag = widget.isContainer ? '*' : '';
			const stylePart = extraStyleKeys ? ` | +s:${extraStyleKeys}` : '';
			return `${widget.name}${tag}(${propKeys}${stylePart})`;
		});

	return `(* = container; all widgets accept standard CSS styles: ${[...COMMON_STYLE_KEYS].join(',')})\n${lines.join('\n')}`;
}
