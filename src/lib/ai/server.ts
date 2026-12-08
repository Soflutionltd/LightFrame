/**
 * LIGHTFRAME — Adaptateur IA (server-only)
 *
 * Provider-agnostic, même philosophie que #lib/db/server.js :
 *   1. OPENAI_API_KEY défini (BYOK)        → OpenAI (meilleure fiabilité JSON)
 *   2. binding Workers AI présent          → Cloudflare Workers AI (défaut zéro-config)
 *   3. sinon                               → null (IA non configurée)
 *
 * Sert à transformer un prompt en blocs LightFrame valides.
 */

import { env } from 'cloudflare:workers';
import { widgetDefinitions } from '#lib/utils/widgets.js';
import type { Block } from '#lib/types/index.js';
import { isComponentAvailable, type ExtensionId } from '#lib/extensions/index.js';
import type { SiteLanguage } from '#lib/utils/site-settings.js';
import { fileSize } from '#lib/i18n.js';
import { m } from '#lib/paraglide/messages.js';

export interface AIProvider {
	name: 'openai' | 'workers-ai';
	/** Renvoie le texte brut généré (censé contenir du JSON). */
	complete(system: string, user: string): Promise<string>;
}

const DEFAULT_WORKERS_MODEL = '@cf/meta/llama-3.1-8b-instruct';
const OPENAI_MODEL = 'gpt-5.4-mini';

/** Composants autorisés en génération (flat list, pas de conteneurs imbriqués). */
const ALLOWED = new Set([
	'Hero',
	'HeroPremium',
	'Heading',
	'Text',
	'Button',
	'Image',
	'Gallery',
	'ArtworkGrid',
	'BlogList'
]);

export function getServerAI(): AIProvider | null {
	if (env.OPENAI_API_KEY) {
		const key = env.OPENAI_API_KEY;
		return {
			name: 'openai',
			async complete(system, user) {
				const res = await fetch('https://api.openai.com/v1/chat/completions', {
					method: 'POST',
					headers: {
						'content-type': 'application/json',
						authorization: `Bearer ${key}`
					},
					body: JSON.stringify({
						model: OPENAI_MODEL,
						temperature: 0.4,
						response_format: { type: 'json_object' },
						messages: [
							{ role: 'system', content: system },
							{ role: 'user', content: user }
						]
					})
				});
				if (!res.ok) throw new Error(`OpenAI ${res.status}`);
				const data = (await res.json()) as {
					choices?: { message?: { content?: string } }[];
				};
				return data.choices?.[0]?.message?.content ?? '';
			}
		};
	}

	if (env.AI) {
		const ai = env.AI;
		const model = env.AI_MODEL || DEFAULT_WORKERS_MODEL;
		return {
			name: 'workers-ai',
			async complete(system, user) {
				const out = (await ai.run(model, {
					messages: [
						{ role: 'system', content: system },
						{ role: 'user', content: user }
					]
				})) as { response?: string } | string;
				return typeof out === 'string' ? out : (out.response ?? '');
			}
		};
	}

	return null;
}

export function hasAI(): boolean {
	return getServerAI() !== null;
}

/** Modèle Workers AI qui lit les images (texte + image dans les messages, format OpenAI). */
const VISION_WORKERS_MODEL = '@cf/meta/llama-4-scout-17b-16e-instruct';
export const ALT_SUGGESTION_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
export const ALT_SUGGESTION_MAX_BYTES = 4 * 1024 * 1024;
const ALT_MAX_LENGTH = 150;

function altSystemPrompt(language: SiteLanguage): string {
	const languageName = new Intl.DisplayNames(['fr'], { type: 'language' }).of(language) ?? language;
	return [
		"Tu rédiges le texte alternatif (attribut alt) d'une image publiée sur un site web.",
		`Réponds par une seule phrase en ${languageName}, de 125 caractères au plus, sans guillemets.`,
		'Décris ce que montre l’image, utile à une personne qui ne la voit pas.',
		'Ne commence pas par « Image de », « Photo de » ni « Illustration de ».',
		"N'invente aucun nom de personne, titre d'œuvre ni lieu qui ne se lit pas dans l'image ou le contexte fourni."
	].join('\n');
}

function toBase64(bytes: Uint8Array): string {
	let binary = '';
	for (let offset = 0; offset < bytes.length; offset += 0x8000) {
		binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
	}
	return btoa(binary);
}

function cleanAlt(text: string): string {
	const sentence = text
		.replace(/\s+/g, ' ')
		.trim()
		.replace(/^["«“'\s]+|["»”'\s]+$/g, '')
		.replace(/^(texte alternatif|alt)\s*:\s*/i, '');
	return sentence.length > ALT_MAX_LENGTH ? `${sentence.slice(0, ALT_MAX_LENGTH - 1).trimEnd()}…` : sentence;
}

/** Propose un texte alternatif dans la langue du site ; l'appelant décide de l'enregistrer. */
export async function suggestAltText(
	image: { bytes: ArrayBuffer; type: string },
	context: string,
	language: SiteLanguage
): Promise<string> {
	if (!ALT_SUGGESTION_TYPES.includes(image.type)) throw new Error(m.media_err_ai_types());
	if (image.bytes.byteLength > ALT_SUGGESTION_MAX_BYTES) {
		throw new Error(m.media_err_ai_too_big({ size: fileSize(ALT_SUGGESTION_MAX_BYTES) }));
	}

	const content = [
		{ type: 'text', text: context ? `Contexte : ${context}` : 'Décris cette image.' },
		{
			type: 'image_url',
			image_url: { url: `data:${image.type};base64,${toBase64(new Uint8Array(image.bytes))}` }
		}
	];
	const messages = [
		{ role: 'system', content: altSystemPrompt(language) },
		{ role: 'user', content }
	];

	let text: string;
	if (env.OPENAI_API_KEY) {
		const res = await fetch('https://api.openai.com/v1/chat/completions', {
			method: 'POST',
			headers: { 'content-type': 'application/json', authorization: `Bearer ${env.OPENAI_API_KEY}` },
			body: JSON.stringify({ model: OPENAI_MODEL, temperature: 0.2, max_tokens: 120, messages })
		});
		if (!res.ok) throw new Error(`OpenAI ${res.status}`);
		const data = (await res.json()) as { choices?: { message?: { content?: string } }[] };
		text = data.choices?.[0]?.message?.content ?? '';
	} else if (env.AI) {
		const out = (await env.AI.run(VISION_WORKERS_MODEL, { messages, max_tokens: 120, temperature: 0.2 })) as
			| { response?: string }
			| string;
		text = typeof out === 'string' ? out : (out.response ?? '');
	} else {
		throw new Error(m.media_err_ai_off());
	}

	const alt = cleanAlt(text);
	if (!alt) throw new Error(m.media_err_ai_empty());
	return alt;
}

/** Catalogue compact des widgets pour guider le modèle. */
function widgetCatalog(allowed: ReadonlySet<string>): string {
	return widgetDefinitions
		.filter((w) => allowed.has(w.name))
		.map((w) => {
			const props = (w.propsSchema ?? [])
				.map((p) => `${p.key}:${p.type}`)
				.join(', ');
			return `- ${w.name} { ${props} }`;
		})
		.join('\n');
}

function buildSystemPrompt(allowed: ReadonlySet<string>): string {
	return [
		'Tu es un générateur de pages pour le CMS LightFrame.',
		'Tu réponds UNIQUEMENT par du JSON valide, sans texte autour, au format :',
		'{ "blocks": [ { "component": "<Nom>", "props": { ... }, "styles": { ... } } ] }',
		'',
		'Composants disponibles (et leurs props) :',
		widgetCatalog(allowed),
		'',
		'Règles :',
		'- Utilise uniquement les composants ci-dessus.',
		'- props ne contient que les clés listées pour ce composant.',
		'- styles peut contenir : padding, margin, backgroundColor, color, textAlign, fontSize, borderRadius (toutes optionnelles, valeurs CSS).',
		'- Commence par un Hero ou HeroPremium, puis alterne titres et textes pertinents.',
		'- Rédige un contenu réel, professionnel, dans la langue du prompt utilisateur.',
		"- N'invente pas d'URL d'image : laisse src/backgroundImage vide ('') si tu n'as pas d'image."
	].join('\n');
}

/** Extrait le premier objet JSON d'une chaîne (robuste aux pré/post-textes). */
function extractJson(text: string): unknown {
	const trimmed = text.trim();
	try {
		return JSON.parse(trimmed);
	} catch {
		/* tente d'extraire le bloc { ... } */
	}
	const start = trimmed.indexOf('{');
	const end = trimmed.lastIndexOf('}');
	if (start !== -1 && end > start) {
		return JSON.parse(trimmed.slice(start, end + 1));
	}
	throw new Error('Réponse IA non parsable en JSON');
}

/** Normalise la sortie du modèle en blocs LightFrame valides. */
function normalizeBlocks(parsed: unknown, allowed: ReadonlySet<string>): Block[] {
	const raw = (parsed as { blocks?: unknown[] })?.blocks;
	if (!Array.isArray(raw)) throw new Error('JSON IA invalide : "blocks" manquant');

	const blocks: Block[] = [];
	for (const item of raw) {
		const b = item as { component?: string; props?: unknown; styles?: unknown };
		if (!b.component || !allowed.has(b.component)) continue;
		blocks.push({
			id: crypto.randomUUID(),
			component: b.component,
			props: (b.props && typeof b.props === 'object' ? b.props : {}) as Record<string, unknown>,
			styles: (b.styles && typeof b.styles === 'object' ? b.styles : {}) as Record<string, string>
		});
	}
	if (blocks.length === 0) throw new Error('Aucun bloc valide généré');
	return blocks;
}

/** Génère une page (liste de blocs) à partir d'un prompt utilisateur. */
export async function generatePageBlocks(
	provider: AIProvider,
	prompt: string,
	extensions: readonly ExtensionId[]
): Promise<Block[]> {
	const allowed = new Set([...ALLOWED].filter((name) => isComponentAvailable(name, extensions)));
	const text = await provider.complete(buildSystemPrompt(allowed), prompt);
	return normalizeBlocks(extractJson(text), allowed);
}
