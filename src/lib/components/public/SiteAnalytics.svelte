<!--
  LIGHTFRAME - Mesure d'audience du site publié sur les pages hydratées (formulaires, boutique).
  La logique vit dans `site-runtime/analytics.ts`, partagée avec les pages servies sans
  hydratation ; ici, une page vue par navigation côté client.
-->
<script module lang="ts">
	/**
	 * Le composant est remonté quand la navigation change de route (œuvre, page) : les Core Web
	 * Vitals, qui mesurent le chargement du document, ne sont observés qu'une fois et vont à la
	 * première page vue.
	 */
	let documentPageview: Promise<string> | null = null;
	let vitalsObserved = false;
</script>

<script lang="ts">
	import { onDestroy } from 'svelte';
	import { afterNavigate, beforeNavigate } from '$app/navigation';
	import { createSiteAnalytics, type SiteAnalytics } from '#lib/site-runtime/analytics.js';

	let { siteId, pageId }: { siteId: string; pageId: string } = $props();

	let analytics: SiteAnalytics | null = null;

	beforeNavigate((navigation) => {
		if (!navigation.willUnload) analytics?.flush();
	});

	afterNavigate((navigation) => {
		analytics ??= createSiteAnalytics(siteId);
		// Navigation interne : le référent est la page précédente, pas `document.referrer`, figé au chargement.
		const referrer =
			navigation.type === 'enter' ? document.referrer : (navigation.from?.url.href ?? location.href);
		const sent = analytics.pageview(pageId, referrer);
		documentPageview ??= sent;
		if (!vitalsObserved) {
			vitalsObserved = true;
			analytics.observeVitals(() => import('web-vitals'), documentPageview);
		}
	});

	onDestroy(() => analytics?.destroy());
</script>
