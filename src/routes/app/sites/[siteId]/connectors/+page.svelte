<!--
  LIGHTFRAME - Connecteurs MCP distants HTTP (connexions directes depuis l'instance du site).
-->
<script lang="ts">
  import { enhance } from '$app/forms';
  import { page } from '$app/state';
  import { AppTopbar } from '#lib/components/app/index.js';
  import {
    CircleCheck,
    ExternalLink,
    PlugsConnected,
    RefreshCw,
    ShieldCheck,
    Trash2,
    TriangleAlert
  } from '#lib/components/icons.js';
  import { m } from '#lib/paraglide/messages.js';
  import type { ActionData, PageData } from './$types';

  let { data, form }: { data: PageData; form: ActionData } = $props();

  let siteId = $derived(page.params.siteId ?? '');

  let name = $state('');
  let slug = $state('');
  let endpointUrl = $state('');
  let authHeader = $state('Authorization');
  let authPrefix = $state('Bearer');
  let secret = $state('');
  let editingExisting = $state(false);
  let testingId = $state<string | null>(null);

  function applyPreset(preset: (typeof data.presets)[number]) {
    editingExisting = false;
    slug = '';
    name = preset.id === 'custom' ? '' : preset.name;
    endpointUrl = preset.endpointUrl;
    authHeader = preset.authHeader;
    authPrefix = preset.authPrefix;
    secret = '';
  }

  function editConnector(c: (typeof data.connectors)[number]) {
    editingExisting = true;
    name = c.name;
    slug = c.slug;
    endpointUrl = c.endpointUrl;
    authHeader = c.authHeader;
    authPrefix = c.authPrefix;
    secret = '';
  }

  function resetForm() {
    editingExisting = false;
    name = '';
    slug = '';
    endpointUrl = '';
    authHeader = 'Authorization';
    authPrefix = 'Bearer';
    secret = '';
  }
</script>

<svelte:head>
  <title>{m.conn_title()} | Lightframe</title>
</svelte:head>

<AppTopbar
  title={m.conn_title()}
  description={m.conn_intro()}
  {siteId}
  siteSlug={data.siteSlug}
  monoSite={data.monoSite}
/>

<div class="connectors-page">
  <div class="notice">
    <ShieldCheck size={18} aria-hidden="true" />
    <p>{m.conn_disclaimer()}</p>
  </div>

  {#if form?.error}
    <div class="alert error" role="alert">
      <TriangleAlert size={16} aria-hidden="true" />
      <span>{form.error}</span>
    </div>
  {:else if form?.saved}
    <div class="alert ok" role="status">
      <CircleCheck size={16} aria-hidden="true" />
      <span>{m.conn_saved()}</span>
    </div>
  {:else if form?.tested?.ok}
    <div class="alert ok" role="status">
      <CircleCheck size={16} aria-hidden="true" />
      <span>{m.conn_test_ok({ count: String(form.tested.toolCount) })}</span>
    </div>
  {/if}

  <section class="card" aria-labelledby="presets-heading">
    <h2 id="presets-heading">{m.conn_presets_title()}</h2>
    <p class="muted">{m.conn_presets_hint()}</p>
    <div class="preset-grid">
      {#each data.presets as preset (preset.id)}
        <div class="preset-card">
          <button type="button" class="preset-btn" onclick={() => applyPreset(preset)}>
            <PlugsConnected size={16} aria-hidden="true" />
            <span>{preset.name}</span>
          </button>
          <a
            href={preset.docsUrl}
            target="_blank"
            rel="noopener noreferrer"
            class="preset-doc"
            aria-label={m.conn_preset_docs({ name: preset.name })}
          >
            <ExternalLink size={14} aria-hidden="true" />
          </a>
        </div>
      {/each}
    </div>
  </section>

  <section class="card" aria-labelledby="form-heading">
    <div class="section-head">
      <h2 id="form-heading">{editingExisting ? m.conn_form_edit() : m.conn_form_add()}</h2>
      {#if editingExisting}
        <button type="button" class="btn-link" onclick={resetForm}>{m.conn_cancel_edit()}</button>
      {/if}
    </div>

    <form
      method="POST"
      action="?/save"
      class="form-grid"
      use:enhance={() => {
        return async ({ update, result }) => {
          await update();
          if (result.type === 'success') resetForm();
        };
      }}
    >
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="keepSecret" value={editingExisting ? '1' : '0'} />

      <label class="field">
        <span>{m.conn_field_name()}</span>
        <input type="text" name="name" bind:value={name} required maxlength="80" placeholder="Supabase" />
      </label>

      <label class="field">
        <span>{m.conn_field_url()}</span>
        <input
          type="url"
          name="endpointUrl"
          bind:value={endpointUrl}
          required
          placeholder="https://mcp.example.com/mcp"
        />
      </label>

      <label class="field">
        <span>{m.conn_field_header()}</span>
        <input type="text" name="authHeader" bind:value={authHeader} maxlength="64" placeholder="Authorization" />
      </label>

      <label class="field">
        <span>{m.conn_field_prefix()}</span>
        <input type="text" name="authPrefix" bind:value={authPrefix} maxlength="32" placeholder="Bearer" />
      </label>

      <label class="field full">
        <span>{m.conn_field_secret()}</span>
        <input
          type="password"
          name="secret"
          bind:value={secret}
          autocomplete="off"
          placeholder={editingExisting ? m.conn_secret_keep_placeholder() : m.conn_secret_placeholder()}
        />
      </label>

      <div class="form-actions full">
        <button type="submit" class="btn-primary">{m.conn_save_btn()}</button>
      </div>
    </form>
  </section>

  <section class="card" aria-labelledby="list-heading">
    <h2 id="list-heading">{m.conn_list_title()}</h2>

    {#if !data.available}
      <p class="muted">{m.common_db_unavailable()}</p>
    {:else if data.connectors.length === 0}
      <p class="muted">{m.conn_empty()}</p>
    {:else}
      <ul class="connector-list">
        {#each data.connectors as c (c.id)}
          <li class="connector-item" class:disabled={!c.enabled}>
            <div class="item-main">
              <div class="item-head">
                <strong>{c.name}</strong>
                <span class="slug">{c.slug}</span>
                {#if c.lastStatus === 'ok'}
                  <span class="badge ok">{m.conn_status_ok({ count: String(c.toolCount) })}</span>
                {:else if c.lastStatus === 'error'}
                  <span class="badge err">{m.conn_status_err()}</span>
                {/if}
                {#if !c.enabled}
                  <span class="badge off">{m.conn_disabled()}</span>
                {/if}
              </div>
              <div class="item-url">{c.endpointUrl}</div>
              {#if c.hasSecret}
                <div class="item-meta">{c.authHeader}: {c.authPrefix ? `${c.authPrefix} ` : ''}{c.secretHint}</div>
              {/if}
              {#if c.lastError}
                <p class="item-error">{c.lastError}</p>
              {/if}
            </div>

            <div class="item-actions">
              <form
                method="POST"
                action="?/test"
                use:enhance={() => {
                  testingId = c.id;
                  return async ({ update }) => {
                    await update();
                    testingId = null;
                  };
                }}
              >
                <input type="hidden" name="id" value={c.id} />
                <button type="submit" class="btn-secondary" disabled={testingId === c.id}>
                  <RefreshCw size={14} aria-hidden="true" />
                  {m.conn_test_btn()}
                </button>
              </form>

              <button type="button" class="btn-secondary" onclick={() => editConnector(c)}>
                {m.conn_edit_btn()}
              </button>

              <form method="POST" action="?/toggle" use:enhance>
                <input type="hidden" name="id" value={c.id} />
                <input type="hidden" name="enabled" value={c.enabled ? '0' : '1'} />
                <button type="submit" class="btn-secondary">
                  {c.enabled ? m.conn_disable_btn() : m.conn_enable_btn()}
                </button>
              </form>

              <form method="POST" action="?/delete" use:enhance>
                <input type="hidden" name="id" value={c.id} />
                <button type="submit" class="btn-danger" aria-label={m.conn_delete_btn()}>
                  <Trash2 size={14} aria-hidden="true" />
                </button>
              </form>
            </div>
          </li>
        {/each}
      </ul>
    {/if}
  </section>
</div>

<style>
  .connectors-page {
    max-width: 980px;
    margin: 0 auto;
    padding: 1.5rem;
    display: flex;
    flex-direction: column;
    gap: 1.25rem;
  }

  .notice {
    display: flex;
    align-items: flex-start;
    gap: 0.75rem;
    padding: 0.9rem 1rem;
    border-radius: 0.75rem;
    border: 1px solid var(--border-color, #e5e7eb);
    background: var(--surface-subtle, #f9fafb);
    font-size: 0.85rem;
    color: var(--text-muted, #4b5563);
  }

  .notice p {
    margin: 0;
    line-height: 1.45;
  }

  .alert {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    padding: 0.75rem 1rem;
    border-radius: 0.65rem;
    font-size: 0.875rem;
  }

  .alert.error {
    background: #fee2e2;
    color: #991b1b;
  }

  .alert.ok {
    background: #dcfce7;
    color: #166534;
  }

  .card {
    border: 1px solid var(--border-color, #e5e7eb);
    border-radius: 0.85rem;
    padding: 1.25rem;
    background: var(--surface-card, #fff);
    display: flex;
    flex-direction: column;
    gap: 0.85rem;
  }

  .card h2 {
    margin: 0;
    font-size: 1rem;
    font-weight: 600;
  }

  .section-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }

  .muted {
    margin: 0;
    font-size: 0.85rem;
    color: var(--text-muted, #6b7280);
  }

  .preset-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(170px, 1fr));
    gap: 0.6rem;
  }

  .preset-card {
    display: flex;
    align-items: center;
    border: 1px solid var(--border-color, #e5e7eb);
    border-radius: 0.6rem;
    overflow: hidden;
  }

  .preset-btn {
    flex: 1;
    display: inline-flex;
    align-items: center;
    gap: 0.45rem;
    padding: 0.6rem 0.75rem;
    border: none;
    background: transparent;
    color: var(--text-primary, #111827);
    font-size: 0.85rem;
    font-weight: 500;
    cursor: pointer;
    text-align: left;
  }

  .preset-btn:hover,
  .preset-doc:hover {
    background: var(--surface-hover, #f3f4f6);
  }

  .preset-doc {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    padding: 0.6rem;
    color: var(--text-muted, #6b7280);
    border-left: 1px solid var(--border-color, #e5e7eb);
  }

  .form-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.85rem;
  }

  .field {
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
    font-size: 0.825rem;
    font-weight: 500;
  }

  .field.full,
  .form-actions.full {
    grid-column: 1 / -1;
  }

  .field input {
    padding: 0.55rem 0.75rem;
    border-radius: 0.5rem;
    border: 1px solid var(--border-color, #d1d5db);
    font-size: 0.875rem;
    background: var(--surface-input, #fff);
    color: var(--text-primary, #111827);
  }

  .btn-primary,
  .btn-secondary,
  .btn-danger {
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
    padding: 0.5rem 0.9rem;
    border-radius: 0.5rem;
    font-size: 0.825rem;
    font-weight: 500;
    cursor: pointer;
  }

  .btn-primary {
    border: none;
    background: #111827;
    color: #fff;
  }

  .btn-secondary {
    border: 1px solid var(--border-color, #d1d5db);
    background: var(--surface-card, #fff);
    color: var(--text-primary, #111827);
  }

  .btn-danger {
    border: 1px solid #fecaca;
    background: #fef2f2;
    color: #b91c1c;
    padding: 0.5rem 0.65rem;
  }

  .btn-link {
    background: none;
    border: none;
    color: var(--accent, #2563eb);
    font-size: 0.825rem;
    cursor: pointer;
    text-decoration: underline;
  }

  .connector-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
  }

  .connector-item {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.85rem;
    padding: 0.9rem;
    border-radius: 0.65rem;
    border: 1px solid var(--border-color, #e5e7eb);
  }

  .connector-item.disabled {
    opacity: 0.6;
  }

  .item-main {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
    min-width: 240px;
    flex: 1;
  }

  .item-head {
    display: flex;
    align-items: center;
    gap: 0.45rem;
    flex-wrap: wrap;
  }

  .slug {
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: 0.75rem;
    color: var(--text-muted, #6b7280);
  }

  .item-url,
  .item-meta {
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: 0.78rem;
    color: var(--text-muted, #4b5563);
    word-break: break-all;
  }

  .item-error {
    margin: 0.2rem 0 0;
    font-size: 0.8rem;
    color: #b91c1c;
  }

  .badge {
    font-size: 0.7rem;
    font-weight: 600;
    padding: 0.15rem 0.5rem;
    border-radius: 999px;
  }

  .badge.ok {
    background: #dcfce7;
    color: #166534;
  }

  .badge.err {
    background: #fee2e2;
    color: #991b1b;
  }

  .badge.off {
    background: #f3f4f6;
    color: #4b5563;
  }

  .item-actions {
    display: flex;
    align-items: center;
    gap: 0.45rem;
    flex-wrap: wrap;
  }

  @media (max-width: 640px) {
    .form-grid {
      grid-template-columns: 1fr;
    }
  }
</style>
