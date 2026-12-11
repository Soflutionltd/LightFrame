<!--
  LIGHTFRAME - Console d'erreurs du site (serveur, navigateur, extensions satellites).
-->
<script lang="ts">
  import { enhance } from '$app/forms';
  import { page } from '$app/state';
  import { AppTopbar } from '#lib/components/app/index.js';
  import { Check, CircleCheck, Trash2, TriangleAlert } from '#lib/components/icons.js';
  import { getLocale } from '#lib/i18n.js';
  import { m } from '#lib/paraglide/messages.js';
  import type { PageData } from './$types';

  let { data }: { data: PageData } = $props();

  let siteId = $derived(page.params.siteId ?? '');
  let basePath = $derived(data.monoSite ? '/admin/errors' : `/app/sites/${siteId}/errors`);
  let expandedId = $state<string | null>(null);

  const locale = getLocale();

  function formatDate(iso: string): string {
    return new Intl.DateTimeFormat(locale, {
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit'
    }).format(new Date(iso));
  }

  function filterUrl(source: string, includeResolved: boolean): string {
    const params = new URLSearchParams();
    if (source !== 'all') params.set('source', source);
    if (includeResolved) params.set('resolved', '1');
    const qs = params.toString();
    return qs ? `${basePath}?${qs}` : basePath;
  }

  const SOURCES = [
    { id: 'all', label: m.errlog_filter_all },
    { id: 'server', label: m.errlog_filter_server },
    { id: 'client', label: m.errlog_filter_client },
    { id: 'satellite', label: m.errlog_filter_satellite }
  ] as const;

  function sourceLabel(source: string): string {
    if (source === 'server') return m.errlog_filter_server();
    if (source === 'client') return m.errlog_filter_client();
    if (source === 'satellite') return m.errlog_filter_satellite();
    return source;
  }
</script>

<svelte:head>
  <title>{m.errlog_title()} | Lightframe</title>
</svelte:head>

<AppTopbar
  title={m.errlog_title()}
  description={m.errlog_intro()}
  {siteId}
  siteSlug={data.siteSlug}
  monoSite={data.monoSite}
/>

<div class="errors-page">
  <div class="summary-bar">
    <div class="status-pill" class:clean={data.openCount === 0}>
      {#if data.openCount === 0}
        <CircleCheck size={16} aria-hidden="true" />
      {:else}
        <TriangleAlert size={16} aria-hidden="true" />
      {/if}
      <span>{m.errlog_open_count({ count: String(data.openCount) })}</span>
    </div>

    <div class="actions">
      {#if data.openCount > 0}
        <form method="POST" action="?/resolveAll" use:enhance>
          <button type="submit" class="btn-secondary">
            <Check size={14} aria-hidden="true" />
            {m.errlog_resolve_all()}
          </button>
        </form>
      {/if}
      <form method="POST" action="?/clearResolved" use:enhance>
        <button type="submit" class="btn-secondary">
          <Trash2 size={14} aria-hidden="true" />
          {m.errlog_clear_resolved()}
        </button>
      </form>
    </div>
  </div>

  <p class="ai-hint">{m.errlog_ai_hint()}</p>

  <div class="filters">
    <div class="tabs" role="tablist" aria-label={m.errlog_title()}>
      {#each SOURCES as tab (tab.id)}
        <a
          href={filterUrl(tab.id, data.includeResolved)}
          class="tab"
          class:active={data.source === tab.id}
        >
          {tab.label()}
        </a>
      {/each}
    </div>

    <a
      href={filterUrl(data.source, !data.includeResolved)}
      class="toggle-resolved"
      class:active={data.includeResolved}
    >
      {m.errlog_show_resolved()}
    </a>
  </div>

  {#if !data.available}
    <p class="empty">{m.common_db_unavailable()}</p>
  {:else if data.errors.length === 0}
    <div class="empty-card">
      <CircleCheck size={28} aria-hidden="true" />
      <p>{m.errlog_empty()}</p>
    </div>
  {:else}
    <ul class="error-list">
      {#each data.errors as err (err.id)}
        <li class="error-card" class:resolved={Boolean(err.resolvedAt)}>
          <div class="error-head">
            <div class="badges">
              <span class="badge source-{err.source}">{sourceLabel(err.source)}</span>
              {#if err.statusCode}
                <span class="badge status">{err.statusCode}</span>
              {/if}
              <span class="badge count">{m.errlog_occurrences({ count: String(err.occurrences) })}</span>
              {#if err.resolvedAt}
                <span class="badge done">{m.errlog_resolved()}</span>
              {/if}
            </div>
            <span class="time">{formatDate(err.lastSeenAt)}</span>
          </div>

          <div class="error-path">{err.path}</div>
          <p class="error-message">{err.message}</p>

          <div class="error-footer">
            {#if err.stack || err.context}
              <button
                type="button"
                class="btn-link"
                onclick={() => (expandedId = expandedId === err.id ? null : err.id)}
              >
                {m.errlog_stack_toggle()}
              </button>
            {:else}
              <span></span>
            {/if}

            {#if !err.resolvedAt}
              <form method="POST" action="?/resolve" use:enhance>
                <input type="hidden" name="id" value={err.id} />
                <button type="submit" class="btn-resolve">
                  <Check size={14} aria-hidden="true" />
                  {m.errlog_resolve()}
                </button>
              </form>
            {/if}
          </div>

          {#if expandedId === err.id}
            {#if err.context}
              <pre class="stack">{err.context}</pre>
            {/if}
            {#if err.stack}
              <pre class="stack">{err.stack}</pre>
            {/if}
          {/if}
        </li>
      {/each}
    </ul>
  {/if}
</div>

<style>
  .errors-page {
    max-width: 980px;
    margin: 0 auto;
    padding: 1.5rem;
    display: flex;
    flex-direction: column;
    gap: 1rem;
  }

  .summary-bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
  }

  .status-pill {
    display: inline-flex;
    align-items: center;
    gap: 0.5rem;
    padding: 0.45rem 0.85rem;
    border-radius: 999px;
    font-size: 0.875rem;
    font-weight: 500;
    background: color-mix(in srgb, #dc2626 12%, transparent);
    color: #b91c1c;
  }

  .status-pill.clean {
    background: color-mix(in srgb, #16a34a 12%, transparent);
    color: #15803d;
  }

  .actions {
    display: flex;
    gap: 0.5rem;
    flex-wrap: wrap;
  }

  .btn-secondary,
  .btn-resolve {
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
    padding: 0.45rem 0.8rem;
    border-radius: 0.5rem;
    border: 1px solid var(--border-color, #e5e7eb);
    background: var(--surface-card, #fff);
    color: var(--text-primary, #111827);
    font-size: 0.8125rem;
    font-weight: 500;
    cursor: pointer;
  }

  .btn-secondary:hover,
  .btn-resolve:hover {
    background: var(--surface-hover, #f9fafb);
  }

  .ai-hint {
    margin: 0;
    font-size: 0.85rem;
    color: var(--text-muted, #6b7280);
  }

  .filters {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
  }

  .tabs {
    display: flex;
    gap: 0.35rem;
    flex-wrap: wrap;
  }

  .tab,
  .toggle-resolved {
    padding: 0.4rem 0.75rem;
    border-radius: 0.5rem;
    font-size: 0.8125rem;
    font-weight: 500;
    text-decoration: none;
    color: var(--text-muted, #4b5563);
    border: 1px solid transparent;
  }

  .tab.active,
  .toggle-resolved.active {
    background: var(--surface-card, #fff);
    color: var(--text-primary, #111827);
    border-color: var(--border-color, #d1d5db);
  }

  .empty-card {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.5rem;
    padding: 2.5rem 1rem;
    border-radius: 0.75rem;
    border: 1px solid var(--border-color, #e5e7eb);
    background: var(--surface-card, #fff);
    color: var(--text-muted, #6b7280);
  }

  .error-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
  }

  .error-card {
    border: 1px solid var(--border-color, #e5e7eb);
    border-radius: 0.75rem;
    padding: 1rem;
    background: var(--surface-card, #fff);
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }

  .error-card.resolved {
    opacity: 0.65;
  }

  .error-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
    flex-wrap: wrap;
  }

  .badges {
    display: flex;
    gap: 0.4rem;
    flex-wrap: wrap;
  }

  .badge {
    font-size: 0.72rem;
    font-weight: 600;
    padding: 0.15rem 0.5rem;
    border-radius: 999px;
    background: #f3f4f6;
    color: #374151;
    text-transform: uppercase;
  }

  .badge.source-server {
    background: #fee2e2;
    color: #991b1b;
  }

  .badge.source-client {
    background: #fef3c7;
    color: #92400e;
  }

  .badge.source-satellite {
    background: #e0e7ff;
    color: #3730a3;
  }

  .badge.done {
    background: #dcfce7;
    color: #166534;
  }

  .time {
    font-size: 0.75rem;
    color: var(--text-muted, #6b7280);
  }

  .error-path {
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: 0.8125rem;
    color: var(--text-muted, #4b5563);
  }

  .error-message {
    margin: 0;
    font-size: 0.925rem;
    font-weight: 500;
    color: var(--text-primary, #111827);
    word-break: break-word;
  }

  .error-footer {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    margin-top: 0.25rem;
  }

  .btn-link {
    background: none;
    border: none;
    padding: 0;
    color: var(--accent, #2563eb);
    font-size: 0.8125rem;
    cursor: pointer;
    text-decoration: underline;
  }

  .stack {
    margin: 0.5rem 0 0;
    padding: 0.75rem;
    border-radius: 0.5rem;
    background: #111827;
    color: #f3f4f6;
    font-size: 0.75rem;
    overflow-x: auto;
    white-space: pre-wrap;
    word-break: break-word;
  }

  .empty {
    color: var(--text-muted, #6b7280);
  }
</style>
