<!--
  LIGHTFRAME - Root Layout
-->
<script lang="ts">
  import '../app.css';
  import type { Snippet } from 'svelte';
  import IconContext from 'phosphor-svelte/lib/IconContext';
  import { page } from '$app/state';
  import { beforeNavigate } from '$app/navigation';
  import { isAppPath } from '#lib/utils/app-paths.js';
  import { isAdminChromePath } from '#lib/utils/admin-chrome.js';
  import ThemeController from '#lib/components/app/ThemeController.svelte';

  let { children }: { children: Snippet } = $props();

  // Sortie « pages » : le routeur du navigateur ne connaît que les pages publiques. Un lien vers
  // l'application (panier, connexion…) serait pris pour une page du site : chargement complet.
  if (__LF_PAGES_BUILD__) {
    beforeNavigate((navigation) => {
      const target = navigation.to?.url;
      if (!target || navigation.type === 'leave' || target.origin !== location.origin || !isAppPath(target.pathname)) return;
      navigation.cancel();
      location.href = target.href;
    });
  }

  $effect(() => {
    document.documentElement.toggleAttribute('data-lf-admin', isAdminChromePath(page.url.pathname));
  });

  function preventLinkDrag(event: DragEvent) {
    if (!document.documentElement.hasAttribute('data-lf-admin')) return;
    const target = event.target instanceof Element ? event.target : null;
    if (!target || target.closest('[draggable="true"]')) return;
    if (target.closest('a, img')) event.preventDefault();
  }
</script>

<svelte:document ondragstart={preventLinkDrag} />

<IconContext values={{ size: 24, weight: 'regular' }}>
  <ThemeController />

  {@render children()}
</IconContext>
