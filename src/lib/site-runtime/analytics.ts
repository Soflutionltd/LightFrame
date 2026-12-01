/**
 * LIGHTFRAME — Mesure d'audience du site publié, sans cookie ni stockage local, sans framework.
 *
 * Envoie à /api/collect chaque page vue, chaque clic sur un lien ou un bouton, chaque envoi de
 * formulaire (sans son contenu), puis le temps passé, le défilement et les Core Web Vitals.
 * L'identifiant de page vue ne vit qu'en mémoire, le temps de la page.
 *
 * Deux appelants : le script des pages servies sans hydratation (une page vue par document) et
 * `SiteAnalytics.svelte` sur les pages hydratées (une page vue par navigation).
 */
import type { CollectPayload, VitalName } from '#lib/types/analytics.js';

const ENDPOINT = '/api/collect';
const CLICKABLE = 'a[href], button, [role="button"], input[type="submit"], input[type="button"], summary';
const HINTS_TIMEOUT_MS = 300;

/** API User-Agent Client Hints, absente des types DOM de TypeScript. */
type HighEntropyValues = { model?: string; platformVersion?: string };
type NavigatorUAData = { getHighEntropyValues(hints: string[]): Promise<HighEntropyValues> };

/** Mesure telle que la rend la bibliothèque web-vitals. */
export type VitalMetric = { name: string; value: number };
type VitalsModule = Record<'onCLS' | 'onFCP' | 'onINP' | 'onLCP' | 'onTTFB', (report: (metric: VitalMetric) => void) => void>;

export interface SiteAnalytics {
	/** Nouvelle page vue ; renvoie son identifiant une fois envoyée. */
	pageview(pageId: string, referrer: string): Promise<string>;
	/** Envoie le temps passé et le défilement de la page vue en cours, s'ils ont changé. */
	flush(): void;
	/** Observe les Core Web Vitals du document et les rattache à la page vue donnée. */
	observeVitals(load: () => Promise<VitalsModule>, pageviewId: Promise<string>): void;
	/** Retire les écouteurs. */
	destroy(): void;
}

function send(payload: CollectPayload): void {
	if (navigator.webdriver) return;
	navigator.sendBeacon(ENDPOINT, JSON.stringify(payload));
}

function labelOf(element: Element): string {
	const aria = element.getAttribute('aria-label');
	if (aria?.trim()) return aria;
	if (element instanceof HTMLInputElement) return element.value;
	// Le texte source, pas `innerText` : un `text-transform` changerait le libellé d'un même bouton.
	const text = element.textContent;
	if (text?.trim()) return text;
	const title = element.getAttribute('title');
	if (title?.trim()) return title;
	return element.querySelector('img')?.getAttribute('alt') ?? '';
}

function blockOf(element: Element): { b?: string; c?: string } {
	const block = element.closest<HTMLElement>('[data-lf-block]');
	return { b: block?.dataset.lfBlock, c: block?.dataset.lfComponent };
}

function scrollPercent(): number {
	const height = document.documentElement.scrollHeight;
	if (height <= innerHeight) return 100;
	return Math.min(100, Math.round(((scrollY + innerHeight) / height) * 100));
}

const clean = (label: string) => label.replace(/\s+/g, ' ').trim().slice(0, 200);

export function createSiteAnalytics(siteId: string): SiteAnalytics {
	let pageId = '';
	let pageviewId = '';
	let engagedMs = 0;
	let visibleSince: number | null = null;
	let maxScroll = 0;
	let lastSent = { engagedMs: -1, scroll: -1 };
	let hints: Promise<HighEntropyValues> | null = null;
	let scrollFrame = 0;

	function clientHints(): Promise<HighEntropyValues> {
		const userAgentData = (navigator as Navigator & { userAgentData?: NavigatorUAData }).userAgentData;
		if (!userAgentData) return Promise.resolve({});
		hints ??= userAgentData.getHighEntropyValues(['model', 'platformVersion']).catch(() => ({}));
		const timeout = new Promise<HighEntropyValues>((resolve) => setTimeout(() => resolve({}), HINTS_TIMEOUT_MS));
		return Promise.race([hints, timeout]);
	}

	function pauseTimer(): void {
		if (visibleSince === null) return;
		engagedMs += performance.now() - visibleSince;
		visibleSince = null;
	}

	function resumeTimer(): void {
		if (visibleSince === null && document.visibilityState === 'visible') visibleSince = performance.now();
	}

	function flush(): void {
		if (!pageviewId) return;
		pauseTimer();
		const rounded = Math.round(engagedMs);
		if (rounded === lastSent.engagedMs && maxScroll === lastSent.scroll) return;
		lastSent = { engagedMs: rounded, scroll: maxScroll };
		send({ s: siteId, t: 'engage', u: location.href, i: pageviewId, e: rounded, d: maxScroll });
	}

	async function pageview(page: string, referrer: string): Promise<string> {
		const id = crypto.randomUUID().replaceAll('-', '');
		const url = location.href;
		pageId = page;
		pageviewId = id;
		engagedMs = 0;
		visibleSince = null;
		maxScroll = scrollPercent();
		lastSent = { engagedMs: -1, scroll: -1 };
		resumeTimer();

		const { model, platformVersion } = await clientHints();
		send({
			s: siteId,
			t: 'pageview',
			u: url,
			i: id,
			r: referrer,
			p: page,
			sw: screen.width,
			sh: screen.height,
			lg: navigator.language,
			md: model || undefined,
			pv: platformVersion || undefined
		});
		return id;
	}

	function observeVitals(load: () => Promise<VitalsModule>, documentPageview: Promise<string>): void {
		const report = (metric: VitalMetric) => {
			const name = metric.name.toLowerCase() as VitalName;
			void documentPageview.then((id) => send({ s: siteId, t: 'engage', u: location.href, i: id, v: { [name]: metric.value } }));
		};
		void load().then(({ onCLS, onFCP, onINP, onLCP, onTTFB }) => {
			onCLS(report);
			onFCP(report);
			onINP(report);
			onLCP(report);
			onTTFB(report);
		});
	}

	function onVisibilityChange(): void {
		if (document.visibilityState === 'hidden') flush();
		else resumeTimer();
	}

	function onScroll(): void {
		if (scrollFrame) return;
		scrollFrame = requestAnimationFrame(() => {
			scrollFrame = 0;
			maxScroll = Math.max(maxScroll, scrollPercent());
		});
	}

	function onClick(event: MouseEvent): void {
		const target = event.target instanceof Element ? event.target.closest(CLICKABLE) : null;
		if (!target) return;
		send({
			s: siteId,
			t: 'click',
			u: location.href,
			i: pageviewId || undefined,
			p: pageId,
			...blockOf(target),
			l: clean(labelOf(target)),
			h: target instanceof HTMLAnchorElement ? target.href.slice(0, 2048) : undefined
		});
	}

	/** Seuls le nom du formulaire et son bouton sont envoyés, jamais ce qui a été saisi. */
	function onSubmit(event: SubmitEvent): void {
		if (!(event.target instanceof HTMLFormElement)) return;
		const form = event.target;
		const name = form.getAttribute('aria-label') ?? (event.submitter ? labelOf(event.submitter) : '');
		send({ s: siteId, t: 'form', u: location.href, i: pageviewId || undefined, p: pageId, ...blockOf(form), l: clean(name) });
	}

	addEventListener('scroll', onScroll, { passive: true });
	addEventListener('pagehide', flush);
	document.addEventListener('click', onClick, true);
	document.addEventListener('submit', onSubmit, true);
	document.addEventListener('visibilitychange', onVisibilityChange);

	return {
		pageview,
		flush,
		observeVitals,
		destroy() {
			cancelAnimationFrame(scrollFrame);
			removeEventListener('scroll', onScroll);
			removeEventListener('pagehide', flush);
			document.removeEventListener('click', onClick, true);
			document.removeEventListener('submit', onSubmit, true);
			document.removeEventListener('visibilitychange', onVisibilityChange);
		}
	};
}
