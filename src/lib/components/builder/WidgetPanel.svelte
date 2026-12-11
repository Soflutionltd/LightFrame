<!--
  LIGHTFRAME - Widget Panel Component
  Left sidebar with draggable widgets - Light Theme
-->
<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { WidgetDefinition } from '#lib/types/index.js';
  import { m } from '#lib/paraglide/messages.js';
  import { widgetDescription, widgetName } from '#lib/utils/widget-labels.js';
  import { SECTION_PATTERNS, type SectionPattern } from '#lib/utils/section-patterns.js';
  import {
    Layout,
    Box,
    Type,
    AlignLeft,
    Image,
    MousePointerClick,
    MoveVertical,
    Minus,
    LayoutTemplate,
    Search,
    SearchX,
    List,
    FileText,
    LayoutGrid,
    Columns,
    Images,
    Mail,
    Sparkles
  } from '#lib/components/icons.js';

  let {
    widgets = [],
    insertTargetLabel = m.ed_insert_root(),
    reusableComponents = [],
    panelMode = $bindable<'blocks' | 'patterns' | 'ai'>('blocks'),
    aiPanel,
    onaddWidget,
    onaddPattern,
    onaddReusable
  }: {
    widgets: WidgetDefinition[];
    /** Where click-to-add will insert (Gutenberg-style target). */
    insertTargetLabel?: string;
    reusableComponents?: Array<{ id: string; slug: string; name: string }>;
    panelMode?: 'blocks' | 'patterns' | 'ai';
    aiPanel?: Snippet;
    onaddWidget?: (widget: WidgetDefinition) => void;
    onaddPattern?: (patternId: string) => void;
    onaddReusable?: (component: { slug: string; name: string }) => void;
  } = $props();

  function patternLabel(key: SectionPattern['labelKey']): string {
    return m[key]();
  }

  // Icon mapping
  const iconMap: Record<string, typeof Box> = {
    'layout': Layout,
    'box': Box,
    'type': Type,
    'align-left': AlignLeft,
    'image': Image,
    'mouse-pointer-click': MousePointerClick,
    'move-vertical': MoveVertical,
    'minus': Minus,
    'layout-template': LayoutTemplate,
    'list': List,
    'file-text': FileText,
    'layout-grid': LayoutGrid,
    'columns': Columns,
    'images': Images,
    'mail': Mail,
    'search': Search
  };

  const categoryLabels: Record<string, () => string> = {
    layout: m.ed_cat_layout,
    basic: m.ed_cat_basic,
    media: m.ed_cat_media,
    content: m.ed_cat_content,
    forms: m.ed_cat_forms,
    navigation: m.ed_cat_navigation
  };

  function getIcon(iconName: string) {
    return iconMap[iconName] || Box;
  }

  // Group widgets by category
  function groupByCategory(widgetList: WidgetDefinition[]): Record<string, WidgetDefinition[]> {
    const result: Record<string, WidgetDefinition[]> = {};
    for (const widget of widgetList) {
      if (!result[widget.category]) {
        result[widget.category] = [];
      }
      result[widget.category].push(widget);
    }
    return result;
  }

  let categories = $derived(groupByCategory(widgets));

  let searchQuery = $state('');

  let filteredCategories = $derived.by(() => {
    if (!searchQuery) return categories;
    
    const query = searchQuery.toLowerCase();
    const filtered: Record<string, WidgetDefinition[]> = {};
    
    for (const [category, categoryWidgets] of Object.entries(categories)) {
      const matchingWidgets = categoryWidgets.filter((w) =>
        w.name.toLowerCase().includes(query) ||
        widgetName(w.id).toLowerCase().includes(query) ||
        widgetDescription(w)?.toLowerCase().includes(query)
      );
      if (matchingWidgets.length > 0) {
        filtered[category] = matchingWidgets;
      }
    }
    
    return filtered;
  });

  function handleDragStart(e: DragEvent, widget: WidgetDefinition) {
    const payload = JSON.stringify(widget);
    // text/plain est obligatoire : sans lui, WebKit n'amorce pas le drag.
    e.dataTransfer?.setData('text/plain', payload);
    e.dataTransfer?.setData('widget', payload);
    e.dataTransfer!.effectAllowed = 'copy';
  }
</script>

<aside class="widget-panel">
  <!-- Header -->
  <div class="panel-header">
    <h2>{m.ed_widgets()}</h2>
    {#if onaddPattern || aiPanel}
      <div class="mode-stack" role="tablist">
        {#if onaddPattern}
          <div class="mode-switch">
            <button
              type="button"
              role="tab"
              aria-selected={panelMode === 'blocks'}
              class="mode-tab"
              class:active={panelMode === 'blocks'}
              onclick={() => (panelMode = 'blocks')}
            >
              {m.ed_tab_blocks()}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={panelMode === 'patterns'}
              class="mode-tab"
              class:active={panelMode === 'patterns'}
              onclick={() => (panelMode = 'patterns')}
            >
              {m.ed_tab_patterns()}
            </button>
          </div>
        {/if}
        {#if aiPanel}
          <button
            type="button"
            role="tab"
            aria-selected={panelMode === 'ai'}
            class="ai-mode-tab"
            class:active={panelMode === 'ai'}
            onclick={() => (panelMode = 'ai')}
          >
            <Sparkles size={14} weight="duotone" />
            <span>{m.ed_tab_ai()}</span>
          </button>
        {/if}
      </div>
    {/if}
  </div>

  {#if aiPanel}
    <div class="ai-panel-slot" class:hidden={panelMode !== 'ai'}>
      {@render aiPanel()}
    </div>
  {/if}

  {#if panelMode !== 'ai'}
    <div class="insert-target" title={m.ed_insert_help()}>
      <span class="insert-label">{m.ed_insert_into()}</span>
      <span class="insert-value">{insertTargetLabel}</span>
    </div>
  {/if}

  {#if panelMode === 'patterns'}
    <div class="panel-content">
      {#if reusableComponents.length > 0 && onaddReusable}
        <div class="category">
          <h3 class="category-title">{m.ed_reusable_title()}</h3>
          <div class="pattern-list">
            {#each reusableComponents as comp (comp.id)}
              <button
                type="button"
                class="pattern-card"
                onclick={() => onaddReusable?.(comp)}
              >
                <Box size={16} />
                <span>{comp.name}</span>
              </button>
            {/each}
          </div>
        </div>
      {/if}

      <div class="category">
        <h3 class="category-title">{m.ed_tab_patterns()}</h3>
        <div class="pattern-list">
          {#each SECTION_PATTERNS as pattern (pattern.id)}
            <button
              type="button"
              class="pattern-card"
              onclick={() => onaddPattern?.(pattern.id)}
            >
              <LayoutTemplate size={16} />
              <span>{patternLabel(pattern.labelKey)}</span>
            </button>
          {/each}
        </div>
      </div>
    </div>
  {:else if panelMode === 'blocks'}
    <!-- Search -->
    <div class="search-container">
      <Search size={16} class="search-icon" />
      <input
        type="text"
        placeholder={m.ed_widget_search()}
        bind:value={searchQuery}
        class="search-input"
      />
    </div>

    <!-- Widget List -->
    <div class="panel-content">
      {#each Object.entries(filteredCategories) as [category, categoryWidgets] (category)}
        <div class="category">
          <h3 class="category-title">{categoryLabels[category]?.() ?? category}</h3>
          <div class="widget-grid">
            {#each categoryWidgets as widget (widget.id)}
              {@const WidgetIcon = getIcon(widget.icon)}
              <button
                class="widget-item"
                draggable="true"
                ondragstart={(e) => handleDragStart(e, widget)}
                onclick={() => onaddWidget?.(widget)}
                title={widgetDescription(widget)}
              >
                <div class="widget-icon">
                  <WidgetIcon size={20} />
                </div>
                <span class="widget-name">{widgetName(widget.id)}</span>
              </button>
            {/each}
          </div>
        </div>
      {/each}

      {#if Object.keys(filteredCategories).length === 0}
        <div class="no-results">
          <SearchX size={32} />
          <p>{m.ed_widget_none()}</p>
        </div>
      {/if}
    </div>
  {/if}
</aside>

<style>
  .widget-panel {
    width: 100%;
    flex: 1;
    min-height: 0;
    background: var(--panel-bg);
    backdrop-filter: blur(var(--glass-blur));
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }

  .panel-header {
    padding: 14px 16px;
    border-bottom: 1px solid var(--color-border);
    flex-shrink: 0;
  }

  .panel-header h2 {
    font-size: 12px;
    font-weight: 600;
    color: var(--color-text-muted);
    text-transform: uppercase;
    letter-spacing: 0.05em;
    margin: 0;
  }

  .mode-stack {
    display: flex;
    flex-direction: column;
    gap: 6px;
    margin-top: 10px;
  }

  .mode-switch {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 4px;
    padding: 3px;
    border-radius: 8px;
    background: var(--color-bg-secondary, #f1f5f9);
    border: 1px solid var(--color-border);
  }

  .mode-tab {
    padding: 5px 8px;
    border: 0;
    border-radius: 6px;
    background: transparent;
    color: var(--color-text-muted);
    font-size: 12px;
    font-weight: 500;
    cursor: pointer;
    transition: background-color 140ms ease, color 140ms ease;
  }

  .mode-tab.active {
    background: var(--color-bg-primary, #ffffff);
    color: var(--color-text-primary);
    box-shadow: var(--shadow-xs);
  }

  .ai-mode-tab {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    width: 100%;
    padding: 8px 10px;
    border-radius: 8px;
    border: 1px solid var(--color-border);
    background: var(--color-bg-secondary, #f1f5f9);
    color: var(--color-text-primary);
    font-size: 12px;
    font-weight: 600;
    cursor: pointer;
    transition: background-color 140ms ease, border-color 140ms ease, color 140ms ease, box-shadow 140ms ease;
  }

  .ai-mode-tab:hover {
    border-color: color-mix(in srgb, var(--color-primary) 45%, var(--color-border));
    color: var(--color-primary);
  }

  .ai-mode-tab.active {
    background: color-mix(in srgb, var(--color-primary) 12%, var(--color-bg-primary, #ffffff));
    border-color: color-mix(in srgb, var(--color-primary) 50%, transparent);
    color: var(--color-primary);
    box-shadow: var(--shadow-xs);
  }

  .ai-panel-slot {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }

  .ai-panel-slot.hidden {
    display: none;
  }

  .pattern-list {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .pattern-card {
    display: flex;
    align-items: center;
    gap: 10px;
    width: 100%;
    padding: 11px 12px;
    border: 1px solid var(--color-border);
    border-radius: 10px;
    background: var(--color-bg-primary, #ffffff);
    color: var(--color-text-primary);
    font-size: 13px;
    font-weight: 500;
    text-align: left;
    cursor: pointer;
    transition: border-color 140ms ease, transform 140ms ease;
  }

  .pattern-card:hover {
    border-color: var(--color-primary);
    transform: translateY(-1px);
  }

  .insert-target {
    margin: 0 16px 4px;
    padding: 10px 12px;
    border-radius: 10px;
    background: var(--color-primary-50);
    border: 1px solid color-mix(in srgb, var(--color-primary) 20%, transparent);
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .insert-label {
    font-size: 10px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: var(--color-text-muted);
  }

  .insert-value {
    font-size: 13px;
    font-weight: 600;
    color: var(--color-primary);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .search-container {
    position: relative;
    padding: 12px 16px;
    border-bottom: 1px solid var(--color-border);
  }

  .search-container :global(.search-icon) {
    position: absolute;
    left: 28px;
    top: 50%;
    transform: translateY(-50%);
    color: var(--color-text-muted);
    pointer-events: none;
  }

  .search-input {
    width: 100%;
    padding: 10px 12px 10px 36px;
    background: var(--color-bg-primary);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    color: var(--color-text-primary);
    font-size: 14px;
    outline: none;
    transition: all var(--transition-fast);
    box-shadow: var(--shadow-xs);
  }

  .search-input::placeholder {
    color: var(--color-text-muted);
  }

  .search-input:focus {
    border-color: var(--color-primary);
    box-shadow: 0 0 0 3px color-mix(in srgb, var(--color-primary) 10%, transparent);
  }

  .panel-content {
    flex: 1;
    overflow-y: auto;
    padding: 16px;
  }

  .category {
    margin-bottom: 24px;
  }

  .category:last-child {
    margin-bottom: 0;
  }

  .category-title {
    font-size: 11px;
    font-weight: 600;
    color: var(--color-text-muted);
    text-transform: uppercase;
    letter-spacing: 0.05em;
    margin: 0 0 12px 0;
  }

  .widget-grid {
    display: grid;
    grid-template-columns: repeat(2, 1fr);
    gap: 8px;
  }

  .widget-item {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
    padding: 14px 8px;
    background: var(--color-bg-primary);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-lg);
    cursor: grab;
    transition: all var(--transition-fast);
    color: var(--color-text-secondary);
    box-shadow: var(--shadow-xs);
  }

  .widget-item:hover {
    background: var(--color-bg-primary);
    border-color: var(--color-primary);
    color: var(--color-text-primary);
    transform: translateY(-2px);
    box-shadow: var(--shadow-md), var(--shadow-glow);
  }

  .widget-item:active {
    cursor: grabbing;
    transform: scale(0.98);
  }

  .widget-icon {
    width: 40px;
    height: 40px;
    display: flex;
    align-items: center;
    justify-content: center;
    background: var(--color-primary-50);
    border-radius: var(--radius-md);
    color: var(--color-primary);
  }

  .widget-name {
    font-size: 12px;
    font-weight: 500;
    text-align: center;
  }

  .no-results {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 12px;
    padding: 40px 20px;
    color: var(--color-text-muted);
    text-align: center;
  }

  .no-results p {
    margin: 0;
    font-size: 14px;
  }
</style>
