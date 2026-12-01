<!--
  LIGHTFRAME - Export JSON du site
-->
<script lang="ts">
  import { page } from '$app/state';
  import { AppTopbar } from '#lib/components/app/index.js';
  import { Download } from '#lib/components/icons.js';
  import { m } from '#lib/paraglide/messages.js';
  import type { PageData } from './$types';

  type Section = PageData['sections'][number];

  let { data }: { data: PageData } = $props();

  let siteId = $derived(page.params.siteId ?? '');

  const SECTION_LABELS: Record<Section, () => string> = {
    pages: m.exp_sec_pages,
    posts: m.exp_sec_posts,
    artworks: m.exp_sec_artworks,
    collections: m.exp_sec_collections,
    menus: m.exp_sec_menus,
    media: m.exp_sec_media,
    redirects: m.exp_sec_redirects
  };
</script>

<svelte:head>
  <title>{m.nav_export()} — Lightframe</title>
</svelte:head>

<AppTopbar title={m.nav_export()} description={m.exp_description()} {siteId} siteSlug={data.siteSlug} monoSite={data.monoSite} />

<div class="export-page">
  <article class="card">
    <h2 class="card-title">{m.exp_title()}</h2>
    <p class="card-desc">{m.exp_text()}</p>

    {#if data.counts}
      <ul class="sections">
        {#each data.sections as key (key)}
          <li>
            <span>{SECTION_LABELS[key]()}</span>
            <span class="count">{data.counts[key]}</span>
          </li>
        {/each}
        <li>
          <span>{m.exp_settings()}</span>
          <span class="count">{m.exp_included()}</span>
        </li>
      </ul>

      <a class="btn btn-primary" href={`${page.url.pathname}/download`} download>
        <Download size={18} />
        {m.exp_download()}
      </a>
    {:else}
      <p class="notice">{m.exp_demo()}</p>
    {/if}
  </article>

  <article class="card">
    <h2 class="card-title">{m.exp_outside_title()}</h2>
    <p class="card-desc">{m.exp_outside_text()}</p>
  </article>
</div>

<style>
  .export-page {
    display: flex;
    flex-direction: column;
    gap: 24px;
    padding: 32px;
    max-width: 720px;
  }

  .card {
    background: var(--color-bg-primary);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-lg);
    padding: 28px 32px;
    box-shadow: var(--shadow-xs);
  }

  .card-title {
    margin: 0 0 8px;
    font-size: 17px;
    font-weight: 600;
    color: var(--color-text-primary);
  }

  .card-desc {
    margin: 0;
    font-size: 14px;
    line-height: 1.6;
    color: var(--color-text-secondary);
  }

  .sections {
    margin: 20px 0 24px;
    padding: 0;
    list-style: none;
  }

  .sections li {
    display: flex;
    justify-content: space-between;
    gap: 16px;
    padding: 10px 0;
    border-bottom: 1px solid var(--color-border);
    font-size: 14px;
    color: var(--color-text-primary);
  }

  .sections li:last-child {
    border-bottom: none;
  }

  .count {
    font-variant-numeric: tabular-nums;
    color: var(--color-text-secondary);
  }

  .notice {
    margin: 20px 0 0;
    font-size: 14px;
    color: var(--color-text-secondary);
  }

  .btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    padding: 10px 18px;
    border-radius: var(--radius-md);
    font-size: 14px;
    font-weight: 600;
    text-decoration: none;
    cursor: pointer;
    transition: filter var(--transition-fast), transform var(--transition-fast);
  }

  .btn:active {
    transform: scale(0.98);
  }

  .btn:focus-visible {
    outline: 2px solid var(--color-border-focus);
    outline-offset: 2px;
  }

  .btn-primary {
    background: var(--color-primary);
    color: var(--color-on-primary);
    box-shadow: 0 1px 3px color-mix(in srgb, var(--color-primary) 35%, transparent);
  }

  .btn-primary:hover {
    filter: brightness(1.05);
  }

  @media (max-width: 768px) {
    .export-page {
      padding: 20px 16px 48px;
    }

    .card {
      padding: 22px 20px;
    }
  }
</style>
