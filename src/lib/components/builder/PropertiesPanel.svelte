<!--
  LIGHTFRAME - Properties Panel Component
  Right sidebar for editing selected block properties - Light Theme
-->
<script lang="ts">
  import { m } from '#lib/paraglide/messages.js';
  import { optionLabel, propLabel, widgetName } from '#lib/utils/widget-labels.js';
  import type { Block, Device, Site } from '#lib/types/index.js';
  import type { EditorNavPage } from '#lib/utils/editor-page-switcher.js';
  import { getWidgetDefinition } from '#lib/utils/widgets.js';
  import { cleanRichDoc, plainToRichDoc, richDocHasFormatting } from '#lib/utils/rich-text.js';
  import { Copy, Trash2, Type, Palette, Settings } from '#lib/components/icons.js';
  import { BookmarkPlus, Database } from '@lucide/svelte';
  import ImageField from './ImageField.svelte';
  import LinkField from './LinkField.svelte';
  import ArrayFieldEditor from './ArrayFieldEditor.svelte';
  import StylePanel from './StylePanel.svelte';

  let {
    block,
    siteId = '',
    sitePages = [],
    globalStyles = undefined,
    activeDevice = 'desktop',
    onDeviceChange,
    onupdateProps,
    onupdateStyles,
    onupdateBlock,
    onsaveReusable,
    ondelete,
    onduplicate,
    lockedBy = null,
    deleteLocked = false,
    ontakeover
  }: {
    block: Block;
    siteId?: string;
    sitePages?: EditorNavPage[];
    globalStyles?: Site['global_styles'];
    activeDevice?: Device;
    onDeviceChange?: (device: Device) => void;
    onupdateProps?: (props: Record<string, unknown>) => void;
    onupdateStyles?: (styles: Record<string, string>) => void;
    onupdateBlock?: (updates: Partial<Block>) => void;
    onsaveReusable?: (name: string) => Promise<void> | void;
    ondelete?: () => void;
    onduplicate?: () => void;
    /** Quelqu'un d'autre a la main sur ce bloc : réglages en lecture seule, avec de quoi la prendre. */
    lockedBy?: string | null;
    /** Quelqu'un a la main sur ce bloc ou sur un bloc qu'il contient : pas de suppression. */
    deleteLocked?: boolean;
    ontakeover?: () => void;
  } = $props();

  let activeTab = $state<'content' | 'style'>('content');
  let savingReusable = $state(false);
  let reusableName = $state('');
  let showSaveReusable = $state(false);

  async function submitReusable() {
    const trimmed = reusableName.trim();
    if (!trimmed || !onsaveReusable) return;
    savingReusable = true;
    try {
      await onsaveReusable(trimmed);
      reusableName = '';
      showSaveReusable = false;
    } finally {
      savingReusable = false;
    }
  }

  function updateBinding(propKey: string, path: string) {
    const next = { ...(block.bindings ?? {}) };
    const cleaned = path.trim();
    if (cleaned) {
      next[propKey] = { kind: 'field', path: cleaned };
    } else {
      delete next[propKey];
    }
    onupdateBlock?.({ bindings: Object.keys(next).length ? next : undefined });
  }

  let widgetDef = $derived(
    getWidgetDefinition(block.component.toLowerCase())
  );

  let bindableProps = $derived(
    (widgetDef?.propsSchema ?? []).filter((s) =>
      ['text', 'textarea', 'image', 'link', 'number'].includes(s.type)
    )
  );

  /**
   * Paragraphe mis en forme sur place (gras, liens, listes) : son texte brut ne peut plus être
   * réécrit ici sans perdre la mise en forme, il se modifie dans la page.
   */
  let richParagraph = $derived.by(() => {
    if (block.component !== 'Text' || !block.props.contentDoc) return false;
    try {
      return richDocHasFormatting(cleanRichDoc(block.props.contentDoc));
    } catch {
      return false;
    }
  });

  function handlePropChange(key: string, value: unknown) {
    // Paragraphe sans mise en forme mais déjà en document : les deux formes restent d'accord.
    if (block.component === 'Text' && key === 'content' && block.props.contentDoc && typeof value === 'string') {
      onupdateProps?.({ content: value, contentDoc: value.trim() ? plainToRichDoc(value) : null });
      return;
    }
    onupdateProps?.({ [key]: value });
  }

  /** Retire la mise en forme : le paragraphe redevient un texte simple, modifiable ici. */
  function dropFormatting() {
    const content = typeof block.props.content === 'string' ? block.props.content : '';
    onupdateProps?.({ content, contentDoc: null });
  }

  function handleStylesUpdate(styles: Record<string, string>) {
    onupdateStyles?.(styles);
  }

  function handleBlockUpdate(updates: Partial<Block>) {
    onupdateBlock?.(updates);
  }
</script>

<aside class="properties-panel">
  <!-- Header -->
  <div class="panel-header">
    <h2>{widgetName(block.component)}</h2>
    <div class="header-actions">
      {#if onsaveReusable && block.component !== 'SyncedPart'}
        <button
          type="button"
          class="action-btn"
          onclick={() => {
            showSaveReusable = !showSaveReusable;
            reusableName = widgetName(block.component);
          }}
          title={m.pp_save_reusable()}
        >
          <BookmarkPlus size={16} />
        </button>
      {/if}
      <button class="action-btn" onclick={onduplicate} title={m.common_duplicate()}>
        <Copy size={16} />
      </button>
      <button class="action-btn delete" onclick={ondelete} title={m.common_delete()} disabled={Boolean(lockedBy) || deleteLocked}>
        <Trash2 size={16} />
      </button>
    </div>
  </div>

  {#if showSaveReusable && onsaveReusable}
    <form
      class="reusable-bar"
      onsubmit={(e) => {
        e.preventDefault();
        void submitReusable();
      }}
    >
      <input
        type="text"
        class="field-input"
        bind:value={reusableName}
        placeholder={m.pp_reusable_name_placeholder()}
        aria-label={m.pp_save_reusable()}
      />
      <button type="submit" class="reusable-save-btn" disabled={savingReusable || !reusableName.trim()}>
        {m.common_save()}
      </button>
    </form>
  {/if}

  {#if lockedBy}
    <div class="lock-banner" role="status">
      <div class="lock-text">
        <strong>{m.collab_lock_held_by({ name: lockedBy })}</strong>
        <span>{m.collab_lock_hint()}</span>
      </div>
      <button type="button" class="lock-take" onclick={ontakeover}>{m.collab_lock_take()}</button>
    </div>
  {/if}

  <!-- Tabs -->
  <div class="tabs">
    <button
      class="tab"
      class:active={activeTab === 'content'}
      onclick={() => activeTab = 'content'}
    >
      <Type size={14} />
      {m.common_content()}
    </button>
    <button
      class="tab"
      class:active={activeTab === 'style'}
      onclick={() => activeTab = 'style'}
    >
      <Palette size={14} />
      {m.pp_style()}
    </button>
  </div>

  <!-- Content -->
  <div class="panel-content" inert={Boolean(lockedBy)} class:locked={Boolean(lockedBy)}>
    {#if activeTab === 'content'}
      {#if widgetDef?.propsSchema && widgetDef.propsSchema.length > 0}
        <div class="fields">
          {#each widgetDef.propsSchema as schema}
            <div class="field">
              <label class="field-label" for={schema.key}>{propLabel(widgetDef.id, schema)}</label>
              {#if schema.type === 'text'}
                <input
                  id={schema.key}
                  type="text"
                  class="field-input"
                  value={block.props[schema.key] ?? schema.default ?? ''}
                  oninput={(e) => handlePropChange(schema.key, e.currentTarget.value)}
                  placeholder={schema.placeholder}
                />
              {:else if schema.type === 'textarea' && schema.key === 'content' && richParagraph}
                <div class="rich-note" id={schema.key}>
                  <p>{m.pp_text_rich_note()}</p>
                  <button type="button" class="rich-note-action" onclick={dropFormatting}>
                    {m.pp_text_rich_plain()}
                  </button>
                </div>
              {:else if schema.type === 'textarea'}
                <textarea
                  id={schema.key}
                  class="field-textarea"
                  value={String(block.props[schema.key] ?? schema.default ?? '')}
                  oninput={(e) => handlePropChange(schema.key, e.currentTarget.value)}
                  placeholder={schema.placeholder}
                  rows="4"
                ></textarea>
              {:else if schema.type === 'number'}
                <input
                  id={schema.key}
                  type="number"
                  class="field-input"
                  value={block.props[schema.key] ?? schema.default ?? 0}
                  oninput={(e) => handlePropChange(schema.key, Number(e.currentTarget.value))}
                  min={schema.min}
                  max={schema.max}
                  step={schema.step}
                />
              {:else if schema.type === 'select' && schema.options}
                <select
                  id={schema.key}
                  class="field-select"
                  value={block.props[schema.key] ?? schema.default}
                  onchange={(e) => handlePropChange(schema.key, e.currentTarget.value)}
                >
                  {#each schema.options as option}
                    <option value={option.value}>{optionLabel(widgetDef.id, schema.key, option)}</option>
                  {/each}
                </select>
              {:else if schema.type === 'toggle'}
                <label class="toggle">
                  <input
                    type="checkbox"
                    checked={Boolean(block.props[schema.key] ?? schema.default ?? false)}
                    onchange={(e) => handlePropChange(schema.key, e.currentTarget.checked)}
                  />
                  <span class="toggle-slider"></span>
                </label>
              {:else if schema.type === 'color'}
                <div class="color-field">
                  <input
                    type="color"
                    class="color-picker"
                    value={block.props[schema.key] ?? schema.default ?? '#000000'}
                    oninput={(e) => handlePropChange(schema.key, e.currentTarget.value)}
                  />
                  <input
                    id={schema.key}
                    type="text"
                    class="color-text"
                    value={block.props[schema.key] ?? schema.default ?? ''}
                    oninput={(e) => handlePropChange(schema.key, e.currentTarget.value)}
                  />
                </div>
              {:else if schema.type === 'image'}
                <ImageField
                  id={schema.key}
                  value={String(block.props[schema.key] ?? schema.default ?? '')}
                  {siteId}
                  placeholder={m.pp_image_placeholder()}
                  onChange={(url, alt) => {
                    handlePropChange(schema.key, url);
                    if (
                      alt &&
                      !block.props.alt &&
                      widgetDef?.propsSchema.some((s) => s.key === 'alt')
                    ) {
                      handlePropChange('alt', alt);
                    }
                  }}
                />
              {:else if schema.type === 'link'}
                <LinkField
                  id={schema.key}
                  value={String(block.props[schema.key] ?? schema.default ?? '')}
                  pages={sitePages}
                  placeholder={m.pp_link_placeholder()}
                  onChange={(href) => handlePropChange(schema.key, href)}
                />
              {:else if schema.type === 'array'}
                <ArrayFieldEditor
                  value={block.props[schema.key] ?? schema.default ?? []}
                  itemSchema={schema.itemSchema}
                  itemLabelKey={schema.itemLabelKey}
                  {siteId}
                  pages={sitePages}
                  onChange={(next) => handlePropChange(schema.key, next)}
                />
              {/if}
              {#if schema.key === 'recipientEmail'}
                <p class="field-hint">{m.pp_recipient_email_hint()}</p>
              {/if}
            </div>
          {/each}

          {#if onupdateBlock && bindableProps.length > 0}
            <details class="bindings-sec">
              <summary class="bindings-summary">
                <Database size={13} />
                <span>{m.pp_bindings_title()}</span>
              </summary>
              <p class="field-hint">{m.pp_bindings_hint()}</p>
              <div class="bindings-list">
                {#each bindableProps as schema (schema.key)}
                  {@const bindId = `bind-${schema.key}`}
                  <div class="field">
                    <label class="field-label" for={bindId}>{propLabel(widgetDef.id, schema)}</label>
                    <input
                      id={bindId}
                      type="text"
                      class="field-input"
                      value={block.bindings?.[schema.key]?.path ?? ''}
                      placeholder="item.title"
                      oninput={(e) => updateBinding(schema.key, e.currentTarget.value)}
                    />
                  </div>
                {/each}
              </div>
            </details>
          {/if}
        </div>
      {:else}
        <div class="empty-message">
          <Settings size={24} />
          <p>{m.pp_no_props()}</p>
        </div>
      {/if}

    {:else if activeTab === 'style'}
      <StylePanel
        {block}
        {globalStyles}
        {activeDevice}
        {onDeviceChange}
        onUpdateStyles={handleStylesUpdate}
        onUpdateBlock={handleBlockUpdate}
      />
    {/if}
  </div>
</aside>

<style>
  .properties-panel {
    width: 100%;
    flex: 1;
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }

  .panel-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 16px 20px;
    border-bottom: 1px solid var(--color-border);
  }

  .panel-header h2 {
    font-size: 14px;
    font-weight: 600;
    color: var(--color-text-primary);
    margin: 0;
  }

  .header-actions {
    display: flex;
    gap: 8px;
  }

  .action-btn {
    width: 32px;
    height: 32px;
    display: flex;
    align-items: center;
    justify-content: center;
    background: var(--color-bg-primary);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    color: var(--color-text-secondary);
    cursor: pointer;
    transition: all var(--transition-fast);
    box-shadow: var(--shadow-xs);
  }

  .action-btn:hover {
    background: var(--color-bg-tertiary);
    color: var(--color-text-primary);
  }

  .action-btn.delete:hover {
    background: var(--color-error-bg);
    border-color: var(--color-error);
    color: var(--color-error);
  }

  .action-btn:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }

  .lock-banner {
    display: flex;
    align-items: center;
    gap: 12px;
    margin: 12px 16px 0;
    padding: 10px 12px;
    background: var(--color-bg-secondary);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
  }

  .lock-text {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
    flex: 1;
    font-size: 12px;
    color: var(--color-text-secondary);
  }

  .lock-text strong {
    font-size: 13px;
    color: var(--color-text-primary);
    overflow-wrap: anywhere;
  }

  .lock-take {
    flex-shrink: 0;
    padding: 6px 10px;
    font-size: 12px;
    font-weight: 600;
    color: var(--color-text-primary);
    background: var(--color-bg-primary);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    cursor: pointer;
    box-shadow: var(--shadow-xs);
  }

  .lock-take:hover {
    background: var(--color-bg-tertiary);
  }

  .panel-content.locked {
    opacity: 0.55;
  }

  .tabs {
    display: flex;
    padding: 0 16px;
    border-bottom: 1px solid var(--color-border);
  }

  .tab {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 12px 16px;
    background: none;
    border: none;
    border-bottom: 2px solid transparent;
    color: var(--color-text-muted);
    font-size: 13px;
    font-weight: 500;
    cursor: pointer;
    transition: all var(--transition-fast);
  }

  .tab:hover {
    color: var(--color-text-secondary);
  }

  .tab.active {
    color: var(--color-primary);
    border-bottom-color: var(--color-primary);
  }

  .panel-content {
    flex: 1;
    overflow-y: auto;
    padding: 16px;
  }

  .fields {
    display: flex;
    flex-direction: column;
    gap: 16px;
  }

  .field {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .field-label {
    font-size: 12px;
    font-weight: 500;
    color: var(--color-text-secondary);
  }

  .field-input,
  .field-textarea,
  .field-select {
    width: 100%;
    padding: 10px 12px;
    background: var(--color-bg-primary);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    color: var(--color-text-primary);
    font-size: 14px;
    outline: none;
    transition: all var(--transition-fast);
    box-shadow: var(--shadow-xs);
  }

  .field-input:focus,
  .field-textarea:focus,
  .field-select:focus {
    border-color: var(--color-primary);
    box-shadow: 0 0 0 3px color-mix(in srgb, var(--color-primary) 10%, transparent);
  }

  .field-input::placeholder,
  .field-textarea::placeholder {
    color: var(--color-text-muted);
  }

  .rich-note {
    display: grid;
    gap: 8px;
    padding: 12px;
    border: 1px solid var(--color-border);
    border-radius: 8px;
    background: var(--color-bg-secondary, transparent);
    font-size: 13px;
    line-height: 1.5;
    color: var(--color-text-secondary);
  }

  .rich-note p {
    margin: 0;
  }

  .rich-note-action {
    justify-self: start;
    padding: 6px 10px;
    border: 1px solid var(--color-border);
    border-radius: 6px;
    background: transparent;
    color: var(--color-text-primary);
    font: inherit;
    cursor: pointer;
  }

  .rich-note-action:hover {
    border-color: var(--color-border-hover);
  }

  .field-textarea {
    resize: vertical;
    min-height: 80px;
  }

  .field-select {
    cursor: pointer;
  }

  .color-field {
    display: flex;
    gap: 8px;
  }

  .color-picker {
    width: 44px;
    height: 44px;
    padding: 4px;
    background: var(--color-bg-primary);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    cursor: pointer;
    box-shadow: var(--shadow-xs);
  }

  .color-picker::-webkit-color-swatch-wrapper {
    padding: 0;
  }

  .color-picker::-webkit-color-swatch {
    border: none;
    border-radius: 4px;
  }

  .color-text {
    flex: 1;
    padding: 10px 12px;
    background: var(--color-bg-primary);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    color: var(--color-text-primary);
    font-size: 14px;
    outline: none;
    box-shadow: var(--shadow-xs);
  }

  .color-text:focus {
    border-color: var(--color-primary);
    box-shadow: 0 0 0 3px color-mix(in srgb, var(--color-primary) 10%, transparent);
  }

  .toggle {
    position: relative;
    display: inline-block;
    width: 48px;
    height: 26px;
    cursor: pointer;
  }

  .toggle input {
    opacity: 0;
    width: 0;
    height: 0;
  }

  .toggle-slider {
    position: absolute;
    inset: 0;
    background: var(--color-bg-tertiary);
    border: 1px solid var(--color-border);
    border-radius: 13px;
    transition: all var(--transition-normal);
  }

  .toggle-slider::before {
    content: '';
    position: absolute;
    width: 20px;
    height: 20px;
    left: 2px;
    top: 2px;
    background: white;
    border-radius: 50%;
    transition: all var(--transition-normal);
    box-shadow: var(--shadow-sm);
  }

  .toggle input:checked + .toggle-slider {
    background: var(--color-primary);
    border-color: var(--color-primary);
  }

  .toggle input:checked + .toggle-slider::before {
    transform: translateX(22px);
  }

  .empty-message {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 12px;
    padding: 40px 20px;
    color: var(--color-text-muted);
    text-align: center;
  }

  .empty-message p {
    margin: 0;
    font-size: 14px;
  }

  .field-hint {
    margin: 4px 0 0;
    font-size: 11px;
    line-height: 1.4;
    color: var(--color-text-muted);
  }

  .reusable-bar {
    display: flex;
    gap: 6px;
    padding: 10px 14px;
    border-bottom: 1px solid var(--color-border);
    background: var(--color-bg-secondary, #f8fafc);
  }

  .reusable-save-btn {
    padding: 0 12px;
    border: 0;
    border-radius: 7px;
    background: var(--color-primary);
    color: var(--color-on-primary, #ffffff);
    font-size: 12px;
    font-weight: 600;
    cursor: pointer;
    white-space: nowrap;
  }

  .reusable-save-btn:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  .bindings-sec {
    margin-top: 8px;
    padding-top: 10px;
    border-top: 1px solid var(--color-border);
  }

  .bindings-summary {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 12px;
    font-weight: 600;
    color: var(--color-text-secondary);
    cursor: pointer;
    list-style: none;
  }

  .bindings-summary::-webkit-details-marker {
    display: none;
  }

  .bindings-list {
    display: flex;
    flex-direction: column;
    gap: 10px;
    margin-top: 10px;
  }
</style>
