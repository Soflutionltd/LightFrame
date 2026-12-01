<!--
  LIGHTFRAME - Pending Panel
  Tout ce qui attend une mise en ligne sur le site : pages modifiées, pages jamais publiées,
  styles et menus en brouillon. Rien ne part en ligne sans un clic ici ou sur « Publier ».
-->
<script lang="ts">
  import type { PendingChanges } from '#lib/types/page.js';
  import { Globe, Loader2 } from '#lib/components/icons.js';
  import { m } from '#lib/paraglide/messages.js';

  let {
    siteId,
    currentPageId,
    canPublish,
    settle,
    onpublishCurrent
  }: {
    siteId: string;
    currentPageId: string | null;
    /** Rôle éditeur ou plus : les autres voient la liste sans pouvoir mettre en ligne. */
    canPublish: boolean;
    /** Attend que le brouillon ouvert soit enregistré : la liste lit ce qui est en base. */
    settle: () => Promise<void>;
    /** Publie la page ouverte par le constructeur, qui met son propre état à jour. */
    onpublishCurrent: () => Promise<boolean>;
  } = $props();

  let reloadKey = $state(0);
  let busy = $state<string | null>(null);
  let confirmingAll = $state(false);
  let failure = $state<string | null>(null);

  async function fetchPending(id: string): Promise<PendingChanges> {
    await settle();
    const res = await fetch(`/api/sites/${id}/pending`);
    const body = (await res.json().catch(() => null)) as (PendingChanges & { message?: string }) | null;
    if (!res.ok || !body) throw new Error(body?.message ?? m.pend_unavailable());
    return body;
  }

  let pendingRequest = $derived.by(() => {
    void reloadKey;
    return fetchPending(siteId);
  });

  async function publishPage(pageId: string): Promise<void> {
    if (pageId === currentPageId) {
      if (!(await onpublishCurrent())) throw new Error(m.ed_publish_failed());
      return;
    }
    const res = await fetch(`/api/pages/${pageId}/publish`, { method: 'POST' });
    const body = (await res.json().catch(() => null)) as { message?: string } | null;
    if (!res.ok) throw new Error(body?.message ?? m.ed_publish_failed());
  }

  async function publishSettings(): Promise<void> {
    const res = await fetch(`/api/sites/${siteId}/publish-settings`, { method: 'POST' });
    const body = (await res.json().catch(() => null)) as { message?: string } | null;
    if (!res.ok) throw new Error(body?.message ?? m.ed_publish_failed());
  }

  /** Une action à la fois ; la liste est relue après, réussite ou échec. */
  async function run(key: string, action: () => Promise<void>) {
    if (busy) return;
    busy = key;
    failure = null;
    try {
      await action();
    } catch (cause) {
      failure = cause instanceof Error ? cause.message : m.ed_publish_failed();
    } finally {
      busy = null;
      confirmingAll = false;
      reloadKey++;
    }
  }

  /** Ne part en ligne que ce qui était affiché : si un brouillon a changé depuis, la liste est relue d'abord. */
  function publishAll(pending: PendingChanges) {
    return run('all', async () => {
      if ((await fetchPending(siteId)).stamp !== pending.stamp) throw new Error(m.pend_changed());
      for (const page of pending.pages) {
        if (page.state === 'modified') await publishPage(page.page_id);
      }
      if (pending.styles || pending.menus.length > 0) await publishSettings();
    });
  }
</script>

<div class="pending">
  <p class="intro">{m.pend_intro()}</p>

  {#await pendingRequest}
    <div class="state"><Loader2 size={18} class="spin" /> {m.pend_loading()}</div>
  {:then pending}
    {@const modified = pending.pages.filter((page) => page.state === 'modified')}
    {@const unpublished = pending.pages.filter((page) => page.state === 'never_published')}
    {@const hasSettings = pending.styles || pending.menus.length > 0}
    {@const total = modified.length + (hasSettings ? 1 : 0)}

    {#if failure}
      <p class="state state-error" role="alert">{failure}</p>
    {/if}

    {#if total === 0 && unpublished.length === 0}
      <div class="state state-empty">
        <Globe size={22} />
        <p>{m.pend_empty()}</p>
      </div>
    {/if}

    {#if modified.length > 0}
      <section>
        <h3>{m.pend_modified_title()}</h3>
        <ul>
          {#each modified as page (page.page_id)}
            <li class="row">
              <span class="row-text">
                <a class="row-title" href={`/app/sites/${siteId}/editor?page=${encodeURIComponent(page.page_id)}`}>{page.title}</a>
                {#if page.path}<span class="row-meta">{page.path}</span>{/if}
              </span>
              <button type="button" class="action" disabled={!canPublish || busy !== null} onclick={() => run(page.page_id, () => publishPage(page.page_id))}>
                {#if busy === page.page_id}<Loader2 size={13} class="spin" />{/if}
                {m.pend_publish()}
              </button>
            </li>
          {/each}
        </ul>
      </section>
    {/if}

    {#if hasSettings}
      <section>
        <h3>{m.pend_settings_title()}</h3>
        <ul>
          <li class="row">
            <span class="row-text">
              {#if pending.styles}<span class="row-title">{m.pend_styles()}</span>{/if}
              {#each pending.menus as name (name)}
                <span class="row-title">{m.pend_menu({ name })}</span>
              {/each}
              <span class="row-meta">{m.pend_settings_note()}</span>
            </span>
            <button type="button" class="action" disabled={!canPublish || busy !== null} onclick={() => run('settings', publishSettings)}>
              {#if busy === 'settings'}<Loader2 size={13} class="spin" />{/if}
              {m.pend_publish()}
            </button>
          </li>
        </ul>
      </section>
    {/if}

    {#if total > 1}
      {#if confirmingAll}
        <div class="confirm">
          <p>{m.pend_all_confirm({ count: total })}</p>
          <div class="confirm-actions">
            <button type="button" class="action" disabled={busy !== null} onclick={() => (confirmingAll = false)}>{m.common_cancel()}</button>
            <button type="button" class="action primary" disabled={busy !== null} onclick={() => publishAll(pending)}>
              {#if busy === 'all'}<Loader2 size={13} class="spin" />{/if}
              {m.pend_all_go()}
            </button>
          </div>
        </div>
      {:else}
        <button type="button" class="action primary wide" disabled={!canPublish || busy !== null} onclick={() => (confirmingAll = true)}>
          {m.pend_all({ count: total })}
        </button>
      {/if}
    {/if}

    {#if unpublished.length > 0}
      <section>
        <h3>{m.pend_unpublished_title()}</h3>
        <p class="intro">{m.pend_unpublished_note()}</p>
        <ul>
          {#each unpublished as page (page.page_id)}
            <li class="row">
              <span class="row-text">
                <a class="row-title" href={`/app/sites/${siteId}/editor?page=${encodeURIComponent(page.page_id)}`}>{page.title}</a>
                {#if page.path}<span class="row-meta">{page.path}</span>{/if}
              </span>
              <button type="button" class="action" disabled={!canPublish || busy !== null} onclick={() => run(page.page_id, () => publishPage(page.page_id))}>
                {#if busy === page.page_id}<Loader2 size={13} class="spin" />{/if}
                {m.pend_publish()}
              </button>
            </li>
          {/each}
        </ul>
      </section>
    {/if}

    {#if !canPublish && (total > 0 || unpublished.length > 0)}
      <p class="intro">{m.pend_denied()}</p>
    {/if}
  {:catch loadError}
    <p class="state state-error" role="alert">
      {loadError instanceof Error ? loadError.message : m.pend_unavailable()}
    </p>
  {/await}
</div>

<style>
  .pending {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: 16px;
    display: flex;
    flex-direction: column;
    gap: 16px;
  }

  .intro {
    margin: 0;
    font-size: 12px;
    line-height: 1.5;
    color: var(--color-text-muted);
  }

  .state {
    display: flex;
    align-items: center;
    gap: 8px;
    margin: 0;
    font-size: 13px;
    color: var(--color-text-secondary);
  }

  .state-error {
    color: var(--color-error);
  }

  .state-empty {
    flex-direction: column;
    text-align: center;
    padding: 24px 8px;
    color: var(--color-text-muted);
  }

  .state-empty p {
    margin: 0;
    font-size: 13px;
    line-height: 1.5;
  }

  section {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  h3 {
    margin: 0;
    font-size: 12px;
    font-weight: 600;
    color: var(--color-text-secondary);
  }

  ul {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 10px 12px;
    border: 1px solid var(--color-border);
    border-radius: 12px;
    background: var(--color-bg-primary);
  }

  .row-text {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }

  .row-title {
    font-size: 13px;
    font-weight: 600;
    color: var(--color-text-primary);
    text-decoration: none;
    overflow-wrap: anywhere;
  }

  a.row-title:hover {
    text-decoration: underline;
  }

  .row-meta {
    font-size: 11px;
    color: var(--color-text-muted);
    overflow-wrap: anywhere;
  }

  .action {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    flex-shrink: 0;
    padding: 7px 12px;
    border: 1px solid var(--color-border);
    border-radius: 9px;
    background: var(--color-bg-primary);
    color: var(--color-text-primary);
    font-size: 12px;
    font-weight: 600;
    cursor: pointer;
    transition: all var(--transition-fast);
  }

  .action:hover:not(:disabled) {
    border-color: var(--color-text-secondary);
  }

  .action:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  .action.primary {
    border-color: transparent;
    background: var(--color-text-primary);
    color: var(--color-bg-primary);
  }

  .action.wide {
    padding: 10px 12px;
  }

  .confirm {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 12px;
    border: 1px solid var(--color-border);
    border-radius: 12px;
    background: var(--color-bg-secondary);
  }

  .confirm p {
    margin: 0;
    font-size: 13px;
    line-height: 1.5;
    color: var(--color-text-primary);
  }

  .confirm-actions {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
  }

  .pending :global(.spin) {
    animation: pending-spin 0.9s linear infinite;
  }

  @keyframes pending-spin {
    to {
      transform: rotate(360deg);
    }
  }
</style>
