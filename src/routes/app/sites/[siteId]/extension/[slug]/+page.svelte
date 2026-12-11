<!--
  LIGHTFRAME — Coque plein écran pour une extension satellite (`/admin/extension/<slug>`).
  Reprend la barre haute du Website Builder (retour à l'accueil, fil d'Ariane, onglets structurés
  Contenus / Catalogue / Visuel / Moteur si déclarés, bouton d'aperçu public en haut à droite,
  panneau Code Couche B1 pour connecter le dépôt Git de l'extension et valider les brouillons IA).
-->
<script lang="ts">
  import { onMount } from 'svelte';
  import { page } from '$app/state';
  import { ExtensionToolbar } from '#lib/components/app/index.js';
  import type { ExtensionToolbarTab } from '#lib/components/app/extension-shell.js';
  import { Code, ExternalLink, Eye, GitBranch, RefreshCw, X } from '#lib/components/icons.js';
  import type { ExtensionCodeDraft, ExtensionCodeRepoConfig } from '#lib/server/extensions/code-repos.js';
  import { m } from '#lib/paraglide/messages.js';
  import type { PageData } from './$types';

  let { data }: { data: PageData } = $props();

  let siteId = $derived(page.params.siteId ?? '');
  let basePath = $derived(data.monoSite ? '/admin' : `/app/sites/${siteId}`);

  let toolbarTabs = $derived<ExtensionToolbarTab[]>(
    data.sections.map((section) => ({
      label: section.label,
      path: `/extension/${encodeURIComponent(data.slug)}?section=${encodeURIComponent(section.path)}`,
      active: 'exact'
    }))
  );

  let currentTabRelPath = $derived(
    data.activeSectionPath
      ? `/extension/${encodeURIComponent(data.slug)}?section=${encodeURIComponent(data.activeSectionPath)}`
      : ''
  );

  let iframeEl = $state<HTMLIFrameElement | null>(null);
  let frameLoading = $state(true);

  // Panneau Code (Couche B1)
  let codeDrawerOpen = $state(false);
  let codeConfig = $state<ExtensionCodeRepoConfig | null>(null);
  let codeDrafts = $state<ExtensionCodeDraft[]>([]);
  let repoInput = $state('');
  let branchInput = $state('main');
  let pathsInput = $state('src/');
  let previewTemplateInput = $state('');
  let tokenInput = $state('');
  let codeBusy = $state(false);
  let codeError = $state('');

  $effect(() => {
    void data.embedSrc;
    frameLoading = true;
  });

  $effect(() => {
    codeConfig = data.codeRepo;
    codeDrafts = data.codeDrafts;
    repoInput = data.codeRepo?.repoFullName ?? '';
    branchInput = data.codeRepo?.defaultBranch ?? 'main';
    pathsInput = data.codeRepo?.allowedPaths.join('\n') ?? 'src/';
    previewTemplateInput = data.codeRepo?.previewUrlTemplate ?? '';
    tokenInput = '';
    codeError = '';
  });

  async function refreshCodeState() {
    if (!data.canManageCode || !siteId) return;
    try {
      const res = await fetch(
        `/api/sites/${encodeURIComponent(siteId)}/extension-code?extensionKey=${encodeURIComponent(data.codeExtensionKey)}`
      );
      if (!res.ok) return;
      const body = (await res.json()) as { config: ExtensionCodeRepoConfig | null; drafts: ExtensionCodeDraft[] };
      codeConfig = body.config;
      codeDrafts = body.drafts ?? [];
    } catch {
      // Best-effort refresh
    }
  }

  async function saveCodeRepo(event: SubmitEvent) {
    event.preventDefault();
    codeBusy = true;
    codeError = '';
    try {
      const res = await fetch(`/api/sites/${encodeURIComponent(siteId)}/extension-code`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          action: 'save',
          extensionKey: data.codeExtensionKey,
          repoFullName: repoInput,
          defaultBranch: branchInput,
          allowedPaths: pathsInput,
          previewUrlTemplate: previewTemplateInput || null,
          ...(tokenInput.trim() ? { token: tokenInput.trim() } : {})
        })
      });
      const body = (await res.json().catch(() => ({}))) as {
        message?: string;
        config?: ExtensionCodeRepoConfig;
        drafts?: ExtensionCodeDraft[];
      };
      if (!res.ok) {
        codeError = body.message || `HTTP ${res.status}`;
        return;
      }
      if (body.config) codeConfig = body.config;
      if (body.drafts) codeDrafts = body.drafts;
      tokenInput = '';
    } catch (err) {
      codeError = err instanceof Error ? err.message : String(err);
    } finally {
      codeBusy = false;
    }
  }

  async function disconnectCodeRepo() {
    codeBusy = true;
    codeError = '';
    try {
      const res = await fetch(
        `/api/sites/${encodeURIComponent(siteId)}/extension-code?extensionKey=${encodeURIComponent(data.codeExtensionKey)}`,
        { method: 'DELETE' }
      );
      if (!res.ok) {
        codeError = `HTTP ${res.status}`;
        return;
      }
      codeConfig = null;
      codeDrafts = [];
      repoInput = '';
      tokenInput = '';
    } catch (err) {
      codeError = err instanceof Error ? err.message : String(err);
    } finally {
      codeBusy = false;
    }
  }

  async function runDraftAction(action: 'publish' | 'rollback', draftId: string) {
    codeBusy = true;
    codeError = '';
    try {
      const res = await fetch(`/api/sites/${encodeURIComponent(siteId)}/extension-code`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          action,
          extensionKey: data.codeExtensionKey,
          draftId
        })
      });
      const body = (await res.json().catch(() => ({}))) as { message?: string };
      if (!res.ok) {
        codeError = body.message || `HTTP ${res.status}`;
        return;
      }
      await refreshCodeState();
    } catch (err) {
      codeError = err instanceof Error ? err.message : String(err);
    } finally {
      codeBusy = false;
    }
  }

  function reloadFrame() {
    if (!iframeEl) return;
    frameLoading = true;
    try {
      iframeEl.contentWindow?.location.reload();
    } catch {
      iframeEl.src = data.embedSrc;
    }
  }

  onMount(() => {
    let ackReceived = false;

    function onWindowMessage(event: MessageEvent) {
      if (event.origin !== window.location.origin) return;
      const payload = event.data as { type?: unknown } | null;
      if (payload?.type === 'lightframe:refresh-ack') {
        ackReceived = true;
      }
    }

    function onExtensionMutated(event: Event) {
      const detail = (event as CustomEvent<{ screenPath?: string; refreshHint?: string | null }>).detail;
      if (detail?.refreshHint === 'code-draft') {
        void refreshCodeState();
        return;
      }
      if (detail?.screenPath && detail.screenPath !== data.screen.path) return;
      if (!iframeEl?.contentWindow) return;

      ackReceived = false;
      iframeEl.contentWindow.postMessage(
        {
          type: 'lightframe:refresh',
          source: 'lightframe-ai',
          refreshHint: detail?.refreshHint ?? 'reload'
        },
        window.location.origin
      );

      // Si le Worker satellite ne gère pas encore le message `lightframe:refresh`, on recharge doucement le cadre.
      setTimeout(() => {
        if (!ackReceived) reloadFrame();
      }, 280);
    }

    window.addEventListener('message', onWindowMessage);
    window.addEventListener('lf:extension-mutated', onExtensionMutated);
    return () => {
      window.removeEventListener('message', onWindowMessage);
      window.removeEventListener('lf:extension-mutated', onExtensionMutated);
    };
  });
</script>

<svelte:head>
  <title>{data.screen.label} | Lightframe</title>
</svelte:head>

<div class="screen-shell">
  <ExtensionToolbar
    backHref={basePath}
    siteName={data.siteName}
    title={data.screen.label}
    {basePath}
    tabs={toolbarTabs}
    currentRelPath={currentTabRelPath}
    staging={data.siteStaging === true}
  >
    {#snippet actions()}
      {#if data.publicPreviewHref}
        <a
          class="toolbar-action-btn primary"
          href={data.publicPreviewHref}
          target="_blank"
          rel="noopener noreferrer"
          title={m.extai_view_public()}
          aria-label={m.extai_view_public()}
          data-sveltekit-reload
          data-sveltekit-preload-data="off"
        >
          <Eye size={15} />
          <span class="toolbar-action-label">{m.extai_view_public()}</span>
        </a>
      {/if}
      {#if data.canManageCode}
        <button
          type="button"
          class="toolbar-action-btn"
          class:active={codeDrawerOpen}
          onclick={() => {
            codeDrawerOpen = !codeDrawerOpen;
            if (codeDrawerOpen) void refreshCodeState();
          }}
          aria-expanded={codeDrawerOpen}
          title={m.extcode_title()}
          aria-label={m.extcode_title()}
        >
          <Code size={15} />
          <span class="toolbar-action-label">{m.extcode_btn()}</span>
          {#if codeConfig}
            <span class="connected-dot" aria-hidden="true"></span>
          {/if}
        </button>
      {/if}
      <button
        type="button"
        class="toolbar-action-btn"
        onclick={reloadFrame}
        title={m.extai_reload_screen()}
        aria-label={m.extai_reload_screen()}
      >
        <RefreshCw size={15} class={frameLoading ? 'spin' : ''} />
        <span class="toolbar-action-label">{m.extai_reload_screen()}</span>
      </button>
      <a
        class="toolbar-action-btn"
        href={data.directHref}
        target="_blank"
        rel="noopener noreferrer"
        title={m.extai_open_standalone()}
        aria-label={m.extai_open_standalone()}
        data-sveltekit-reload
        data-sveltekit-preload-data="off"
      >
        <ExternalLink size={15} />
        <span class="toolbar-action-label">{m.extai_open_standalone()}</span>
      </a>
    {/snippet}
  </ExtensionToolbar>

  <div class="workspace-row">
    <div class="frame-wrap">
      <iframe
        bind:this={iframeEl}
        class="screen-frame"
        src={data.embedSrc}
        title={data.screen.label}
        onload={() => (frameLoading = false)}
      ></iframe>
    </div>

    {#if data.canManageCode && codeDrawerOpen}
      <aside class="code-drawer" aria-label={m.extcode_title()}>
        <div class="drawer-head">
          <h2><Code size={16} aria-hidden="true" /> {m.extcode_title()}</h2>
          <button
            type="button"
            class="icon-close-btn"
            onclick={() => (codeDrawerOpen = false)}
            aria-label={m.common_close()}
          >
            <X size={16} />
          </button>
        </div>

        <p class="drawer-intro">{m.extcode_intro()}</p>

        {#if codeError}
          <p class="drawer-error" role="alert">{codeError}</p>
        {/if}

        <form class="code-form" onsubmit={saveCodeRepo}>
          <label class="field">
            <span>{m.extcode_repo_label()}</span>
            <input type="text" bind:value={repoInput} placeholder="org/my-extension" required />
          </label>

          <label class="field">
            <span>{m.extcode_branch_label()}</span>
            <input type="text" bind:value={branchInput} placeholder="main" required />
          </label>

          <label class="field">
            <span>{m.extcode_paths_label()}</span>
            <textarea bind:value={pathsInput} rows="3" required></textarea>
          </label>

          <label class="field">
            <span>{m.extcode_preview_label()}</span>
            <input type="url" bind:value={previewTemplateInput} placeholder="https://{'{branch_slug}'}-ext.workers.dev" />
          </label>

          <label class="field">
            <span>{m.extcode_token_label()}</span>
            <input
              type="password"
              bind:value={tokenInput}
              autocomplete="off"
              placeholder={codeConfig?.hasToken ? m.extcode_token_saved({ hint: codeConfig.tokenHint }) : 'github_pat_...'}
              required={!codeConfig?.hasToken}
            />
          </label>

          <div class="form-actions">
            <button type="submit" class="btn-primary" disabled={codeBusy}>
              {m.extcode_save()}
            </button>
            {#if codeConfig}
              <button type="button" class="btn-secondary" disabled={codeBusy} onclick={disconnectCodeRepo}>
                {m.extcode_disconnect()}
              </button>
            {/if}
          </div>
        </form>

        <section class="drafts-section" aria-label={m.extcode_drafts_title()}>
          <h3><GitBranch size={15} aria-hidden="true" /> {m.extcode_drafts_title()}</h3>
          {#if codeDrafts.length === 0}
            <p class="empty-note">{m.extcode_no_drafts()}</p>
          {:else}
            <ul class="draft-list">
              {#each codeDrafts as draft (draft.id)}
                <li class="draft-card">
                  <div class="draft-top">
                    <span class="draft-branch">{draft.branchName}</span>
                    <span class="draft-status" data-status={draft.status}>
                      {draft.status === 'published'
                        ? m.extcode_status_published()
                        : draft.status === 'reverted'
                          ? m.extcode_status_reverted()
                          : m.extcode_status_draft()}
                    </span>
                  </div>
                  {#if draft.summary}
                    <p class="draft-summary">{draft.summary}</p>
                  {/if}
                  <div class="draft-links">
                    {#if draft.previewUrl}
                      <a href={draft.previewUrl} target="_blank" rel="noopener noreferrer">
                        {m.apv_open_preview()} <ExternalLink size={12} aria-hidden="true" />
                      </a>
                    {/if}
                    {#if draft.prUrl}
                      <a href={draft.prUrl} target="_blank" rel="noopener noreferrer">
                        {m.apv_open_pr()} <ExternalLink size={12} aria-hidden="true" />
                      </a>
                    {/if}
                  </div>
                  <div class="draft-actions">
                    {#if draft.status === 'draft' && draft.prNumber}
                      <button
                        type="button"
                        class="btn-primary small"
                        disabled={codeBusy}
                        onclick={() => runDraftAction('publish', draft.id)}
                      >
                        {m.extcode_publish_btn()}
                      </button>
                    {:else if draft.status === 'published' && draft.baseSha}
                      <button
                        type="button"
                        class="btn-secondary small"
                        disabled={codeBusy}
                        onclick={() => runDraftAction('rollback', draft.id)}
                      >
                        {m.extcode_rollback_btn()}
                      </button>
                    {/if}
                  </div>
                </li>
              {/each}
            </ul>
          {/if}
        </section>
      </aside>
    {/if}
  </div>
</div>

<style>
  .screen-shell {
    display: flex;
    flex-direction: column;
    flex: 1;
    height: 100%;
    width: 100%;
    min-height: 0;
  }

  .workspace-row {
    display: flex;
    flex: 1;
    min-height: 0;
    position: relative;
  }

  .toolbar-action-btn {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 36px;
    padding: 0 12px;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    background: var(--color-bg-primary);
    color: var(--color-text-secondary);
    font-size: 13px;
    font-weight: 500;
    text-decoration: none;
    cursor: pointer;
    box-shadow: var(--shadow-xs);
    transition: all var(--transition-fast);
  }

  .toolbar-action-btn:hover {
    background: var(--color-bg-tertiary);
    color: var(--color-text-primary);
    box-shadow: var(--shadow-sm);
  }

  .toolbar-action-btn.primary {
    border-color: var(--color-primary);
    color: var(--color-primary);
    font-weight: 600;
  }

  .toolbar-action-btn.primary:hover,
  .toolbar-action-btn.active {
    background: var(--color-primary);
    border-color: var(--color-primary);
    color: var(--color-on-primary, #fff);
  }

  .toolbar-action-btn:focus-visible {
    outline: 2px solid var(--color-primary);
    outline-offset: 2px;
  }

  .connected-dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: var(--color-success, #16a34a);
    flex-shrink: 0;
  }

  .frame-wrap {
    flex: 1;
    min-width: 0;
    min-height: 0;
    position: relative;
    background: var(--color-bg-primary);
  }

  .screen-frame {
    width: 100%;
    height: 100%;
    border: none;
    display: block;
    background: var(--color-bg-primary);
  }

  .code-drawer {
    width: 380px;
    max-width: 100%;
    border-left: 1px solid var(--color-border);
    background: var(--color-bg-primary);
    padding: 16px;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: 14px;
    flex-shrink: 0;
  }

  .drawer-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  .drawer-head h2 {
    margin: 0;
    font-size: 14px;
    font-weight: 600;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    color: var(--color-text-primary);
  }

  .icon-close-btn {
    width: 30px;
    height: 30px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    background: transparent;
    color: var(--color-text-secondary);
    cursor: pointer;
  }

  .drawer-intro {
    margin: 0;
    font-size: 12px;
    line-height: 1.5;
    color: var(--color-text-secondary);
  }

  .drawer-error {
    margin: 0;
    padding: 8px 10px;
    border-radius: var(--radius-md);
    background: var(--color-error-bg, #fee2e2);
    color: var(--color-error, #b91c1c);
    font-size: 12px;
  }

  .code-form {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .field {
    display: flex;
    flex-direction: column;
    gap: 4px;
    font-size: 12px;
    color: var(--color-text-secondary);
  }

  .field input,
  .field textarea {
    padding: 8px 10px;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    background: var(--color-bg-secondary);
    color: var(--color-text-primary);
    font: inherit;
    font-size: 13px;
  }

  .form-actions {
    display: flex;
    gap: 8px;
    flex-wrap: wrap;
  }

  .btn-primary,
  .btn-secondary {
    height: 34px;
    padding: 0 12px;
    border-radius: var(--radius-md);
    font-size: 12px;
    font-weight: 600;
    cursor: pointer;
  }

  .btn-primary {
    border: none;
    background: var(--color-primary);
    color: var(--color-on-primary, #fff);
  }

  .btn-secondary {
    border: 1px solid var(--color-border);
    background: transparent;
    color: var(--color-text-primary);
  }

  .btn-primary.small,
  .btn-secondary.small {
    height: 28px;
    padding: 0 10px;
    font-size: 12px;
  }

  .drafts-section {
    border-top: 1px solid var(--color-border);
    padding-top: 12px;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .drafts-section h3 {
    margin: 0;
    font-size: 13px;
    font-weight: 600;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    color: var(--color-text-primary);
  }

  .empty-note {
    margin: 0;
    font-size: 12px;
    color: var(--color-text-muted);
  }

  .draft-list {
    margin: 0;
    padding: 0;
    list-style: none;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .draft-card {
    padding: 10px;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    background: var(--color-bg-secondary);
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .draft-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  .draft-branch {
    font-family: var(--font-mono, ui-monospace, monospace);
    font-size: 12px;
    font-weight: 600;
    color: var(--color-text-primary);
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .draft-status {
    font-size: 11px;
    font-weight: 600;
    padding: 2px 7px;
    border-radius: var(--radius-full);
    background: var(--color-bg-tertiary);
    color: var(--color-text-secondary);
  }

  .draft-summary {
    margin: 0;
    font-size: 12px;
    color: var(--color-text-secondary);
  }

  .draft-links {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
    font-size: 12px;
  }

  .draft-links a {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    color: var(--color-primary);
    text-decoration: underline;
  }

  .draft-actions {
    display: flex;
    gap: 6px;
  }

  :global(.screen-shell .spin) {
    animation: lf-spin 0.8s linear infinite;
  }

  @keyframes lf-spin {
    to {
      transform: rotate(360deg);
    }
  }

  @media (max-width: 768px) {
    .toolbar-action-btn {
      padding: 0 10px;
    }

    .toolbar-action-label {
      display: none;
    }

    .code-drawer {
      position: absolute;
      inset: 0 0 0 auto;
      z-index: 40;
      box-shadow: var(--shadow-lg);
    }
  }
</style>
