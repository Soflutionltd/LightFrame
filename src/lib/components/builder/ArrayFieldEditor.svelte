<!--
  LIGHTFRAME - Éditeur visuel de listes typées (`type: 'array'`) pour PropertiesPanel.
  Supporte l'ajout, la suppression, le réordonnancement, les sous-champs texte/image/lien/select/toggle,
  ainsi qu'une bascule JSON de secours.
-->
<script lang="ts">
  import { ChevronDown, ChevronRight, ChevronUp, Code2, Plus, Trash2 } from '@lucide/svelte';
  import type { PropSchema } from '#lib/types/index.js';
  import type { EditorNavPage } from '#lib/utils/editor-page-switcher.js';
  import ImageField from './ImageField.svelte';
  import LinkField from './LinkField.svelte';
  import { m } from '#lib/paraglide/messages.js';

  interface Props {
    value: unknown;
    itemSchema?: PropSchema[];
    itemLabelKey?: string;
    siteId?: string;
    pages?: EditorNavPage[];
    onChange: (next: unknown[]) => void;
  }

  let { value, itemSchema = [], itemLabelKey = '', siteId = '', pages = [], onChange }: Props = $props();

  let jsonMode = $state(false);
  let jsonError = $state('');
  let expandedIndex = $state<number | null>(0);

  let items = $derived(Array.isArray(value) ? value : []);
  let hasVisualSchema = $derived(itemSchema.length > 0);

  function asRecord(entry: unknown): Record<string, unknown> {
    if (entry && typeof entry === 'object' && !Array.isArray(entry)) {
      return entry as Record<string, unknown>;
    }
    if (typeof entry === 'string' && itemSchema.length > 0) {
      const firstKey = itemSchema[0].key;
      return { [firstKey]: entry };
    }
    return {};
  }

  function itemSummary(entry: unknown, index: number): string {
    if (typeof entry === 'string' && entry.trim()) return entry.trim();
    const rec = asRecord(entry);
    const preferred = itemLabelKey ? rec[itemLabelKey] : undefined;
    if (typeof preferred === 'string' && preferred.trim()) return preferred.trim();
    for (const field of itemSchema) {
      const candidate = rec[field.key];
      if (typeof candidate === 'string' && candidate.trim() && field.type !== 'image') {
        return candidate.trim();
      }
    }
    return m.pp_array_item({ n: index + 1 });
  }

  function buildDefaultItem(): Record<string, unknown> {
    const rec: Record<string, unknown> = {};
    for (const field of itemSchema) {
      rec[field.key] = field.default ?? (field.type === 'toggle' ? false : field.type === 'number' ? 0 : '');
    }
    return rec;
  }

  function addItem() {
    const next = [...items, hasVisualSchema ? buildDefaultItem() : ''];
    onChange(next);
    expandedIndex = next.length - 1;
  }

  function removeItem(index: number) {
    const next = items.filter((_, i) => i !== index);
    onChange(next);
    if (expandedIndex === index) expandedIndex = null;
    else if (expandedIndex !== null && expandedIndex > index) expandedIndex -= 1;
  }

  function moveItem(index: number, delta: -1 | 1) {
    const target = index + delta;
    if (target < 0 || target >= items.length) return;
    const next = [...items];
    const [moved] = next.splice(index, 1);
    next.splice(target, 0, moved);
    onChange(next);
    if (expandedIndex === index) expandedIndex = target;
  }

  function updateItemField(index: number, key: string, fieldValue: unknown) {
    const next = items.map((entry, i) => {
      if (i !== index) return entry;
      const rec = { ...asRecord(entry), [key]: fieldValue };
      return rec;
    });
    onChange(next);
  }

  function handleJsonInput(raw: string) {
    try {
      const parsed: unknown = JSON.parse(raw);
      if (!Array.isArray(parsed)) {
        jsonError = m.pp_array_json_err();
        return;
      }
      jsonError = '';
      onChange(parsed);
    } catch {
      jsonError = m.pp_array_json_err();
    }
  }
</script>

<div class="arr-editor">
  <div class="arr-top">
    <span class="arr-count">{items.length}</span>
    {#if hasVisualSchema}
      <button
        type="button"
        class="arr-mode-btn"
        onclick={() => {
          jsonMode = !jsonMode;
          jsonError = '';
        }}
      >
        <Code2 size={12} />
        <span>{jsonMode ? m.pp_array_visual() : m.pp_array_json()}</span>
      </button>
    {/if}
  </div>

  {#if !hasVisualSchema || jsonMode}
    <textarea
      class="arr-json"
      rows="5"
      value={JSON.stringify(items, null, 2)}
      oninput={(e) => handleJsonInput((e.currentTarget as HTMLTextAreaElement).value)}
    ></textarea>
    {#if jsonError}
      <p class="arr-err">{jsonError}</p>
    {/if}
  {:else}
    {#if items.length === 0}
      <p class="arr-empty">{m.pp_array_empty()}</p>
    {:else}
      <div class="arr-list">
        {#each items as entry, index (index)}
          {@const rec = asRecord(entry)}
          {@const isOpen = expandedIndex === index}
          <div class="arr-card">
            <div class="arr-card-head">
              <button
                type="button"
                class="arr-toggle"
                aria-expanded={isOpen}
                onclick={() => (expandedIndex = isOpen ? null : index)}
              >
                {#if isOpen}
                  <ChevronDown size={13} />
                {:else}
                  <ChevronRight size={13} />
                {/if}
                <span class="arr-title">{itemSummary(entry, index)}</span>
              </button>

              <div class="arr-actions">
                <button
                  type="button"
                  class="arr-icon-btn"
                  disabled={index === 0}
                  title={m.pp_array_move_up()}
                  aria-label={m.pp_array_move_up()}
                  onclick={() => moveItem(index, -1)}
                >
                  <ChevronUp size={12} />
                </button>
                <button
                  type="button"
                  class="arr-icon-btn"
                  disabled={index === items.length - 1}
                  title={m.pp_array_move_down()}
                  aria-label={m.pp_array_move_down()}
                  onclick={() => moveItem(index, 1)}
                >
                  <ChevronDown size={12} />
                </button>
                <button
                  type="button"
                  class="arr-icon-btn arr-danger"
                  title={m.pp_array_remove()}
                  aria-label={m.pp_array_remove()}
                  onclick={() => removeItem(index)}
                >
                  <Trash2 size={12} />
                </button>
              </div>
            </div>

            {#if isOpen}
              <div class="arr-fields">
                {#each itemSchema as field (field.key)}
                  {@const fieldId = `arr-${index}-${field.key}`}
                  <div class="arr-field">
                    <label class="arr-label" for={fieldId}>{field.label}</label>
                    {#if field.type === 'image'}
                      <ImageField
                        id={fieldId}
                        value={String(rec[field.key] ?? '')}
                        {siteId}
                        onChange={(url, alt) => {
                          updateItemField(index, field.key, url);
                          if (alt && !rec.alt && itemSchema.some((s) => s.key === 'alt')) {
                            updateItemField(index, 'alt', alt);
                          }
                        }}
                      />
                    {:else if field.type === 'link'}
                      <LinkField
                        id={fieldId}
                        value={String(rec[field.key] ?? '')}
                        {pages}
                        onChange={(nextUrl) => updateItemField(index, field.key, nextUrl)}
                      />
                    {:else if field.type === 'textarea'}
                      <textarea
                        id={fieldId}
                        rows="2"
                        class="arr-input"
                        value={String(rec[field.key] ?? '')}
                        oninput={(e) =>
                          updateItemField(index, field.key, (e.currentTarget as HTMLTextAreaElement).value)}
                      ></textarea>
                    {:else if field.type === 'number'}
                      <input
                        id={fieldId}
                        type="number"
                        class="arr-input"
                        value={Number(rec[field.key] ?? field.default ?? 0)}
                        min={field.min}
                        max={field.max}
                        oninput={(e) =>
                          updateItemField(index, field.key, Number((e.currentTarget as HTMLInputElement).value))}
                      />
                    {:else if field.type === 'select'}
                      <select
                        id={fieldId}
                        class="arr-input"
                        value={String(rec[field.key] ?? field.default ?? '')}
                        onchange={(e) =>
                          updateItemField(index, field.key, (e.currentTarget as HTMLSelectElement).value)}
                      >
                        {#each field.options ?? [] as opt (opt.value)}
                          <option value={opt.value}>{opt.label}</option>
                        {/each}
                      </select>
                    {:else if field.type === 'toggle'}
                      <input
                        id={fieldId}
                        type="checkbox"
                        checked={Boolean(rec[field.key] ?? field.default)}
                        onchange={(e) =>
                          updateItemField(index, field.key, (e.currentTarget as HTMLInputElement).checked)}
                      />
                    {:else}
                      <input
                        id={fieldId}
                        type="text"
                        class="arr-input"
                        value={String(rec[field.key] ?? '')}
                        placeholder={field.placeholder ?? ''}
                        oninput={(e) =>
                          updateItemField(index, field.key, (e.currentTarget as HTMLInputElement).value)}
                      />
                    {/if}
                  </div>
                {/each}
              </div>
            {/if}
          </div>
        {/each}
      </div>
    {/if}

    <button type="button" class="arr-add-btn" onclick={addItem}>
      <Plus size={13} />
      <span>{m.pp_array_add()}</span>
    </button>
  {/if}
</div>

<style>
  .arr-editor {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .arr-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }

  .arr-count {
    font-size: 11px;
    color: var(--lf-muted, #64748b);
    background: var(--lf-surface, #f8fafc);
    border: 1px solid var(--lf-border, #e2e8f0);
    border-radius: 999px;
    padding: 1px 7px;
  }

  .arr-mode-btn {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 3px 7px;
    border: 1px solid var(--lf-border, #e2e8f0);
    border-radius: 6px;
    background: var(--lf-bg, #ffffff);
    color: var(--lf-muted, #64748b);
    font-size: 11px;
    cursor: pointer;
  }

  .arr-mode-btn:hover {
    color: var(--lf-ink, #0f172a);
  }

  .arr-empty {
    margin: 2px 0;
    font-size: 12px;
    color: var(--lf-muted, #64748b);
  }

  .arr-list {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .arr-card {
    border: 1px solid var(--lf-border, #e2e8f0);
    border-radius: 8px;
    background: var(--lf-surface, #f8fafc);
    overflow: hidden;
  }

  .arr-card-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 4px;
    padding: 6px 8px;
  }

  .arr-toggle {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 5px;
    border: 0;
    background: transparent;
    color: var(--lf-ink, #0f172a);
    font-size: 12px;
    font-weight: 500;
    text-align: left;
    cursor: pointer;
    padding: 0;
  }

  .arr-title {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .arr-actions {
    display: flex;
    align-items: center;
    gap: 2px;
  }

  .arr-icon-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 22px;
    height: 22px;
    border: 0;
    border-radius: 5px;
    background: transparent;
    color: var(--lf-muted, #64748b);
    cursor: pointer;
  }

  .arr-icon-btn:hover:not(:disabled) {
    background: var(--lf-bg, #ffffff);
    color: var(--lf-ink, #0f172a);
  }

  .arr-icon-btn:disabled {
    opacity: 0.35;
    cursor: not-allowed;
  }

  .arr-danger:hover:not(:disabled) {
    color: #dc2626;
  }

  .arr-fields {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 8px;
    border-top: 1px solid var(--lf-border, #e2e8f0);
    background: var(--lf-bg, #ffffff);
  }

  .arr-field {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .arr-label {
    font-size: 11px;
    font-weight: 500;
    color: var(--lf-muted, #64748b);
  }

  .arr-input {
    width: 100%;
    padding: 6px 8px;
    border: 1px solid var(--lf-border, #e2e8f0);
    border-radius: 6px;
    background: var(--lf-bg, #ffffff);
    color: var(--lf-ink, #0f172a);
    font-size: 12px;
    font-family: inherit;
  }

  .arr-add-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 5px;
    width: 100%;
    padding: 7px 10px;
    border: 1px dashed var(--lf-border, #cbd5e1);
    border-radius: 7px;
    background: transparent;
    color: var(--lf-ink, #0f172a);
    font-size: 12px;
    font-weight: 500;
    cursor: pointer;
  }

  .arr-add-btn:hover {
    border-color: var(--lf-accent, #2563eb);
    color: var(--lf-accent, #2563eb);
  }

  .arr-json {
    width: 100%;
    padding: 8px;
    border: 1px solid var(--lf-border, #e2e8f0);
    border-radius: 7px;
    background: var(--lf-bg, #ffffff);
    color: var(--lf-ink, #0f172a);
    font-family: ui-monospace, SFMono-Regular, monospace;
    font-size: 11px;
    resize: vertical;
  }

  .arr-err {
    margin: 0;
    font-size: 11px;
    color: #dc2626;
  }
</style>
