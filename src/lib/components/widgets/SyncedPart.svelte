<!--
  LIGHTFRAME - SyncedPart Widget
  References a reusable saved component by `componentSlug`.
  Rendered with its live synced blocks by `SitePage.svelte`; displays a clean badge
  when rendered standalone or when the slug is not yet assigned.
-->
<script lang="ts">
  import type { Snippet } from 'svelte';
  import { blockStyle } from '#lib/utils/block-style.js';

  let {
    componentSlug = '',
    label = '',
    styles = {},
    children
  }: {
    componentSlug?: string;
    label?: string;
    styles?: Record<string, string>;
    children?: Snippet;
  } = $props();

  let inlineStyles = $derived(blockStyle(styles));
</script>

<div class="lf-synced" style={inlineStyles} data-lf-synced={componentSlug || undefined}>
  {#if children}
    {@render children()}
  {:else}
    <div class="lf-synced-placeholder">
      <span>{label || componentSlug || 'SyncedPart'}</span>
    </div>
  {/if}
</div>

<style>
  .lf-synced {
    width: 100%;
  }

  .lf-synced-placeholder {
    padding: 1.5rem;
    border: 1px dashed var(--site-border, #cbd5e1);
    border-radius: 10px;
    text-align: center;
    color: var(--site-muted, #64748b);
    font-size: 0.9rem;
  }
</style>
