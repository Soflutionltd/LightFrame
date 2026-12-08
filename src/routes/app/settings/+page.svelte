<!--
  LIGHTFRAME — Réglages de l'espace : clés d'API
-->
<script lang="ts">
  import { refreshAll } from '$app/navigation';
  import type { ApiKeyRecord } from '#lib/server/api-keys.js';
  import { APP_EVENTS_SCOPE } from '#lib/types/appstats.js';
  import { m } from '#lib/paraglide/messages.js';
  import { getLocale } from '#lib/i18n.js';

  const SLOT = '\u0000';
  /** Clé complète (API v1, assistants) ou clé d'envoi des statistiques d'application, à embarquer dans une application. */
  type KeyKind = 'full' | 'app';

  let { data } = $props();

  const [hintBefore, hintAfter] = $derived(m.keys_hint({ code: SLOT }).split(SLOT));

  let keys = $state<ApiKeyRecord[]>([]);
  let keyName = $state(m.keys_default_name());
  let keySiteId = $state('');
  let keyKind = $state<KeyKind>('full');
  let creating = $state(false);
  let freshSecret = $state<string | null>(null);
  let errorMsg = $state('');

  $effect(() => {
    keys = (data.keys ?? []) as ApiKeyRecord[];
  });

  async function createKey() {
    if (!data.writable || creating) return;
    errorMsg = '';
    freshSecret = null;
    // Une clé d'envoi désigne toujours un site : c'est lui qui reçoit les événements.
    if (keyKind === 'app' && !keySiteId) {
      errorMsg = m.keys_app_needs_site();
      return;
    }
    creating = true;
    try {
      const res = await fetch('/api/settings/api-keys', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: keyName.trim() || m.keys_fallback_name(),
          siteId: keySiteId || null,
          scopes: keyKind === 'app' ? [APP_EVENTS_SCOPE] : ['*']
        })
      });
      if (!res.ok) throw new Error(m.keys_create_failed());
      const body = (await res.json()) as { secret: string };
      freshSecret = body.secret;
      await refreshAll();
    } catch (e) {
      errorMsg = e instanceof Error ? e.message : m.keys_create_failed();
    } finally {
      creating = false;
    }
  }

  async function revokeKey(id: string) {
    if (!confirm(m.keys_revoke_confirm())) return;
    const res = await fetch(`/api/settings/api-keys/${id}`, { method: 'DELETE' });
    if (!res.ok) {
      errorMsg = m.keys_revoke_failed();
      return;
    }
    await refreshAll();
  }

  function formatDate(iso: string | null) {
    if (!iso) return '—';
    try {
      return new Date(iso).toLocaleString(getLocale());
    } catch {
      return iso;
    }
  }
</script>

<svelte:head>
  <title>{m.nav_settings()} — Lightframe</title>
</svelte:head>

<div class="workspace-page">
  <h1 class="page-title">{m.nav_settings()}</h1>

  <section class="workspace-card">
    <h2 class="card-title">{m.keys_title()}</h2>
    <p class="card-hint">{hintBefore}<code>/api/v1</code>{hintAfter}</p>

    {#if !data.writable}
      <p class="warn">{m.keys_needs_d1()}</p>
    {:else}
      <div class="create-row">
        <label class="field grow">
          <span class="label">{m.common_name()}</span>
          <input class="input" type="text" bind:value={keyName} />
        </label>
        <label class="field grow">
          <span class="label">{m.keys_kind()}</span>
          <select class="input" bind:value={keyKind} aria-describedby={keyKind === 'app' ? 'key-kind-hint' : undefined}>
            <option value="full">{m.keys_kind_full()}</option>
            <option value="app">{m.keys_kind_app()}</option>
          </select>
        </label>
        <label class="field grow">
          <span class="label">{keyKind === 'app' ? m.keys_site_required() : m.keys_site()}</span>
          <select class="input" bind:value={keySiteId}>
            <option value="">{keyKind === 'app' ? m.keys_site_choose() : m.nav_all_sites()}</option>
            {#each data.sites as site (site.id)}
              <option value={site.id}>{site.name}</option>
            {/each}
          </select>
        </label>
        <button type="button" class="btn-primary" disabled={creating} onclick={createKey}>
          {creating ? '…' : m.keys_create()}
        </button>
      </div>

      {#if keyKind === 'app'}
        <p id="key-kind-hint" class="kind-hint">{m.keys_kind_app_hint()}</p>
      {/if}

      {#if freshSecret}
        <div class="secret-box" role="status">
          <p class="secret-label">{m.keys_copy_now()}</p>
          <code class="secret">{freshSecret}</code>
        </div>
      {/if}

      {#if errorMsg}
        <p class="warn" role="alert">{errorMsg}</p>
      {/if}

      <ul class="key-list">
        {#each keys as k (k.id)}
          <li class="key-row" class:revoked={Boolean(k.revoked_at)}>
            <div>
              <strong>{k.name}</strong>
              <span class="meta">{k.key_prefix}…</span>
              <span class="meta">
                {m.keys_scopes({ scopes: k.scopes.length === 1 && k.scopes[0] === APP_EVENTS_SCOPE ? m.keys_kind_app() : k.scopes.join(', ') })}
              </span>
              <span class="meta">{m.keys_created({ date: formatDate(k.created_at) })}</span>
              <span class="meta">{m.keys_last_used({ date: formatDate(k.last_used_at) })}</span>
              {#if k.revoked_at}
                <span class="badge">{m.keys_revoked()}</span>
              {/if}
            </div>
            {#if !k.revoked_at}
              <button type="button" class="btn-danger-outline" onclick={() => revokeKey(k.id)}>
                {m.keys_revoke()}
              </button>
            {/if}
          </li>
        {:else}
          <li class="empty">{m.keys_none()}</li>
        {/each}
      </ul>
    {/if}
  </section>
</div>

<style>
  .workspace-page {
    min-height: 100%;
    padding: 32px 32px 64px;
    max-width: 720px;
    margin: 0 auto;
    background: var(--color-bg-secondary);
  }

  .page-title {
    margin: 0 0 28px;
    font-size: 1.75rem;
    font-weight: 700;
    letter-spacing: -0.025em;
    color: var(--color-text-primary);
  }

  .workspace-card {
    background: white;
    border: 1px solid var(--color-border);
    border-radius: 12px;
    padding: 32px;
    margin-bottom: 24px;
  }

  .card-title {
    margin: 0 0 8px;
    font-size: 1.125rem;
    font-weight: 700;
    color: var(--color-text-primary);
    letter-spacing: -0.02em;
  }

  .card-hint {
    margin: 0 0 24px;
    font-size: 0.9375rem;
    line-height: 1.6;
    color: var(--color-text-secondary);
    max-width: 52ch;
  }

  .field {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .field.grow {
    flex: 1;
    min-width: 140px;
  }

  .label {
    font-size: 0.8125rem;
    font-weight: 600;
    color: var(--color-text-secondary);
    text-transform: uppercase;
    letter-spacing: 0.04em;
  }

  .input {
    width: 100%;
    padding: 12px 14px;
    font-size: 0.9375rem;
    color: var(--color-text-primary);
    background: var(--color-bg-secondary);
    border: 1px solid var(--color-border);
    border-radius: 10px;
    outline: none;
    box-sizing: border-box;
  }

  .create-row {
    display: flex;
    flex-wrap: wrap;
    gap: 12px;
    align-items: flex-end;
    margin-bottom: 20px;
  }

  .kind-hint {
    margin: -8px 0 20px;
    max-width: 60ch;
    font-size: 0.875rem;
    line-height: 1.6;
    color: var(--color-text-secondary);
  }

  .btn-primary {
    padding: 12px 20px;
    font-weight: 600;
    color: white;
    background: var(--color-primary, #0f172a);
    border: none;
    border-radius: 10px;
    cursor: pointer;
  }

  .btn-primary:disabled {
    opacity: 0.6;
    cursor: not-allowed;
  }

  .btn-danger-outline {
    padding: 10px 20px;
    font-size: 0.875rem;
    font-weight: 600;
    color: var(--color-error);
    background: transparent;
    border: 1px solid var(--color-error);
    border-radius: 10px;
    cursor: pointer;
  }

  .secret-box {
    margin-bottom: 16px;
    padding: 16px;
    border-radius: 10px;
    background: #ecfdf5;
    border: 1px solid #a7f3d0;
  }

  .secret-label {
    margin: 0 0 8px;
    font-size: 0.875rem;
  }

  .secret {
    display: block;
    word-break: break-all;
    font-size: 0.8125rem;
  }

  .key-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .key-row {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    gap: 12px;
    padding: 14px 0;
    border-top: 1px solid var(--color-border);
  }

  .key-row.revoked {
    opacity: 0.55;
  }

  .meta {
    display: block;
    font-size: 0.8125rem;
    color: var(--color-text-secondary);
  }

  .badge {
    display: inline-block;
    margin-top: 4px;
    font-size: 0.75rem;
    font-weight: 600;
    color: var(--color-error);
  }

  .empty {
    color: var(--color-text-secondary);
    font-size: 0.9375rem;
  }

  .warn {
    color: var(--color-error);
    font-size: 0.875rem;
  }

  code {
    font-size: 0.85em;
  }
</style>
