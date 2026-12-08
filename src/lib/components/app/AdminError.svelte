<!--
  LIGHTFRAME - Page d'erreur de l'administration (adresse inconnue, chargement en échec).
  Rendue dans un layout de l'administration, donc avec ses styles.
-->
<script lang="ts">
  import { page } from '$app/state';
  import { m } from '#lib/paraglide/messages.js';

  let { href, label }: { href: string; label: string } = $props();

  let notFound = $derived(page.status === 404);
  let title = $derived(notFound ? m.common_page_not_found() : m.common_error_title());
  let detail = $derived(notFound ? m.common_page_not_found_hint() : (page.error?.message ?? ''));
</script>

<svelte:head>
  <title>{title} | Lightframe</title>
</svelte:head>

<section class="admin-error">
  <p class="admin-error-status lf-numeral">{page.status}</p>
  <h1 class="admin-error-title">{title}</h1>
  {#if detail}
    <p class="admin-error-detail">{detail}</p>
  {/if}
  <a class="btn btn-secondary" {href}>{label}</a>
</section>

<style>
  .admin-error {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 12px;
    padding: 64px 24px;
    text-align: center;
  }

  .admin-error-status {
    margin: 0;
    font-size: 64px;
    color: var(--color-text-muted);
  }

  .admin-error-title {
    margin: 0;
    font-size: 22px;
    color: var(--color-text-primary);
  }

  .admin-error-detail {
    margin: 0 0 12px;
    max-width: 420px;
    font-size: 14px;
    line-height: 1.6;
    color: var(--color-text-secondary);
    overflow-wrap: anywhere;
  }
</style>
