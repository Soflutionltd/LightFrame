<!--
  LIGHTFRAME - Properties Panel Component
  Right sidebar for editing selected block properties - Light Theme
-->
<script lang="ts">
  import { m } from '#lib/paraglide/messages.js';
  import { optionLabel, propLabel, widgetName } from '#lib/utils/widget-labels.js';
  import type { Block, PropSchema } from '#lib/types/index.js';
  import { getWidgetDefinition } from '#lib/utils/widgets.js';
  import { cleanRichDoc, plainToRichDoc, richDocHasFormatting } from '#lib/utils/rich-text.js';
  import { Copy, Trash2, Type, Palette, Settings } from '#lib/components/icons.js';

  let {
    block,
    onupdateProps,
    onupdateStyles,
    ondelete,
    onduplicate,
    lockedBy = null,
    deleteLocked = false,
    ontakeover
  }: {
    block: Block;
    onupdateProps?: (props: Record<string, unknown>) => void;
    onupdateStyles?: (styles: Record<string, string>) => void;
    ondelete?: () => void;
    onduplicate?: () => void;
    /** Quelqu'un d'autre a la main sur ce bloc : réglages en lecture seule, avec de quoi la prendre. */
    lockedBy?: string | null;
    /** Quelqu'un a la main sur ce bloc ou sur un bloc qu'il contient : pas de suppression. */
    deleteLocked?: boolean;
    ontakeover?: () => void;
  } = $props();

  let activeTab = $state<'content' | 'style'>('content');
  let advancedOpen = $state(false);

  let widgetDef = $derived(
    getWidgetDefinition(block.component.toLowerCase())
  );

  // Préréglages d'espacement (vertical · horizontal). Le design reste cohérent
  // quoi que choisisse l'utilisateur ; les valeurs exactes restent éditables
  // dans la section « Avancé ».
  const paddingPresets = [
    { label: m.pp_none, value: '0' },
    { label: m.pp_compact, value: '24px' },
    { label: m.pp_normal, value: '48px 24px' },
    { label: m.pp_wide, value: '80px 40px' },
    { label: m.pp_extra_wide, value: '120px 40px' }
  ];

  const bgPresets = [
    { label: m.pp_none, value: '', preview: 'transparent' },
    { label: m.pp_white, value: '#ffffff', preview: '#ffffff' },
    { label: m.pp_light, value: '#f5f5f4', preview: '#f5f5f4' },
    { label: m.pp_dark, value: '#111111', preview: '#111111' }
  ];

  const alignOptions = [
    { label: m.pp_left, value: 'left' },
    { label: m.pp_center, value: 'center' },
    { label: m.pp_right, value: 'right' }
  ];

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

  function handleStyleChange(key: string, value: string) {
    onupdateStyles?.({ [key]: value });
  }
</script>

<aside class="properties-panel">
  <!-- Header -->
  <div class="panel-header">
    <h2>{widgetName(block.component)}</h2>
    <div class="header-actions">
      <button class="action-btn" onclick={onduplicate} title={m.common_duplicate()}>
        <Copy size={16} />
      </button>
      <button class="action-btn delete" onclick={ondelete} title={m.common_delete()} disabled={Boolean(lockedBy) || deleteLocked}>
        <Trash2 size={16} />
      </button>
    </div>
  </div>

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
              {:else if schema.type === 'image' || schema.type === 'link'}
                <input
                  id={schema.key}
                  type="text"
                  class="field-input"
                  value={block.props[schema.key] ?? schema.default ?? ''}
                  oninput={(e) => handlePropChange(schema.key, e.currentTarget.value)}
                  placeholder={schema.type === 'image' ? m.pp_image_placeholder() : m.pp_link_placeholder()}
                />
              {:else if schema.type === 'array'}
                <textarea
                  id={schema.key}
                  class="field-textarea"
                  rows="8"
                  spellcheck="false"
                  value={JSON.stringify(block.props[schema.key] ?? schema.default ?? [], null, 2)}
                  onblur={(e) => {
                    try {
                      const parsed = JSON.parse(e.currentTarget.value);
                      if (Array.isArray(parsed)) {
                        handlePropChange(schema.key, parsed);
                      }
                    } catch {
                      /* invalid JSON — leave props unchanged */
                    }
                  }}
                ></textarea>
              {/if}
            </div>
          {/each}
        </div>
      {:else}
        <div class="empty-message">
          <Settings size={24} />
          <p>{m.pp_no_props()}</p>
        </div>
      {/if}

    {:else if activeTab === 'style'}
      <div class="fields">
        <!-- Espacement (préréglages) -->
        <div class="field">
          <span class="field-label">{m.pp_spacing()}</span>
          <div class="preset-grid">
            {#each paddingPresets as preset}
              <button
                type="button"
                class="preset"
                class:active={(block.styles.padding ?? '') === preset.value}
                onclick={() => handleStyleChange('padding', preset.value)}
              >
                {preset.label()}
              </button>
            {/each}
          </div>
        </div>

        <!-- Fond (pastilles) -->
        <div class="field">
          <span class="field-label">{m.pp_background()}</span>
          <div class="swatches">
            {#each bgPresets as sw}
              <button
                type="button"
                class="swatch"
                class:active={(block.styles.backgroundColor ?? '') === sw.value}
                style:background={sw.preview}
                title={sw.label()}
                aria-label={sw.label()}
                onclick={() => handleStyleChange('backgroundColor', sw.value)}
              >
                {#if sw.value === ''}<span class="swatch-none"></span>{/if}
              </button>
            {/each}
            <label class="swatch custom" title={m.pp_custom_color()}>
              <input
                type="color"
                value={block.styles.backgroundColor || '#ffffff'}
                oninput={(e) => handleStyleChange('backgroundColor', e.currentTarget.value)}
              />
            </label>
          </div>
        </div>

        <!-- Alignement du texte -->
        <div class="field">
          <span class="field-label">{m.pp_text_align()}</span>
          <div class="preset-grid three">
            {#each alignOptions as opt}
              <button
                type="button"
                class="preset"
                class:active={(block.styles.textAlign ?? 'left') === opt.value}
                onclick={() => handleStyleChange('textAlign', opt.value)}
              >
                {opt.label()}
              </button>
            {/each}
          </div>
        </div>

        <!-- Avancé : valeurs exactes, toujours disponibles -->
        <details class="advanced" bind:open={advancedOpen}>
          <summary>{m.pp_advanced()}</summary>
          <div class="fields adv-fields">
            <div class="field">
              <label class="field-label" for="padding">{m.pp_padding()}</label>
              <input
                id="padding"
                type="text"
                class="field-input"
                value={block.styles.padding ?? ''}
                oninput={(e) => handleStyleChange('padding', e.currentTarget.value)}
                placeholder={m.pp_example_or({ first: '20px', second: '20px 40px' })}
              />
            </div>

            <div class="field">
              <label class="field-label" for="margin">{m.pp_margin()}</label>
              <input
                id="margin"
                type="text"
                class="field-input"
                value={block.styles.margin ?? ''}
                oninput={(e) => handleStyleChange('margin', e.currentTarget.value)}
                placeholder={m.pp_example({ value: '0 auto' })}
              />
            </div>

            <div class="field">
              <label class="field-label" for="border-radius">{m.pp_radius()}</label>
              <input
                id="border-radius"
                type="text"
                class="field-input"
                value={block.styles.borderRadius ?? ''}
                oninput={(e) => handleStyleChange('borderRadius', e.currentTarget.value)}
                placeholder={m.pp_example({ value: '8px' })}
              />
            </div>

            <div class="field">
              <label class="field-label" for="font-size">{m.pp_font_size()}</label>
              <input
                id="font-size"
                type="text"
                class="field-input"
                value={block.styles.fontSize ?? ''}
                oninput={(e) => handleStyleChange('fontSize', e.currentTarget.value)}
                placeholder={m.pp_example_or({ first: '16px', second: '1.25rem' })}
              />
            </div>

            <div class="field">
              <label class="field-label" for="text-color">{m.pp_text_color()}</label>
              <div class="color-field">
                <input
                  type="color"
                  class="color-picker"
                  value={block.styles.color ?? '#000000'}
                  oninput={(e) => handleStyleChange('color', e.currentTarget.value)}
                />
                <input
                  id="text-color"
                  type="text"
                  class="color-text"
                  value={block.styles.color ?? ''}
                  oninput={(e) => handleStyleChange('color', e.currentTarget.value)}
                  placeholder={m.pp_inherited()}
                />
              </div>
            </div>
          </div>
        </details>
      </div>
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

  .preset-grid {
    display: grid;
    grid-template-columns: repeat(2, 1fr);
    gap: 6px;
  }

  .preset-grid.three {
    grid-template-columns: repeat(3, 1fr);
  }

  .preset {
    padding: 9px 8px;
    background: var(--color-bg-primary);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    color: var(--color-text-secondary);
    font-size: 13px;
    font-weight: 500;
    cursor: pointer;
    transition: all var(--transition-fast);
    box-shadow: var(--shadow-xs);
  }

  .preset:hover {
    color: var(--color-text-primary);
    border-color: var(--color-text-muted);
  }

  .preset.active {
    background: var(--color-primary);
    border-color: var(--color-primary);
    color: var(--color-on-primary);
    box-shadow: none;
  }

  .swatches {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }

  .swatch {
    position: relative;
    width: 36px;
    height: 36px;
    padding: 0;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    cursor: pointer;
    overflow: hidden;
    transition: all var(--transition-fast);
    box-shadow: var(--shadow-xs);
  }

  .swatch:hover {
    transform: translateY(-1px);
  }

  .swatch.active {
    border-color: var(--color-primary);
    box-shadow: 0 0 0 2px color-mix(in srgb, var(--color-primary) 35%, transparent);
  }

  .swatch-none {
    position: absolute;
    inset: 0;
    background: linear-gradient(
      to top right,
      transparent calc(50% - 1px),
      var(--color-error, #ef4444),
      transparent calc(50% + 1px)
    );
  }

  .swatch.custom {
    display: flex;
    align-items: center;
    justify-content: center;
    background:
      conic-gradient(from 0deg, #f87171, #fbbf24, #34d399, #60a5fa, #a78bfa, #f87171);
  }

  .swatch.custom input[type='color'] {
    opacity: 0;
    width: 100%;
    height: 100%;
    cursor: pointer;
  }

  .advanced {
    border-top: 1px solid var(--color-border);
    padding-top: 8px;
  }

  .advanced > summary {
    cursor: pointer;
    list-style: none;
    padding: 6px 0;
    font-size: 12px;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: var(--color-text-muted);
    user-select: none;
  }

  .advanced > summary::-webkit-details-marker {
    display: none;
  }

  .advanced > summary::before {
    content: '▸ ';
    color: var(--color-text-muted);
  }

  .advanced[open] > summary::before {
    content: '▾ ';
  }

  .adv-fields {
    padding-top: 12px;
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
</style>
