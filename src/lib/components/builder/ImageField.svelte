<!--
  LIGHTFRAME - Champ image avec aperçu, saisie d'URL et sélecteur Médiathèque R2.
-->
<script lang="ts">
  import { Image as ImageIcon, X } from '@lucide/svelte';
  import MediaPickerModal from './MediaPickerModal.svelte';
  import { m } from '#lib/paraglide/messages.js';

  interface Props {
    id?: string;
    value: string;
    siteId?: string;
    placeholder?: string;
    onChange: (value: string, alt?: string) => void;
  }

  let { id = undefined, value = '', siteId = '', placeholder = 'https://…', onChange }: Props = $props();

  let open = $state(false);
</script>

<div class="img-field">
  {#if value}
    <div class="img-preview-row">
      <div class="img-thumb">
        <img src={value} alt="" />
      </div>
      <button
        type="button"
        class="img-clear"
        title={m.pp_media_clear()}
        aria-label={m.pp_media_clear()}
        onclick={() => onChange('')}
      >
        <X size={13} />
      </button>
    </div>
  {/if}

  <div class="img-controls">
    <input
      {id}
      type="text"
      class="img-input"
      {value}
      {placeholder}
      oninput={(e) => onChange((e.currentTarget as HTMLInputElement).value)}
    />
    {#if siteId}
      <button type="button" class="img-pick-btn" onclick={() => (open = true)}>
        <ImageIcon size={13} />
        <span>{m.pp_media_pick()}</span>
      </button>
    {/if}
  </div>
</div>

{#if open && siteId}
  <MediaPickerModal
    {siteId}
    selectedUrl={value}
    onSelect={(url, alt) => onChange(url, alt)}
    onClose={() => (open = false)}
  />
{/if}

<style>
  .img-field {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .img-preview-row {
    position: relative;
    width: 100%;
    height: 84px;
    border-radius: 8px;
    overflow: hidden;
    border: 1px solid var(--lf-border, #e2e8f0);
    background: var(--lf-surface, #f8fafc);
  }

  .img-thumb {
    width: 100%;
    height: 100%;
  }

  .img-thumb img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }

  .img-clear {
    position: absolute;
    top: 6px;
    right: 6px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 22px;
    height: 22px;
    border: 0;
    border-radius: 999px;
    background: rgba(15, 23, 42, 0.72);
    color: #ffffff;
    cursor: pointer;
  }

  .img-controls {
    display: flex;
    gap: 6px;
    align-items: center;
  }

  .img-input {
    flex: 1;
    min-width: 0;
    padding: 7px 9px;
    border: 1px solid var(--lf-border, #e2e8f0);
    border-radius: 7px;
    background: var(--lf-bg, #ffffff);
    color: var(--lf-ink, #0f172a);
    font-size: 12px;
  }

  .img-pick-btn {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 7px 9px;
    border: 1px solid var(--lf-border, #e2e8f0);
    border-radius: 7px;
    background: var(--lf-surface, #f8fafc);
    color: var(--lf-ink, #0f172a);
    font-size: 11px;
    font-weight: 500;
    cursor: pointer;
    white-space: nowrap;
  }

  .img-pick-btn:hover {
    border-color: var(--lf-accent, #2563eb);
  }
</style>
