<!--
  LIGHTFRAME - Theme Controller
  Syncs ui.theme to <html data-theme> and persists the choice.
  Mounted once globally (root layout). Renders nothing.
-->
<script lang="ts">
  import { browser } from '$app/env';
  import { ui } from '#lib/stores/ui.svelte.js';

  const STORAGE_KEY = 'lightframe-theme';

  // Resolve the initial theme once, before first paint sync runs.
  if (browser) {
    let initial: 'light' | 'dark' = 'light';
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved === 'light' || saved === 'dark') {
        initial = saved;
      } else if (window.matchMedia('(prefers-color-scheme: dark)').matches) {
        initial = 'dark';
      }
    } catch {
      /* ignore */
    }
    ui.setTheme(initial);
  }

  let applied = $state(false);

  $effect(() => {
    if (!browser) return;
    const theme = ui.theme;
    const root = document.documentElement;

    // Animate after the very first application to avoid a flash on load.
    if (applied) {
      root.classList.add('theme-transition');
      window.setTimeout(() => root.classList.remove('theme-transition'), 280);
    }

    root.dataset.theme = theme;
    try {
      localStorage.setItem(STORAGE_KEY, theme);
    } catch {
      /* ignore */
    }
    applied = true;
  });
</script>
