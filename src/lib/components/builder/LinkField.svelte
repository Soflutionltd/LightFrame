<!--
  LIGHTFRAME - Champ lien intelligent : saisie libre (URL, ancre) ou choix rapide d'une page du site.
-->
<script lang="ts">
  import { Link2 } from '@lucide/svelte';
  import type { EditorNavPage } from '#lib/utils/editor-page-switcher.js';
  import { m } from '#lib/paraglide/messages.js';

  interface Props {
    id?: string;
    value: string;
    pages?: EditorNavPage[];
    placeholder?: string;
    onChange: (value: string) => void;
  }

  let { id = undefined, value = '', pages = [], placeholder = '', onChange }: Props = $props();

  let pageOptions = $derived(
    pages
      .filter((page) => !page.slug.startsWith('_'))
      .map((page) => {
        const href = page.isHomepage ? '/' : `/${page.slug.replace(/^\/+/, '')}`;
        const label = page.isHomepage ? `${page.title || m.pp_link_home()} (/)` : `${page.title || href} (${href})`;
        return { href, label };
      })
  );

  let selectedPageHref = $derived(pageOptions.some((opt) => opt.href === value) ? value : '');
</script>

<div class="link-field">
  <div class="link-input-wrap">
    <Link2 size={13} class="link-ico" />
    <input
      {id}
      type="text"
      class="link-input"
      {value}
      placeholder={placeholder || m.pp_link_placeholder()}
      oninput={(e) => onChange((e.currentTarget as HTMLInputElement).value)}
    />
  </div>

  {#if pageOptions.length > 0}
    <select
      class="link-pages-select"
      aria-label={m.pp_link_pages()}
      value={selectedPageHref}
      onchange={(e) => {
        const picked = (e.currentTarget as HTMLSelectElement).value;
        if (picked) onChange(picked);
      }}
    >
      <option value="">{m.pp_link_pages()}…</option>
      {#each pageOptions as opt (opt.href)}
        <option value={opt.href}>{opt.label}</option>
      {/each}
    </select>
  {/if}
</div>

<style>
  .link-field {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .link-input-wrap {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 0 9px;
    border: 1px solid var(--lf-border, #e2e8f0);
    border-radius: 7px;
    background: var(--lf-bg, #ffffff);
    color: var(--lf-muted, #64748b);
  }

  .link-input {
    flex: 1;
    min-width: 0;
    padding: 7px 0;
    border: 0;
    background: transparent;
    color: var(--lf-ink, #0f172a);
    font-size: 12px;
    outline: none;
  }

  .link-pages-select {
    width: 100%;
    padding: 6px 8px;
    border: 1px solid var(--lf-border, #e2e8f0);
    border-radius: 7px;
    background: var(--lf-surface, #f8fafc);
    color: var(--lf-ink, #0f172a);
    font-size: 11px;
    cursor: pointer;
  }
</style>
