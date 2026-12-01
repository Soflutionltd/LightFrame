/**
 * LIGHTFRAME — Chargement du script Cloudflare Turnstile (rendu explicite).
 *
 * Un seul <script> par page, même avec plusieurs formulaires ou après une
 * navigation côté client.
 */

export interface TurnstileApi {
	render(
		container: HTMLElement,
		options: {
			sitekey: string;
			action?: string;
			theme?: 'auto' | 'light' | 'dark';
			size?: 'normal' | 'flexible' | 'compact';
			appearance?: 'always' | 'execute' | 'interaction-only';
		}
	): string | undefined;
	reset(widgetId: string): void;
	remove(widgetId: string): void;
}

declare global {
	interface Window {
		turnstile?: TurnstileApi;
	}
}

const SCRIPT_URL = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';

let pending: Promise<TurnstileApi> | null = null;

export function loadTurnstile(): Promise<TurnstileApi> {
	if (window.turnstile) return Promise.resolve(window.turnstile);
	if (pending) return pending;

	pending = new Promise<TurnstileApi>((resolve, reject) => {
		const script = document.createElement('script');
		script.src = SCRIPT_URL;
		script.async = true;
		script.onload = () => {
			if (window.turnstile) resolve(window.turnstile);
			else reject(new Error('Turnstile chargé sans API'));
		};
		script.onerror = () => {
			pending = null;
			script.remove();
			reject(new Error('Script Turnstile injoignable'));
		};
		document.head.appendChild(script);
	});
	return pending;
}
