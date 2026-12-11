<!--
  LIGHTFRAME - Tabs Widget
  Pure HTML + CSS radio-based tabs (zero client JS, 100% static-safe).
-->
<script lang="ts">
  import { blockStyle } from '#lib/utils/block-style.js';

  interface TabItem {
    label?: string;
    title?: string;
    content?: string;
  }

  let {
    items = [] as TabItem[],
    align = 'left',
    blockId = '',
    styles = {}
  }: {
    items?: TabItem[];
    align?: 'left' | 'center';
    blockId?: string;
    styles?: Record<string, string>;
  } = $props();

  let inlineStyles = $derived(blockStyle(styles));
  let safeItems = $derived(
    Array.isArray(items) && items.length > 0
      ? items.slice(0, 6)
      : [{ label: 'Onglet 1', title: '', content: '' }]
  );
  let groupName = $derived(
    `lf-tabs-${(blockId || 'default').replace(/[^a-zA-Z0-9_-]/g, '')}`
  );
</script>

<div class="lf-tabs" class:is-center={align === 'center'} style={inlineStyles}>
  {#each safeItems as item, idx (idx)}
    <input
      type="radio"
      name={groupName}
      id={`${groupName}-${idx}`}
      class="lf-tab-radio"
      checked={idx === 0}
    />
  {/each}

  <div class="lf-tab-bar" role="tablist">
    {#each safeItems as item, idx (idx)}
      <label class="lf-tab-btn" for={`${groupName}-${idx}`}>
        {item.label || `Tab ${idx + 1}`}
      </label>
    {/each}
  </div>

  <div class="lf-tab-panels">
    {#each safeItems as item, idx (idx)}
      <div class="lf-tab-panel" role="tabpanel">
        {#if item.title}
          <h3 class="lf-tab-heading">{item.title}</h3>
        {/if}
        <p class="lf-tab-content">{item.content || ''}</p>
      </div>
    {/each}
  </div>
</div>

<style>
  .lf-tabs {
    width: 100%;
    color: var(--site-text, #111111);
  }

  .lf-tab-radio {
    position: absolute;
    opacity: 0;
    pointer-events: none;
  }

  .lf-tab-bar {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    border-bottom: 1px solid var(--site-border, #e5e7eb);
    margin-bottom: 1.5rem;
  }

  .lf-tabs.is-center .lf-tab-bar {
    justify-content: center;
  }

  .lf-tab-btn {
    padding: 0.65rem 1.1rem;
    font-size: 0.95rem;
    font-weight: 500;
    color: var(--site-muted, #64748b);
    border-bottom: 2px solid transparent;
    margin-bottom: -1px;
    cursor: pointer;
    transition: color 150ms ease, border-color 150ms ease;
  }

  .lf-tab-btn:hover {
    color: var(--site-text, #111111);
  }

  .lf-tab-panel {
    display: none;
    line-height: 1.7;
  }

  .lf-tab-heading {
    margin: 0 0 0.75rem;
    font-family: var(--site-font-heading, inherit);
    font-size: 1.35rem;
  }

  .lf-tab-content {
    margin: 0;
    color: var(--site-muted, #52525b);
    white-space: pre-line;
  }

  /* Activation pure CSS pour 1 à 6 onglets */
  .lf-tab-radio:nth-of-type(1):checked ~ .lf-tab-bar .lf-tab-btn:nth-of-type(1),
  .lf-tab-radio:nth-of-type(2):checked ~ .lf-tab-bar .lf-tab-btn:nth-of-type(2),
  .lf-tab-radio:nth-of-type(3):checked ~ .lf-tab-bar .lf-tab-btn:nth-of-type(3),
  .lf-tab-radio:nth-of-type(4):checked ~ .lf-tab-bar .lf-tab-btn:nth-of-type(4),
  .lf-tab-radio:nth-of-type(5):checked ~ .lf-tab-bar .lf-tab-btn:nth-of-type(5),
  .lf-tab-radio:nth-of-type(6):checked ~ .lf-tab-bar .lf-tab-btn:nth-of-type(6) {
    color: var(--site-primary, #111111);
    border-bottom-color: var(--site-primary, #111111);
  }

  .lf-tab-radio:nth-of-type(1):checked ~ .lf-tab-panels .lf-tab-panel:nth-of-type(1),
  .lf-tab-radio:nth-of-type(2):checked ~ .lf-tab-panels .lf-tab-panel:nth-of-type(2),
  .lf-tab-radio:nth-of-type(3):checked ~ .lf-tab-panels .lf-tab-panel:nth-of-type(3),
  .lf-tab-radio:nth-of-type(4):checked ~ .lf-tab-panels .lf-tab-panel:nth-of-type(4),
  .lf-tab-radio:nth-of-type(5):checked ~ .lf-tab-panels .lf-tab-panel:nth-of-type(5),
  .lf-tab-radio:nth-of-type(6):checked ~ .lf-tab-panels .lf-tab-panel:nth-of-type(6) {
    display: block;
  }
</style>
