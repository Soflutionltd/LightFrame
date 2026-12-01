/**
 * LIGHTFRAME — Script des pages publiques servies sans hydratation.
 *
 * Compilé à part et intégré à la page (voir le plugin `lf-site-runtime` de vite.config.ts) :
 * c'est tout le JavaScript que reçoit un visiteur. Il active les comportements du site
 * (`runtime.ts`) et la mesure d'audience ; les Core Web Vitals sont chargés à part, après coup.
 */
import { createSiteAnalytics } from './analytics.js';
import { initSite } from './runtime.js';
import { loadTurnstile } from '../utils/turnstile-client.js';

// Une erreur dans un comportement d'affichage ne doit jamais empêcher la mesure d'audience.
try {
	initSite(document);
} catch (error) {
	console.error('[lightframe] comportements du site non activés', error);
}

// Formulaire envoyé sans JavaScript : la page revient en haut, la réponse est ramenée à l'écran.
document.querySelector('[data-lf-form-result]')?.scrollIntoView({ block: 'center' });

// Contrôle anti-robot des formulaires. Sans lui (bloqueur, panne), le formulaire part sans
// jeton : le serveur garde la demande en « non vérifiée » au lieu de la refuser.
const challenges = document.querySelectorAll<HTMLElement>('[data-lf-turnstile]');
if (challenges.length > 0) {
	loadTurnstile()
		.then((turnstile) => {
			for (const el of challenges) {
				turnstile.render(el, {
					sitekey: el.dataset.lfTurnstile ?? '',
					action: el.dataset.lfAction,
					theme: 'auto',
					size: 'flexible',
					appearance: 'interaction-only'
				});
			}
		})
		.catch(() => undefined);
}

const tag = document.querySelector<HTMLElement>('[data-lf-analytics]');
const siteId = tag?.dataset.lfAnalytics;
if (tag && siteId) {
	const analytics = createSiteAnalytics(siteId);
	const pageview = analytics.pageview(tag.dataset.lfPage ?? '', document.referrer);
	const vitalsUrl = tag.dataset.lfVitals;
	if (vitalsUrl) analytics.observeVitals(() => import(/* @vite-ignore */ vitalsUrl), pageview);
}
