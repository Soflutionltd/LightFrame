<!--
  LIGHTFRAME — Sélecteur déroulant de pages et parties de modèle dans la barre de l'éditeur.
-->
<script lang="ts">
  import { tick } from 'svelte';
  import { Check, ChevronDown, FileText, Home, LayoutTemplate, Loader2, Search } from '#lib/components/icons.js';
  import { m } from '#lib/paraglide/messages.js';
  import {
    buildEditorPageGroups,
    matchesEditorNavQuery,
    type EditorNavPage
  } from '#lib/utils/editor-page-switcher.js';
  import type { Menu } from '#lib/types/content.js';
  import type { TemplatePartArea } from '#lib/types/index.js';

  export type EditorSwitchTarget =
    | { kind: 'page'; id: string }
    | { kind: 'part'; area: TemplatePartArea };

  let {
    currentLabel,
    currentPageId = null,
    currentPartArea = null,
    pages = [],
    menus = [],
    switching = false,
    onselect
  }: {
    currentLabel: string;
    currentPageId?: string | null;
    currentPartArea?: TemplatePartArea | null;
    pages?: EditorNavPage[];
    menus?: Array<Pick<Menu, 'slug' | 'items'>>;
    switching?: boolean;
    onselect: (target: EditorSwitchTarget) => void;
  } = $props();

  let open = $state(false);
  let query = $state('');
  let rootEl = $state<HTMLDivElement>();
  let searchEl = $state<HTMLInputElement>();

  let groups = $derived(buildEditorPageGroups(pages, menus));
  let filteredMenuPages = $derived(groups.menuPages.filter((page) => matchesEditorNavQuery(page, query)));
  let filteredOtherPages = $derived(groups.otherPages.filter((page) => matchesEditorNavQuery(page, query)));

  let templateParts = $derived<Array<{ area: TemplatePartArea; title: string }>>([
    { area: 'header', title: m.tp_area_header() },
    { area: 'footer', title: m.tp_area_footer() },
    { area: 'overlay', title: m.tp_area_overlay() }
  ]);
  let filteredParts = $derived(templateParts.filter((part) => matchesEditorNavQuery(part, query)));
  let hasResults = $derived(
    filteredMenuPages.length > 0 || filteredOtherPages.length > 0 || filteredParts.length > 0
  );

  async function toggle() {
    if (switching) return;
    open = !open;
    if (open) {
      query = '';
      await tick();
      searchEl?.focus();
    }
  }

  function close() {
    open = false;
  }

  function choose(target: EditorSwitchTarget) {
    open = false;
    onselect(target);
  }

  function handleWindowPointerDown(event: PointerEvent) {
    if (!open || !rootEl) return;
    if (event.target instanceof Node && !rootEl.contains(event.target)) {
      close();
    }
  }

  function handleWindowKeydown(event: KeyboardEvent) {
    if (!open || event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    close();
  }

  function pagePath(page: EditorNavPage): string {
    if (page.isHomepage) return '/';
    const clean = page.slug.replace(/^\/+/, '');
    return clean ? `/${clean}` : '/';
  }
</script>

<svelte:window onpointerdown={handleWindowPointerDown} onkeydown={handleWindowKeydown} />

<div class="switcher" bind:this={rootEl}>
  <button
    type="button"
    class="switcher-trigger"
    class:open
    aria-haspopup="dialog"
    aria-expanded={open}
    aria-label={m.ed_switcher_aria()}
    title={m.ed_switcher_aria()}
    disabled={switching}
    onclick={toggle}
  >
    <span class="trigger-label">{currentLabel}</span>
    {#if switching}
      <Loader2 size={14} class="spin" aria-hidden="true" />
    {:else}
      <ChevronDown size={14} class={open ? 'caret open' : 'caret'} aria-hidden="true" />
    {/if}
  </button>

  {#if open}
    <div class="switcher-menu" role="dialog" aria-label={m.ed_switcher_aria()}>
      <div class="search-box">
        <Search size={14} class="search-icon" aria-hidden="true" />
        <input
          bind:this={searchEl}
          type="search"
          class="search-input"
          placeholder={m.ed_switcher_search()}
          aria-label={m.ed_switcher_search()}
          bind:value={query}
        />
      </div>

      <div class="switcher-scroll">
        {#if filteredMenuPages.length > 0}
          <div class="group-title">{m.ed_switcher_menu()}</div>
          {#each filteredMenuPages as page (page.id)}
            {@const isCurrent = !currentPartArea && currentPageId === page.id}
            <button
              type="button"
              class="item"
              class:active={isCurrent}
              onclick={() => choose({ kind: 'page', id: page.id })}
            >
              <span class="item-icon" aria-hidden="true">
                {#if page.isHomepage}<Home size={14} />{:else}<FileText size={14} />{/if}
              </span>
              <span class="item-body">
                <span class="item-title">{page.menuLabel ?? page.title}</span>
                <span class="item-meta">{pagePath(page)}</span>
              </span>
              {#if page.status === 'draft'}
                <span class="badge-draft">{m.common_draft()}</span>
              {/if}
              {#if isCurrent}
                <Check size={14} class="item-check" aria-hidden="true" />
              {/if}
            </button>
          {/each}
        {/if}

        {#if filteredOtherPages.length > 0}
          <div class="group-title">
            {groups.menuPages.length > 0 ? m.ed_switcher_other_pages() : m.ed_switcher_pages()}
          </div>
          {#each filteredOtherPages as page (page.id)}
            {@const isCurrent = !currentPartArea && currentPageId === page.id}
            <button
              type="button"
              class="item"
              class:active={isCurrent}
              onclick={() => choose({ kind: 'page', id: page.id })}
            >
              <span class="item-icon" aria-hidden="true">
                {#if page.isHomepage}<Home size={14} />{:else}<FileText size={14} />{/if}
              </span>
              <span class="item-body">
                <span class="item-title">{page.title}</span>
                <span class="item-meta">{pagePath(page)}</span>
              </span>
              {#if page.status === 'draft'}
                <span class="badge-draft">{m.common_draft()}</span>
              {/if}
              {#if isCurrent}
                <Check size={14} class="item-check" aria-hidden="true" />
              {/if}
            </button>
          {/each}
        {/if}

        {#if filteredParts.length > 0}
          <div class="group-title">{m.ed_switcher_parts()}</div>
          {#each filteredParts as part (part.area)}
            {@const isCurrent = currentPartArea === part.area}
            <button
              type="button"
              class="item"
              class:active={isCurrent}
              onclick={() => choose({ kind: 'part', area: part.area })}
            >
              <span class="item-icon" aria-hidden="true">
                <LayoutTemplate size={14} />
              </span>
              <span class="item-body">
                <span class="item-title">{part.title}</span>
              </span>
              {#if isCurrent}
                <Check size={14} class="item-check" aria-hidden="true" />
              {/if}
            </button>
          {/each}
        {/if}

        {#if !hasResults}
          <p class="empty">{m.ed_switcher_empty()}</p>
        {/if}
      </div>
    </div>
  {/if}
</div>

<style>
  .switcher {
    position: relative;
    display: inline-flex;
    align-items: center;
  }

  .switcher-trigger {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    max-width: 220px;
    padding: 5px 10px;
    background: var(--color-bg-solid, #ffffff);
    border: 1px solid var(--color-border-hover);
    border-radius: var(--radius-md);
    box-shadow: var(--shadow-xs);
    font-size: 13px;
    font-weight: 600;
    color: var(--color-text-primary);
    cursor: pointer;
    transition: background var(--transition-fast), border-color var(--transition-fast), box-shadow var(--transition-fast);
  }

  .switcher-trigger:hover:not(:disabled),
  .switcher-trigger.open {
    background: var(--color-bg-solid, #ffffff);
    border-color: var(--color-border-focus);
    box-shadow: var(--shadow-sm);
  }

  .switcher-trigger:focus-visible {
    outline: 2px solid var(--color-border-focus);
    outline-offset: 1px;
  }

  .switcher-trigger:disabled {
    opacity: 0.7;
    cursor: wait;
  }

  .trigger-label {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .switcher-trigger :global(.caret) {
    flex: none;
    color: var(--color-text-secondary);
    transition: transform var(--transition-fast);
  }

  .switcher-trigger :global(.caret.open) {
    transform: rotate(180deg);
  }

  .switcher-menu {
    position: absolute;
    top: calc(100% + 8px);
    left: 0;
    z-index: 200;
    width: 300px;
    max-width: calc(100vw - 32px);
    background: var(--color-bg-solid, #ffffff);
    border: 1px solid var(--color-border-hover);
    border-radius: var(--radius-lg);
    box-shadow: var(--shadow-lg);
    overflow: hidden;
  }

  .search-box {
    position: relative;
    display: flex;
    align-items: center;
    padding: 10px;
    border-bottom: 1px solid var(--color-border);
  }

  .search-box :global(.search-icon) {
    position: absolute;
    left: 20px;
    color: var(--color-text-muted);
    pointer-events: none;
  }

  .search-input {
    width: 100%;
    padding: 7px 10px 7px 30px;
    font-size: 13px;
    color: var(--color-text-primary);
    background: var(--color-bg-secondary);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    outline: none;
  }

  .search-input:focus {
    border-color: var(--color-primary);
    background: var(--color-bg-solid, #ffffff);
  }

  .switcher-scroll {
    max-height: min(420px, 65vh);
    overflow-y: auto;
    padding: 6px;
  }

  .group-title {
    padding: 8px 8px 4px;
    font-size: 11px;
    font-weight: 600;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    color: var(--color-text-muted);
  }

  .item {
    width: 100%;
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 8px;
    background: transparent;
    border: none;
    border-radius: var(--radius-md);
    text-align: left;
    color: var(--color-text-primary);
    cursor: pointer;
    transition: background var(--transition-fast);
  }

  .item:hover {
    background: var(--color-bg-secondary);
  }

  .item.active {
    background: color-mix(in srgb, var(--color-primary) 10%, transparent);
  }

  .item:focus-visible {
    outline: 2px solid var(--color-border-focus);
    outline-offset: -1px;
  }

  .item-icon {
    flex: none;
    display: inline-flex;
    color: var(--color-text-muted);
  }

  .item.active .item-icon {
    color: var(--color-primary);
  }

  .item-body {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 1px;
  }

  .item-title {
    font-size: 13px;
    font-weight: 500;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .item.active .item-title {
    font-weight: 600;
  }

  .item-meta {
    font-size: 11.5px;
    color: var(--color-text-muted);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .badge-draft {
    flex: none;
    padding: 2px 6px;
    border-radius: 999px;
    background: var(--color-bg-tertiary);
    font-size: 10.5px;
    font-weight: 600;
    color: var(--color-text-secondary);
  }

  .item :global(.item-check) {
    flex: none;
    color: var(--color-primary);
  }

  .empty {
    margin: 0;
    padding: 18px 12px;
    font-size: 13px;
    color: var(--color-text-muted);
    text-align: center;
  }

  .switcher-trigger :global(.spin) {
    animation: spin 0.8s linear infinite;
  }

  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }
</style>
