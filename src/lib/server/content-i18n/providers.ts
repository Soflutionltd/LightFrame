/**
 * LIGHTFRAME — Moteurs de traduction automatique, chacun gardé dans son offre gratuite.
 *
 *   workers-ai : modèle de Cloudflare, sur l'instance hébergée chez Cloudflare. Compté en
 *                « neurones » ; 10 000 gratuits par jour et par compte, plafond à 8 000. Plusieurs
 *                sites d'un même compte puisent dans la même offre : avec CF_AI_USAGE_TOKEN, le
 *                plafond porte sur la consommation de tout le compte, lue chez Cloudflare.
 *   google     : Cloud Translation, avec la clé du client. 500 000 caractères gratuits par mois,
 *                plafond à 450 000.
 *   mymemory   : service public sans compte. 5 000 caractères par jour, 50 000 avec une adresse
 *                e-mail ; plafonds à 4 500 et 45 000.
 *   lingojet   : moteur libre qui tourne dans le navigateur de l'administrateur, page Traductions
 *                ouverte. Sans compte ni plafond, et aucun texte ne quitte l'appareil ; le Worker
 *                ne traduit rien lui-même (voir browser.ts).
 *
 * Avant chaque envoi, le coût estimé est comparé à ce qui reste : au-delà du plafond, rien ne part
 * et la traduction reprend à la période suivante.
 */
import { textHash } from '#lib/content-i18n/strings.js';

export type ProviderId = 'lingojet-server' | 'workers-ai' | 'google' | 'mymemory';

/** Moteur exécuté dans le navigateur de l'administrateur, et non par le Worker. */
export const BROWSER_ENGINE = 'lingojet';
/** Moteur d'un site : un de ceux que le Worker appelle, ou celui du navigateur. */
export type EngineId = ProviderId | typeof BROWSER_ENGINE;

export interface TranslateBatch {
	texts: string[];
	/** `marked` : textes avec repères de mise en forme `<1>…</1>` et `<br/>` à garder tels quels. */
	format: 'plain' | 'marked';
	source: string;
	target: string;
}

export interface Provider {
	id: ProviderId;
	/** Compteur de consommation partagé : un compte, une clé, une adresse. */
	scope: string;
	/** Période du plafond (jour ou mois, en UTC). */
	period(now: Date): string;
	cap: number;
	/**
	 * Consommation de la période mesurée par le service lui-même, pour tout le compte (autres sites
	 * et projets compris). Absent : seul le compteur de l'instance fait foi.
	 */
	accountUsage?(period: string): Promise<number>;
	/** Coût estimé d'un envoi, dans l'unité du plafond. */
	estimate(texts: string[]): number;
	/** Plus grand envoi accepté : nombre de textes et caractères au total. */
	maxBatch: { texts: number; chars: number };
	/** Plus long texte accepté en un envoi ; au-delà, le texte est découpé en phrases. */
	maxText: number;
	/** Le moteur sait garder les repères de mise en forme. */
	keepsMarks: boolean;
	translate(batch: TranslateBatch): Promise<{ texts: string[]; units: number }>;
}

export class ProviderError extends Error {
	constructor(
		readonly provider: ProviderId,
		readonly detail: string,
		/** Vrai quand le service dit lui-même que le quota du jour est épuisé. */
		readonly quota = false
	) {
		super(`${provider}: ${detail}`);
	}
}

const day = (now: Date) => now.toISOString().slice(0, 10);
const month = (now: Date) => now.toISOString().slice(0, 7);
const chars = (texts: string[]) => texts.reduce((sum, text) => sum + text.length, 0);

function languageName(code: string): string {
	return new Intl.DisplayNames(['en'], { type: 'language' }).of(code) ?? code;
}

// ---------- Workers AI ----------

/** Modèle généraliste : garde les repères, le ton et les noms propres. Prix lus le 2026-11-18. */
export const WORKERS_AI_MODEL = '@cf/google/gemma-4-26b-a4b-it';
const NEURONS_PER_INPUT_TOKEN = 9091 / 1_000_000;
const NEURONS_PER_OUTPUT_TOKEN = 27273 / 1_000_000;
/** Consigne envoyée à chaque appel, comptée dans l'estimation. */
const PROMPT_OVERHEAD_TOKENS = 260;

type AIBinding = { run: (model: string, input: Record<string, unknown>) => Promise<unknown> };

function systemPrompt(batch: TranslateBatch): string {
	const rules = [
		`You translate website content from ${languageName(batch.source)} to ${languageName(batch.target)}.`,
		'Translate every item of the JSON array the user sends, keeping meaning, tone and register.',
		'Keep names of people, places, brands and artworks, numbers, prices, URLs and email addresses as they are.',
		'Never add explanations, quotes or notes. Never translate a word twice or skip one.'
	];
	if (batch.format === 'marked') {
		rules.push(
			'Items contain numbered markers such as <1>words</1> and line breaks <br/>. Keep every marker, with the same number, around the translated words it wraps, and add no other markup.',
			'The sequences &lt; &gt; &amp; stay exactly as they are.'
		);
	}
	rules.push('Answer with JSON only: {"t": [...]} with the translations in the same order and the same count as the input.');
	return rules.join('\n');
}

function readCompletion(output: unknown): { content: string; input: number; output: number } {
	const value = output as {
		choices?: Array<{ message?: { content?: unknown } }>;
		response?: unknown;
		usage?: { prompt_tokens?: number; completion_tokens?: number };
	} | null;
	const content = value?.choices?.[0]?.message?.content ?? value?.response;
	if (typeof content !== 'string' && (typeof content !== 'object' || content === null)) {
		throw new ProviderError('workers-ai', 'réponse vide');
	}
	return {
		content: typeof content === 'string' ? content : JSON.stringify(content),
		input: Number(value?.usage?.prompt_tokens ?? 0),
		output: Number(value?.usage?.completion_tokens ?? 0)
	};
}

function parseList(content: string, count: number): string[] {
	const start = content.indexOf('{');
	const end = content.lastIndexOf('}');
	if (start < 0 || end < start) throw new ProviderError('workers-ai', 'réponse sans JSON');
	let parsed: unknown;
	try {
		parsed = JSON.parse(content.slice(start, end + 1));
	} catch {
		throw new ProviderError('workers-ai', 'JSON illisible');
	}
	const list = (parsed as { t?: unknown }).t;
	if (!Array.isArray(list) || list.length !== count || !list.every((item) => typeof item === 'string')) {
		throw new ProviderError('workers-ai', 'nombre de traductions différent');
	}
	return list as string[];
}

const GRAPHQL_URL = 'https://api.cloudflare.com/client/v4/graphql';
const ACCOUNT_USAGE_QUERY = `query ($account: String!, $day: Date!) {
	viewer { accounts(filter: { accountTag: $account }) {
		aiInferenceAdaptiveGroups(limit: 1, filter: { date: $day }) { sum { totalNeurons } }
	} }
}`;
/** Durée pendant laquelle une mesure du compte est réutilisée, pour rester loin de la limite de l'API. */
const ACCOUNT_USAGE_TTL_MS = 30_000;

/**
 * Neurones consommés par tout le compte Cloudflare sur un jour UTC, lus dans l'API d'analyse
 * (jeton « Account Analytics : lecture »). Cloudflare publie ces chiffres avec quelques minutes de
 * retard : l'écart entre le plafond (8 000) et l'offre gratuite (10 000) couvre ce délai. Une
 * erreur est levée si la mesure est illisible : le moteur s'arrête plutôt que de deviner.
 */
export function workersAiAccountUsage(accountId: string, token: string, fetcher: typeof fetch = fetch): (period: string) => Promise<number> {
	let cached: { period: string; at: number; neurons: number } | null = null;
	return async (period) => {
		if (cached && cached.period === period && Date.now() - cached.at < ACCOUNT_USAGE_TTL_MS) return cached.neurons;
		const response = await fetcher(GRAPHQL_URL, {
			method: 'POST',
			headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
			body: JSON.stringify({ query: ACCOUNT_USAGE_QUERY, variables: { account: accountId, day: period } })
		});
		if (!response.ok) throw new ProviderError('workers-ai', `mesure du compte : HTTP ${response.status}`, true);
		const body = (await response.json()) as {
			data?: { viewer?: { accounts?: { aiInferenceAdaptiveGroups?: { sum?: { totalNeurons?: unknown } }[] }[] } } | null;
			errors?: unknown[] | null;
		};
		const accounts = body.data?.viewer?.accounts;
		if (body.errors?.length || !Array.isArray(accounts) || accounts.length !== 1) throw new ProviderError('workers-ai', 'mesure du compte illisible', true);
		const groups = accounts[0].aiInferenceAdaptiveGroups ?? [];
		const total = groups.length === 0 ? 0 : groups[0].sum?.totalNeurons;
		if (typeof total !== 'number' || !Number.isFinite(total) || total < 0) throw new ProviderError('workers-ai', 'mesure du compte illisible', true);
		cached = { period, at: Date.now(), neurons: total };
		return total;
	};
}

export function workersAiProvider(ai: AIBinding, accountUsage?: (period: string) => Promise<number>): Provider {
	const tokens = (texts: string[]) => Math.ceil(chars(texts) / 3);
	return {
		id: 'workers-ai',
		scope: 'workers-ai',
		period: day,
		cap: 8_000,
		accountUsage,
		estimate: (texts) => {
			const input = tokens(texts) + PROMPT_OVERHEAD_TOKENS;
			return input * NEURONS_PER_INPUT_TOKEN + tokens(texts) * 1.3 * NEURONS_PER_OUTPUT_TOKEN;
		},
		maxBatch: { texts: 40, chars: 6_000 },
		maxText: 6_000,
		keepsMarks: true,
		async translate(batch) {
			const user = JSON.stringify(batch.texts);
			const output = await ai.run(WORKERS_AI_MODEL, {
				messages: [
					{ role: 'system', content: systemPrompt(batch) },
					{ role: 'user', content: user }
				],
				temperature: 0.2,
				max_completion_tokens: Math.min(8_000, Math.ceil(tokens(batch.texts) * 2) + 200),
				response_format: { type: 'json_object' }
			});
			const completion = readCompletion(output);
			const input = completion.input || tokens(batch.texts) + PROMPT_OVERHEAD_TOKENS;
			const out = completion.output || Math.ceil(completion.content.length / 3);
			return {
				texts: parseList(completion.content, batch.texts.length),
				units: input * NEURONS_PER_INPUT_TOKEN + out * NEURONS_PER_OUTPUT_TOKEN
			};
		}
	};
}

// ---------- Google Cloud Translation ----------

const GOOGLE_URL = 'https://translation.googleapis.com/language/translate/v2';

/** Repères de mise en forme vers des balises que Google laisse en place, et retour. */
function toGoogleHtml(text: string): string {
	return text.replace(/<(\d+)>/g, '<span class="lf$1">').replace(/<\/\d+>/g, '</span>').replace(/<br\/>/g, '<br>');
}

const ENTITIES: Record<string, string> = { quot: '"', apos: "'", nbsp: ' ', '#39': "'" };

function fromGoogleHtml(html: string): string {
	return html
		.replace(/<span class="lf(\d+)">([\s\S]*?)<\/span>/g, '<$1>$2</$1>')
		.replace(/<br\s*\/?>/g, '<br/>')
		.replace(/&(quot|apos|nbsp|#39);/g, (_, name: string) => ENTITIES[name])
		.replace(/&#(\d+);/g, (_, code: string) => {
			const char = String.fromCodePoint(Number(code));
			return char === '<' ? '&lt;' : char === '>' ? '&gt;' : char === '&' ? '&amp;' : char;
		});
}

function decodeText(text: string): string {
	return text
		.replace(/&(quot|apos|nbsp|#39);/g, (_, name: string) => ENTITIES[name])
		.replace(/&lt;/g, '<')
		.replace(/&gt;/g, '>')
		.replace(/&amp;/g, '&');
}

export function googleProvider(apiKey: string, fetcher: typeof fetch = fetch): Provider {
	return {
		id: 'google',
		scope: `google:${textHash(apiKey)}`,
		period: month,
		cap: 450_000,
		estimate: chars,
		maxBatch: { texts: 100, chars: 25_000 },
		maxText: 25_000,
		keepsMarks: true,
		async translate(batch) {
			const marked = batch.format === 'marked';
			const response = await fetcher(GOOGLE_URL, {
				method: 'POST',
				headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
				body: JSON.stringify({
					q: marked ? batch.texts.map(toGoogleHtml) : batch.texts,
					source: batch.source,
					target: batch.target,
					format: marked ? 'html' : 'text'
				})
			});
			if (!response.ok) {
				// Seule la raison codée de Google est lue, jamais son message : quota épuisé, ou clé refusée.
				const body = (await response.json().catch(() => null)) as { error?: { errors?: Array<{ reason?: unknown }>; status?: unknown } } | null;
				const reason = String(body?.error?.errors?.[0]?.reason ?? body?.error?.status ?? '');
				const quota = response.status === 429 || /limit|quota|exhausted/i.test(reason);
				throw new ProviderError('google', `HTTP ${response.status}${/^[\w.-]{1,60}$/.test(reason) ? ` ${reason}` : ''}`, quota);
			}
			const body = (await response.json()) as { data?: { translations?: Array<{ translatedText?: string }> } };
			const list = body.data?.translations?.map((entry) => entry.translatedText);
			if (!list || list.length !== batch.texts.length || !list.every((item): item is string => typeof item === 'string')) {
				throw new ProviderError('google', 'nombre de traductions différent');
			}
			return { texts: list.map(marked ? fromGoogleHtml : decodeText), units: chars(batch.texts) };
		}
	};
}

// ---------- MyMemory ----------

const MYMEMORY_URL = 'https://api.mymemory.translated.net/get';

export function myMemoryProvider(email: string, fetcher: typeof fetch = fetch): Provider {
	return {
		id: 'mymemory',
		scope: email ? `mymemory:${textHash(email.toLowerCase())}` : 'mymemory',
		period: day,
		cap: email ? 45_000 : 4_500,
		estimate: chars,
		maxBatch: { texts: 1, chars: 450 },
		maxText: 450,
		keepsMarks: false,
		async translate(batch) {
			const texts: string[] = [];
			for (const text of batch.texts) {
				const query = new URLSearchParams({ q: text, langpair: `${batch.source}|${batch.target}` });
				if (email) query.set('de', email);
				const response = await fetcher(`${MYMEMORY_URL}?${query}`);
				if (!response.ok) {
					await response.body?.cancel();
					throw new ProviderError('mymemory', `HTTP ${response.status}`, response.status === 429);
				}
				const body = (await response.json()) as { responseStatus?: number | string; quotaFinished?: boolean; responseData?: { translatedText?: unknown } };
				if (body.quotaFinished || Number(body.responseStatus) === 403) throw new ProviderError('mymemory', 'quota épuisé', true);
				const translated = body.responseData?.translatedText;
				if (Number(body.responseStatus) !== 200 || typeof translated !== 'string') {
					throw new ProviderError('mymemory', `statut ${String(body.responseStatus)}`);
				}
				texts.push(decodeText(translated));
			}
			return { texts, units: chars(batch.texts) };
		}
	};
}

// ---------- Lingojet Server (translate.soflution.com ou auto-hébergé) ----------

export const DEFAULT_LINGOJET_SERVER_URL = 'https://translate.soflution.com';

export interface LingojetServerOptions {
	url?: string;
	token?: string;
	siteId: string;
}

/**
 * Moteur de traduction backend Lingojet (Rust + SIMD natif, sans stockage ni journalisation
 * de texte). Fonctionne de manière identique sur Cloudflare Workers et sur Node / VPS.
 */
export function lingojetServerProvider(options: LingojetServerOptions, fetcher: typeof fetch = fetch): Provider {
	const baseUrl = (options.url || DEFAULT_LINGOJET_SERVER_URL).replace(/\/+$/, '');
	const token = options.token?.trim() || '';
	return {
		id: 'lingojet-server',
		scope: token ? `lingojet-server:priority:${textHash(token)}` : `lingojet-server:${options.siteId}`,
		period: day,
		cap: token ? 4_500_000 : 180_000,
		estimate: chars,
		maxBatch: { texts: 50, chars: 24_000 },
		maxText: 12_000,
		keepsMarks: true,
		async translate(batch) {
			const headers: Record<string, string> = {
				'content-type': 'application/json',
				'x-lightframe-site': options.siteId
			};
			if (token) headers.authorization = `Bearer ${token}`;
			const response = await fetcher(`${baseUrl}/v1/translate`, {
				method: 'POST',
				headers,
				body: JSON.stringify({
					source: batch.source,
					target: batch.target,
					format: batch.format,
					texts: batch.texts
				})
			});
			if (!response.ok) {
				const body = (await response.json().catch(() => null)) as { error?: unknown } | null;
				const detail = typeof body?.error === 'string' && body.error.length <= 120 ? ` ${body.error}` : '';
				throw new ProviderError('lingojet-server', `HTTP ${response.status}${detail}`, response.status === 429);
			}
			const body = (await response.json()) as { translations?: unknown };
			const list = body.translations;
			if (!Array.isArray(list) || list.length !== batch.texts.length || !list.every((item): item is string => typeof item === 'string')) {
				throw new ProviderError('lingojet-server', 'nombre de traductions différent');
			}
			return { texts: list, units: chars(batch.texts) };
		}
	};
}
