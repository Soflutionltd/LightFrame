<!--
  LIGHTFRAME - Widget Panel Component
  Left sidebar with draggable widgets - Light Theme
-->
<script lang="ts">
  import type { WidgetDefinition } from '#lib/types/index.js';
  import { m } from '#lib/paraglide/messages.js';
  import { widgetDescription, widgetName } from '#lib/utils/widget-labels.js';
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
    Mail
  } from '#lib/components/icons.js';

  let {
    widgets = [],
    insertTargetLabel = m.ed_insert_root(),
    onaddWidget
  }: {
    widgets: WidgetDefinition[];
    /** Where click-to-add will insert (Gutenberg-style target). */
    insertTargetLabel?: string;
    onaddWidget?: (widget: WidgetDefinition) => void;
  } = $props();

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
  </div>

  <div class="insert-target" title={m.ed_insert_help()}>
    <span class="insert-label">{m.ed_insert_into()}</span>
    <span class="insert-value">{insertTargetLabel}</span>
  </div>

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
</aside>

<style>
  .widget-panel {
    width: 280px;
    background: var(--panel-bg);
    backdrop-filter: blur(var(--glass-blur));
    border-right: 1px solid var(--panel-border);
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }

  .panel-header {
    padding: 16px 20px;
    border-bottom: 1px solid var(--color-border);
  }

  .panel-header h2 {
    font-size: 13px;
    font-weight: 600;
    color: var(--color-text-muted);
    text-transform: uppercase;
    letter-spacing: 0.05em;
    margin: 0;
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
