<!--
  LIGHTFRAME - Modale de sélection d'image dans la médiathèque R2 du site.
  Permet de filtrer les médias existants et d'importer directement une image.
-->
<script lang="ts">
  import { onMount } from 'svelte';
  import { Search, Upload, X, Image as ImageIcon } from '@lucide/svelte';
  import type { MediaItem } from '#lib/types/user.js';
  import { m } from '#lib/paraglide/messages.js';

  interface Props {
    siteId: string;
    selectedUrl?: string;
    onSelect: (url: string, alt?: string) => void;
    onClose: () => void;
  }

  let { siteId, selectedUrl = '', onSelect, onClose }: Props = $props();

  let items = $state<MediaItem[]>([]);
  let loading = $state(true);
  let uploading = $state(false);
  let errorMsg = $state('');
  let query = $state('');
  let fileInput: HTMLInputElement | undefined = $state();

  let imageItems = $derived(
    items.filter((item) => {
      if (item.type && !item.type.startsWith('image/')) return false;
      const needle = query.trim().toLowerCase();
      if (!needle) return true;
      return (
        (item.original_name || '').toLowerCase().includes(needle) ||
        (item.filename || '').toLowerCase().includes(needle) ||
        (item.alt_text || '').toLowerCase().includes(needle)
      );
    })
  );

  async function loadMedia() {
    loading = true;
    errorMsg = '';
    try {
      const res = await fetch(`/api/sites/${encodeURIComponent(siteId)}/media`);
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const body = (await res.json()) as { items?: MediaItem[] };
      items = Array.isArray(body.items) ? body.items : [];
    } catch {
      errorMsg = m.pp_media_err();
    } finally {
      loading = false;
    }
  }

  async function handleUpload(e: Event) {
    const input = e.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    uploading = true;
    errorMsg = '';
    try {
      const form = new FormData();
      form.append('file', file);
      const res = await fetch(`/api/sites/${encodeURIComponent(siteId)}/media`, {
        method: 'POST',
        body: form
      });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const uploaded = (await res.json()) as MediaItem;
      if (uploaded?.url) {
        items = [uploaded, ...items];
        onSelect(uploaded.url, uploaded.alt_text || uploaded.original_name || '');
        onClose();
      }
    } catch {
      errorMsg = m.pp_media_err();
    } finally {
      uploading = false;
      input.value = '';
    }
  }

  function handleKeydown(e: KeyboardEvent) {
    if (e.key === 'Escape') onClose();
  }

  onMount(() => {
    void loadMedia();
  });
</script>

<svelte:window onkeydown={handleKeydown} />

<div class="mp-backdrop" role="presentation">
  <button type="button" class="mp-scrim" aria-label={m.common_close()} onclick={onClose}></button>
  <div class="mp-dialog" role="dialog" aria-modal="true" aria-labelledby="mp-title">
    <header class="mp-head">
      <div class="mp-title-row">
        <ImageIcon size={16} />
        <h3 id="mp-title">{m.pp_media_modal_title()}</h3>
      </div>
      <button type="button" class="mp-close" onclick={onClose} aria-label={m.common_close()}>
        <X size={16} />
      </button>
    </header>

    <div class="mp-toolbar">
      <label class="mp-search">
        <Search size={14} />
        <input
          type="search"
          bind:value={query}
          placeholder={m.pp_media_search()}
          aria-label={m.pp_media_search()}
        />
      </label>

      <input
        bind:this={fileInput}
        type="file"
        accept="image/*"
        class="mp-file-input"
        onchange={handleUpload}
      />
      <button
        type="button"
        class="mp-upload"
        disabled={uploading}
        onclick={() => fileInput?.click()}
      >
        <Upload size={14} />
        <span>{uploading ? m.pp_media_uploading() : m.pp_media_upload()}</span>
      </button>
    </div>

    <div class="mp-body">
      {#if loading}
        <p class="mp-state">{m.pp_media_loading()}</p>
      {:else if errorMsg}
        <p class="mp-state mp-err">{errorMsg}</p>
      {:else if imageItems.length === 0}
        <p class="mp-state">{m.pp_media_empty()}</p>
      {:else}
        <div class="mp-grid">
          {#each imageItems as item (item.id)}
            <button
              type="button"
              class="mp-card"
              class:is-selected={selectedUrl === item.url}
              onclick={() => {
                onSelect(item.url, item.alt_text || '');
                onClose();
              }}
            >
              <span class="mp-thumb">
                <img src={item.url} alt={item.alt_text || item.original_name || ''} loading="lazy" />
              </span>
              <span class="mp-name">{item.original_name || item.filename}</span>
            </button>
          {/each}
        </div>
      {/if}
    </div>
  </div>
</div>

<style>
  .mp-backdrop {
    position: fixed;
    inset: 0;
    z-index: 90;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 20px;
  }

  .mp-scrim {
    position: absolute;
    inset: 0;
    border: 0;
    background: rgba(15, 23, 42, 0.55);
    backdrop-filter: blur(2px);
    cursor: pointer;
  }

  .mp-dialog {
    position: relative;
    z-index: 1;
    width: min(720px, 100%);
    max-height: min(600px, 86vh);
    display: flex;
    flex-direction: column;
    border-radius: 14px;
    border: 1px solid var(--lf-border, #e2e8f0);
    background: var(--lf-bg, #ffffff);
    color: var(--lf-ink, #0f172a);
    box-shadow: 0 24px 48px rgba(15, 23, 42, 0.24);
    overflow: hidden;
  }

  .mp-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 14px 16px;
    border-bottom: 1px solid var(--lf-border, #e2e8f0);
  }

  .mp-title-row {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .mp-head h3 {
    margin: 0;
    font-size: 14px;
    font-weight: 600;
  }

  .mp-close {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 28px;
    height: 28px;
    border: 1px solid transparent;
    border-radius: 7px;
    background: transparent;
    color: var(--lf-muted, #64748b);
    cursor: pointer;
  }

  .mp-close:hover {
    background: var(--lf-soft, #f1f5f9);
    color: var(--lf-ink, #0f172a);
  }

  .mp-toolbar {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 12px 16px;
    border-bottom: 1px solid var(--lf-border, #e2e8f0);
  }

  .mp-search {
    flex: 1;
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 0 10px;
    height: 34px;
    border: 1px solid var(--lf-border, #e2e8f0);
    border-radius: 8px;
    background: var(--lf-surface, #f8fafc);
    color: var(--lf-muted, #64748b);
  }

  .mp-search input {
    width: 100%;
    border: 0;
    background: transparent;
    color: var(--lf-ink, #0f172a);
    font-size: 13px;
    outline: none;
  }

  .mp-file-input {
    display: none;
  }

  .mp-upload {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 34px;
    padding: 0 12px;
    border: 1px solid var(--lf-border, #e2e8f0);
    border-radius: 8px;
    background: var(--lf-ink, #0f172a);
    color: var(--lf-bg, #ffffff);
    font-size: 12px;
    font-weight: 500;
    cursor: pointer;
    white-space: nowrap;
  }

  .mp-upload:disabled {
    opacity: 0.6;
    cursor: wait;
  }

  .mp-body {
    flex: 1;
    overflow-y: auto;
    padding: 14px 16px;
  }

  .mp-state {
    margin: 28px 0;
    text-align: center;
    font-size: 13px;
    color: var(--lf-muted, #64748b);
  }

  .mp-err {
    color: #dc2626;
  }

  .mp-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(128px, 1fr));
    gap: 10px;
  }

  .mp-card {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 6px;
    border: 1px solid var(--lf-border, #e2e8f0);
    border-radius: 10px;
    background: var(--lf-surface, #f8fafc);
    text-align: left;
    cursor: pointer;
    transition: border-color 120ms ease, transform 120ms ease;
  }

  .mp-card:hover {
    border-color: var(--lf-accent, #2563eb);
  }

  .mp-card.is-selected {
    border-color: var(--lf-accent, #2563eb);
    box-shadow: 0 0 0 2px rgba(37, 99, 235, 0.2);
  }

  .mp-thumb {
    display: block;
    width: 100%;
    aspect-ratio: 4 / 3;
    border-radius: 6px;
    overflow: hidden;
    background: var(--lf-soft, #e2e8f0);
  }

  .mp-thumb img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }

  .mp-name {
    font-size: 11px;
    color: var(--lf-ink, #0f172a);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
</style>
