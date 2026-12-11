<!--
  LIGHTFRAME — Panneau latéral droit IA fixe (façon Cursor) pour les écrans d'extension.
  Largeur fixe 360 px sur desktop (tiroir superposé sur mobile), défilement interne borné,
  connexion IA unifiée (AiConnectionPanel) et outils LightFrame + satellite actifs par défaut.
-->
<script lang="ts">
  import { tick } from 'svelte';
  import { invalidateAll } from '$app/navigation';
  import {
    ArrowUp,
    Check,
    ExternalLink,
    KeyRound,
    Loader2,
    Sparkles,
    Trash2,
    X
  } from '#lib/components/icons.js';
  import type { AiChatProvider, AiModelPreset } from '#lib/ai/models.js';
  import {
    DEFAULT_LOCAL_AI_CONFIG,
    loadLocalAiConfig,
    runLocalExtensionChat,
    type LocalAiConfig
  } from '#lib/ai/local-config.js';
  import type {
    ExtensionAiToolDefinition,
    PendingExtensionToolAction
  } from '#lib/extensions/ai-tools.js';
  import type { ExtensionId } from '#lib/extensions/index.js';
  import AiConnectionPanel from '#lib/components/ai/AiConnectionPanel.svelte';
  import { m } from '#lib/paraglide/messages.js';

  interface ChatEntry {
    id: string;
    role: 'user' | 'assistant';
    content: string;
    executedCount?: number;
    mutated?: boolean;
  }

  interface ChatConfig {
    configured: boolean;
    provider: AiChatProvider;
    model: string;
    modelLabel: string;
    usingSiteKey: boolean;
    presets: AiModelPreset[];
    canConfigure: boolean;
  }

  interface Props {
    siteId: string;
    kind: 'builtin' | 'satellite';
    extensionId?: ExtensionId;
    screenPath?: string;
    label: string;
    open?: boolean;
  }

  let { siteId, kind, extensionId, screenPath, label, open = $bindable(false) }: Props = $props();

  let settingsOpen = $state(false);
  let prompt = $state('');
  let isSending = $state(false);
  let isConfirming = $state(false);
  let errorMessage = $state('');
  let messages = $state<ChatEntry[]>([]);
  let tools = $state<ExtensionAiToolDefinition[]>([]);
  let pendingActions = $state<PendingExtensionToolAction[]>([]);
  let config = $state<ChatConfig>({
    configured: false,
    provider: 'workers-ai',
    model: '',
    modelLabel: '',
    usingSiteKey: false,
    presets: [],
    canConfigure: false
  });
  let selectedModel = $state('');
  let localAi = $state<LocalAiConfig>(DEFAULT_LOCAL_AI_CONFIG);
  let messagesViewport = $state<HTMLDivElement | null>(null);

  let contextKey = $derived(
    kind === 'builtin' ? `builtin:${extensionId ?? ''}` : `satellite:${screenPath ?? ''}`
  );
  let usingLocal = $derived(localAi.enabled && localAi.baseUrl.trim() !== '' && localAi.model.trim() !== '');
  let canSend = $derived(
    !isSending && !isConfirming && prompt.trim().length > 0 && (usingLocal || config.configured)
  );
  let activeModelChip = $derived.by(() => {
    if (usingLocal) return `${localAi.model} (${localAi.serverLabel || m.aichat_set_provider_local()})`;
    const preset = config.presets.find((p) => p.id === (selectedModel || config.model));
    return preset?.label || selectedModel || config.modelLabel || m.aichat_configure();
  });

  $effect(() => {
    localAi = loadLocalAiConfig(siteId);
  });

  $effect(() => {
    const currentSiteId = siteId;
    const currentKind = kind;
    const currentExtId = extensionId;
    const currentPath = screenPath;
    void contextKey;
    if (!currentSiteId) return;

    messages = [];
    pendingActions = [];
    errorMessage = '';

    const qs = new URLSearchParams({ kind: currentKind });
    if (currentKind === 'builtin' && currentExtId) qs.set('extensionId', currentExtId);
    if (currentKind === 'satellite' && currentPath) qs.set('screenPath', currentPath);

    let cancelled = false;
    fetch(`/api/sites/${encodeURIComponent(currentSiteId)}/extension-ai?${qs.toString()}`, {
      credentials: 'same-origin'
    })
      .then((res) =>
        res.ok
          ? (res.json() as Promise<{
              tools?: ExtensionAiToolDefinition[];
              config?: ChatConfig;
            }>)
          : null
      )
      .then((data) => {
        if (cancelled || !data) return;
        tools = Array.isArray(data.tools) ? data.tools : [];
        if (data.config) {
          config = data.config;
          selectedModel = data.config.model;
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  });

  async function scrollToBottom() {
    await tick();
    if (messagesViewport) messagesViewport.scrollTop = messagesViewport.scrollHeight;
  }

  async function notifyMutation(refreshHint: string | null) {
    if (kind === 'builtin') {
      await invalidateAll();
    } else if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('lf:extension-mutated', {
          detail: { screenPath, refreshHint: refreshHint ?? 'reload' }
        })
      );
    }
  }

  async function send() {
    const text = prompt.trim();
    if (!text || isSending || isConfirming) return;

    errorMessage = '';
    prompt = '';
    settingsOpen = false;
    isSending = true;

    const historySnapshot = messages.slice(-10).map((entry) => ({
      role: entry.role,
      content: entry.content
    }));
    messages = [...messages, { id: crypto.randomUUID(), role: 'user', content: text }];
    await scrollToBottom();

    try {
      if (usingLocal) {
        const localRes = await runLocalExtensionChat({
          config: localAi,
          contextLabel: label,
          message: text,
          history: historySnapshot,
          tools
        });
        let executedCount = 0;
        let mutated = false;
        let refreshHint: string | null = null;
        const mutatingCalls = localRes.toolCalls.filter(
          (call) => tools.find((t) => t.name === call.name)?.mutating === true
        );
        if (mutatingCalls.length > 1) {
          pendingActions = mutatingCalls.map((call) => ({
            id: crypto.randomUUID(),
            tool: call.name,
            arguments: call.arguments,
            summary: `${call.name}(${JSON.stringify(call.arguments).slice(0, 80)})`
          }));
        } else {
          for (const call of localRes.toolCalls.slice(0, 6)) {
            const execRes = await fetch(`/api/sites/${encodeURIComponent(siteId)}/extension-ai`, {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              credentials: 'same-origin',
              body: JSON.stringify({
                mode: 'execute_local_tool',
                kind,
                extensionId,
                screenPath,
                tool: call.name,
                arguments: call.arguments
              })
            });
            if (execRes.ok) {
              const payload = (await execRes.json()) as { ok?: boolean; refreshHint?: string };
              executedCount += 1;
              if (payload.ok && tools.find((t) => t.name === call.name)?.mutating) {
                mutated = true;
                if (payload.refreshHint) refreshHint = payload.refreshHint;
              }
            }
          }
        }

        messages = [
          ...messages,
          {
            id: crypto.randomUUID(),
            role: 'assistant',
            content: localRes.reply || m.extai_done(),
            executedCount,
            mutated
          }
        ];
        if (mutated) await notifyMutation(refreshHint);
        await scrollToBottom();
        return;
      }

      const res = await fetch(`/api/sites/${encodeURIComponent(siteId)}/extension-ai`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          mode: 'chat',
          kind,
          extensionId,
          screenPath,
          message: text,
          history: historySnapshot,
          modelOverride: selectedModel && selectedModel !== config.model ? selectedModel : undefined
        })
      });

      const data = (await res.json().catch(() => null)) as {
        message?: string;
        reply?: string;
        executed?: Array<{ ok: boolean }>;
        pendingActions?: PendingExtensionToolAction[];
        mutated?: boolean;
        refreshHint?: string | null;
      } | null;

      if (!res.ok || !data) {
        errorMessage = data?.message || m.aichat_err_failed();
        return;
      }

      messages = [
        ...messages,
        {
          id: crypto.randomUUID(),
          role: 'assistant',
          content: data.reply || m.extai_done(),
          executedCount: data.executed?.length ?? 0,
          mutated: Boolean(data.mutated)
        }
      ];

      if (Array.isArray(data.pendingActions) && data.pendingActions.length > 0) {
        pendingActions = data.pendingActions;
      }

      if (data.mutated) {
        await notifyMutation(data.refreshHint ?? null);
      }
      await scrollToBottom();
    } catch (err) {
      errorMessage = err instanceof Error ? err.message : m.aichat_err_failed();
    } finally {
      isSending = false;
    }
  }

  async function confirmPendingActions() {
    if (pendingActions.length === 0 || isConfirming) return;
    isConfirming = true;
    errorMessage = '';
    const batch = [...pendingActions];
    try {
      const res = await fetch(`/api/sites/${encodeURIComponent(siteId)}/extension-ai`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          mode: 'confirm',
          kind,
          extensionId,
          screenPath,
          actions: batch
        })
      });
      const data = (await res.json().catch(() => null)) as {
        executed?: Array<{ ok: boolean }>;
        mutated?: boolean;
        refreshHint?: string | null;
        message?: string;
      } | null;
      if (!res.ok || !data) {
        errorMessage = data?.message || m.aichat_err_failed();
        return;
      }
      pendingActions = [];
      const okCount = (data.executed ?? []).filter((entry) => entry.ok).length;
      messages = [
        ...messages,
        {
          id: crypto.randomUUID(),
          role: 'assistant',
          content: m.extai_applied_count({ count: String(okCount) }),
          executedCount: okCount,
          mutated: Boolean(data.mutated)
        }
      ];
      if (data.mutated) await notifyMutation(data.refreshHint ?? null);
      await scrollToBottom();
    } catch (err) {
      errorMessage = err instanceof Error ? err.message : m.aichat_err_failed();
    } finally {
      isConfirming = false;
    }
  }

  function cancelPendingActions() {
    pendingActions = [];
  }

  function handleKeydown(event: KeyboardEvent) {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      void send();
    }
  }

  function handleWindowKeydown(event: KeyboardEvent) {
    if (event.key !== 'Escape' || !open) return;
    if (settingsOpen) {
      settingsOpen = false;
    } else {
      open = false;
    }
  }
</script>

<svelte:window onkeydown={handleWindowKeydown} />

{#if open}
  <button
    type="button"
    class="ai-drawer-backdrop"
    aria-label={m.common_close()}
    onclick={() => (open = false)}
  ></button>

  <aside class="ai-drawer" aria-label={m.extai_panel_title()}>
    <header class="drawer-head">
      <div class="drawer-title">
        <Sparkles size={15} />
        <span>{settingsOpen ? m.aichat_set_title() : m.extai_panel_title()}</span>
        {#if !settingsOpen && tools.length > 0}
          <span class="tools-pill">{m.extai_tools_count({ count: String(tools.length) })}</span>
        {/if}
      </div>

      <div class="drawer-actions">
        {#if !settingsOpen && messages.length > 0}
          <button
            type="button"
            class="icon-btn"
            onclick={() => {
              messages = [];
              pendingActions = [];
              errorMessage = '';
            }}
            title={m.aichat_clear()}
            aria-label={m.aichat_clear()}
          >
            <Trash2 size={14} />
          </button>
        {/if}
        <button
          type="button"
          class="icon-btn"
          class:is-active={settingsOpen}
          onclick={() => (settingsOpen = !settingsOpen)}
          title={m.aichat_set_title()}
          aria-label={m.aichat_set_title()}
          aria-pressed={settingsOpen}
        >
          <KeyRound size={14} />
        </button>
        <button
          type="button"
          class="icon-btn"
          onclick={() => (open = false)}
          title={m.common_close()}
          aria-label={m.common_close()}
        >
          <X size={15} />
        </button>
      </div>
    </header>

    {#if settingsOpen}
      <div class="drawer-settings">
        <div class="settings-top">
          <a class="connect-link" href="/app/sites/{siteId}/connect" target="_blank" rel="noopener">
            <span>{m.aichat_open_full_settings()}</span>
            <ExternalLink size={12} />
          </a>
        </div>
        <AiConnectionPanel
          {siteId}
          canConfigure={config.canConfigure}
          compact={true}
          onConfigChange={(nextConfig) => {
            config = nextConfig;
            selectedModel = nextConfig.model;
            errorMessage = '';
          }}
          onLocalChange={(nextLocal) => {
            localAi = nextLocal;
            errorMessage = '';
          }}
        />
      </div>
    {:else}
      <div class="drawer-messages" bind:this={messagesViewport}>
        {#if messages.length === 0 && !isSending}
          <div class="drawer-empty">
            <span class="empty-icon" aria-hidden="true"><Sparkles size={18} /></span>
            <p class="empty-text">{m.extai_welcome()}</p>
          </div>
        {/if}

        {#each messages as msg (msg.id)}
          <div class="chat-msg" class:is-user={msg.role === 'user'} class:is-assistant={msg.role === 'assistant'}>
            <div class="chat-bubble">{msg.content}</div>
            {#if msg.role === 'assistant' && msg.mutated}
              <div class="chat-foot">
                <span class="edits-pill">{m.extai_updated_badge()}</span>
              </div>
            {/if}
          </div>
        {/each}

        {#if pendingActions.length > 0}
          <div class="confirm-card">
            <p class="confirm-title">{m.extai_confirm_title({ count: String(pendingActions.length) })}</p>
            <ul class="confirm-list">
              {#each pendingActions as act (act.id)}
                <li><code>{act.summary}</code></li>
              {/each}
            </ul>
            <div class="confirm-actions">
              <button
                type="button"
                class="btn-confirm"
                onclick={() => void confirmPendingActions()}
                disabled={isConfirming}
              >
                {#if isConfirming}<Loader2 size={13} class="spin" />{:else}<Check size={13} />{/if}
                <span>{m.extai_apply_actions()}</span>
              </button>
              <button
                type="button"
                class="btn-cancel"
                onclick={cancelPendingActions}
                disabled={isConfirming}
              >
                {m.common_cancel()}
              </button>
            </div>
          </div>
        {/if}

        {#if isSending}
          <div class="chat-msg is-assistant">
            <div class="chat-bubble is-loading">
              <Loader2 size={14} class="spin" />
              <span>{m.common_loading()}</span>
            </div>
          </div>
        {/if}
      </div>

      {#if errorMessage}
        <div class="error-strip" role="alert">
          <span>{errorMessage}</span>
          <button type="button" class="icon-btn" onclick={() => (errorMessage = '')} aria-label={m.common_close()}>
            <X size={13} />
          </button>
        </div>
      {/if}

      <footer class="drawer-composer">
        <textarea
          class="composer-input"
          rows={2}
          bind:value={prompt}
          onkeydown={handleKeydown}
          placeholder={usingLocal || config.configured ? m.extai_placeholder() : m.aichat_need_key()}
          disabled={isSending || isConfirming}
          aria-label={usingLocal || config.configured ? m.extai_placeholder() : m.aichat_need_key()}
        ></textarea>

        <div class="composer-bar-footer">
          {#if !usingLocal && config.configured && config.presets.length > 0}
            <select
              class="model-chip"
              bind:value={selectedModel}
              aria-label={m.aichat_model_aria()}
              title={activeModelChip}
            >
              {#each config.presets as preset (preset.id)}
                <option value={preset.id}>{preset.label}</option>
              {/each}
            </select>
          {:else}
            <button
              type="button"
              class="model-chip-btn"
              onclick={() => (settingsOpen = true)}
              title={m.aichat_set_title()}
            >
              <span>{activeModelChip}</span>
            </button>
          {/if}

          <button
            type="button"
            class="send-btn"
            onclick={() => void send()}
            disabled={!canSend}
            aria-label={m.aichat_send()}
            title={m.aichat_send()}
          >
            {#if isSending}<Loader2 size={15} class="spin" />{:else}<ArrowUp size={15} />{/if}
          </button>
        </div>
      </footer>
    {/if}
  </aside>
{/if}

<style>
  .ai-drawer-backdrop {
    display: none;
  }

  .ai-drawer {
    width: 360px;
    flex-shrink: 0;
    height: 100%;
    display: flex;
    flex-direction: column;
    background: var(--color-bg-solid, #ffffff);
    border-left: 1px solid var(--color-border-hover);
    overflow: hidden;
  }

  .drawer-head {
    height: 56px;
    flex-shrink: 0;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 0 12px 0 14px;
    border-bottom: 1px solid var(--color-border);
  }

  .drawer-title {
    display: flex;
    align-items: center;
    gap: 7px;
    min-width: 0;
    font-size: 13px;
    font-weight: 600;
    color: var(--color-text-primary);
  }

  .drawer-title > span:first-of-type {
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .tools-pill {
    font-size: 11px;
    font-weight: 600;
    padding: 2px 7px;
    border-radius: 999px;
    background: var(--color-bg-secondary);
    color: var(--color-text-secondary);
    white-space: nowrap;
    flex-shrink: 0;
  }

  .drawer-actions {
    display: flex;
    align-items: center;
    gap: 4px;
    flex-shrink: 0;
  }

  .icon-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 30px;
    height: 30px;
    border-radius: 8px;
    border: none;
    background: transparent;
    color: var(--color-text-secondary);
    cursor: pointer;
    transition: background-color var(--transition-fast), color var(--transition-fast);
  }

  .icon-btn:hover,
  .icon-btn.is-active {
    background: var(--color-bg-secondary);
    color: var(--color-text-primary);
  }

  .icon-btn:focus-visible,
  .send-btn:focus-visible,
  .model-chip:focus-visible,
  .model-chip-btn:focus-visible {
    outline: 2px solid var(--color-primary);
    outline-offset: 2px;
  }

  .drawer-settings {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: 12px 14px 20px;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .settings-top {
    display: flex;
    justify-content: flex-end;
  }

  .connect-link {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    font-size: 12px;
    font-weight: 600;
    color: var(--color-text-secondary);
    text-decoration: none;
  }

  .connect-link:hover {
    color: var(--color-text-primary);
    text-decoration: underline;
  }

  .drawer-messages {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: 14px;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .drawer-empty {
    margin: auto 0;
    padding: 18px 14px;
    border-radius: 14px;
    background: var(--color-bg-secondary);
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 8px;
  }

  .empty-icon {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 32px;
    height: 32px;
    border-radius: 10px;
    background: var(--color-bg-solid, #ffffff);
    color: var(--color-text-primary);
    border: 1px solid var(--color-border);
  }

  .empty-text {
    margin: 0;
    font-size: 13px;
    line-height: 1.5;
    color: var(--color-text-secondary);
  }

  .chat-msg {
    display: flex;
    flex-direction: column;
    gap: 4px;
    max-width: 92%;
  }

  .chat-msg.is-user {
    align-self: flex-end;
  }

  .chat-msg.is-assistant {
    align-self: flex-start;
  }

  .chat-bubble {
    padding: 9px 12px;
    border-radius: 12px;
    font-size: 13px;
    line-height: 1.45;
    white-space: pre-wrap;
    word-break: break-word;
    background: var(--color-bg-secondary);
    color: var(--color-text-primary);
  }

  .chat-msg.is-user .chat-bubble {
    background: var(--color-primary);
    color: var(--color-on-primary, #fff);
  }

  .chat-bubble.is-loading {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    color: var(--color-text-muted);
  }

  .chat-foot {
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .edits-pill {
    font-size: 11px;
    font-weight: 600;
    padding: 2px 7px;
    border-radius: 999px;
    background: color-mix(in srgb, var(--color-success) 15%, transparent);
    color: var(--color-success);
  }

  .confirm-card {
    padding: 10px 12px;
    border-radius: 12px;
    border: 1px solid var(--color-border);
    background: var(--color-bg-secondary);
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .confirm-title {
    margin: 0;
    font-size: 12px;
    font-weight: 600;
    color: var(--color-text-primary);
  }

  .confirm-list {
    margin: 0;
    padding-left: 16px;
    display: flex;
    flex-direction: column;
    gap: 4px;
    font-size: 11px;
    color: var(--color-text-secondary);
  }

  .confirm-actions {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .btn-confirm,
  .btn-cancel {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 6px 12px;
    border-radius: 8px;
    font-size: 12px;
    font-weight: 600;
    cursor: pointer;
  }

  .btn-confirm {
    border: none;
    background: var(--color-primary);
    color: var(--color-on-primary, #fff);
  }

  .btn-cancel {
    border: 1px solid var(--color-border);
    background: var(--color-bg-solid, #ffffff);
    color: var(--color-text-secondary);
  }

  .error-strip {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 8px 12px;
    border-top: 1px solid color-mix(in srgb, var(--color-error) 28%, transparent);
    background: color-mix(in srgb, var(--color-error) 10%, transparent);
    color: var(--color-error);
    font-size: 12px;
    flex-shrink: 0;
  }

  .drawer-composer {
    flex-shrink: 0;
    border-top: 1px solid var(--color-border);
    padding: 10px 12px 12px;
    display: flex;
    flex-direction: column;
    gap: 8px;
    background: var(--color-bg-solid, #ffffff);
  }

  .composer-input {
    width: 100%;
    min-height: 44px;
    max-height: 120px;
    resize: none;
    border: 1px solid var(--color-border-hover);
    border-radius: 12px;
    padding: 9px 11px;
    background: var(--color-bg-secondary);
    color: var(--color-text-primary);
    font-family: inherit;
    font-size: 13px;
    line-height: 1.45;
    outline: none;
    overflow-y: auto;
  }

  .composer-input:focus {
    border-color: var(--color-border-focus);
  }

  .composer-input::placeholder {
    color: var(--color-text-muted);
  }

  .composer-bar-footer {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  .model-chip,
  .model-chip-btn {
    max-width: 240px;
    padding: 5px 9px;
    border-radius: 999px;
    border: 1px solid var(--color-border);
    background: var(--color-bg-secondary);
    color: var(--color-text-primary);
    font-size: 12px;
    font-weight: 500;
    cursor: pointer;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .send-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 32px;
    height: 32px;
    border-radius: 10px;
    border: none;
    background: var(--color-primary);
    color: var(--color-on-primary, #fff);
    cursor: pointer;
    flex-shrink: 0;
  }

  .send-btn:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }

  :global(.ai-drawer .spin) {
    animation: lf-ai-spin 0.8s linear infinite;
  }

  @keyframes lf-ai-spin {
    to {
      transform: rotate(360deg);
    }
  }

  @media (max-width: 900px) {
    .ai-drawer-backdrop {
      display: block;
      position: fixed;
      inset: 0;
      z-index: 110;
      border: none;
      padding: 0;
      background: rgba(0, 0, 0, 0.35);
      cursor: pointer;
    }

    .ai-drawer {
      position: fixed;
      top: 0;
      right: 0;
      bottom: 0;
      width: min(380px, 100vw);
      z-index: 120;
      box-shadow: -12px 0 36px rgba(0, 0, 0, 0.2);
    }
  }
</style>
