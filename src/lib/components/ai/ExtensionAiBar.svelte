<!--
  LIGHTFRAME — Barre IA flottante universelle pour les extensions (intégrées et satellites).
  Même interface et même connexion IA (AiConnectionPanel) que la barre du constructeur de pages,
  sans coupler les moteurs : chaque extension apporte ses propres outils métier via `aiTools`.
-->
<script lang="ts">
  import { tick } from 'svelte';
  import { invalidateAll } from '$app/navigation';
  import {
    ArrowUp,
    Check,
    ChevronDown,
    ExternalLink,
    History,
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
  }

  let { siteId, kind, extensionId, screenPath, label }: Props = $props();

  let collapsed = $state(false);
  let expanded = $state(false);
  let settingsOpen = $state(false);
  let prompt = $state('');
  let isSending = $state(false);
  let isConfirming = $state(false);
  let errorMessage = $state('');
  let messages = $state<ChatEntry[]>([]);
  let tools = $state<ExtensionAiToolDefinition[]>([]);
  let hasAiToolsEndpoint = $state(true);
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
              hasAiToolsEndpoint?: boolean;
              config?: ChatConfig;
            }>)
          : null
      )
      .then((data) => {
        if (cancelled || !data) return;
        tools = Array.isArray(data.tools) ? data.tools : [];
        hasAiToolsEndpoint = data.hasAiToolsEndpoint ?? tools.length > 0;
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
    expanded = true;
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
</script>

<div class="ext-ai-dock" class:is-collapsed={collapsed} role="region" aria-label={m.extai_region_label({ name: label })}>
  {#if collapsed}
    <button
      type="button"
      class="ai-pill"
      onclick={() => (collapsed = false)}
      aria-label={m.aichat_expand()}
    >
      <Sparkles size={15} />
      <span>{m.extai_pill_label({ name: label })}</span>
      {#if tools.length > 0}
        <span class="pill-count">{tools.length}</span>
      {/if}
    </button>
  {:else}
    {#if settingsOpen}
      <div class="settings-popover" role="dialog" aria-label={m.aichat_set_title()}>
        <div class="popover-head">
          <div class="popover-title">
            <KeyRound size={14} />
            <span>{m.aichat_set_title()}</span>
          </div>
          <div class="popover-head-actions">
            <a href="/app/sites/{siteId}/connect" class="connect-link" title={m.aichat_open_full_settings()}>
              <span>{m.aichat_open_full_settings()}</span>
              <ExternalLink size={12} />
            </a>
            <button
              type="button"
              class="icon-btn"
              onclick={() => (settingsOpen = false)}
              aria-label={m.common_close()}
            >
              <X size={15} />
            </button>
          </div>
        </div>
        <div class="popover-body">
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
      </div>
    {/if}

    {#if expanded && (messages.length > 0 || errorMessage || pendingActions.length > 0)}
      <div class="history-panel">
        <div class="history-head">
          <div class="history-meta">
            <Sparkles size={14} />
            <span>{label}</span>
            {#if tools.length > 0}
              <span class="tools-pill">{m.extai_tools_count({ count: String(tools.length) })}</span>
            {:else if !hasAiToolsEndpoint}
              <span class="tools-pill is-muted">{m.extai_no_tools_yet()}</span>
            {/if}
          </div>
          <div class="history-actions">
            {#if messages.length > 0}
              <button
                type="button"
                class="icon-btn"
                onclick={() => {
                  messages = [];
                  pendingActions = [];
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
              onclick={() => (expanded = false)}
              title={m.aichat_collapse()}
              aria-label={m.aichat_collapse()}
            >
              <ChevronDown size={15} />
            </button>
          </div>
        </div>

        <div class="history-messages" bind:this={messagesViewport}>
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
      </div>
    {/if}

    <div class="composer-bar">
      <button
        type="button"
        class="icon-btn"
        class:is-active={expanded}
        onclick={() => (expanded = !expanded)}
        title={m.aichat_history_aria()}
        aria-label={m.aichat_history_aria()}
      >
        <History size={16} />
      </button>

      <span class="context-tag" title={label}>{label}</span>

      <textarea
        class="composer-input"
        rows={1}
        bind:value={prompt}
        onkeydown={handleKeydown}
        placeholder={usingLocal || config.configured
          ? m.extai_placeholder({ name: label })
          : m.aichat_need_key()}
        disabled={isSending || isConfirming}
        aria-label={usingLocal || config.configured
          ? m.extai_placeholder({ name: label })
          : m.aichat_need_key()}
      ></textarea>

      <div class="composer-controls">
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
            onclick={() => (settingsOpen = !settingsOpen)}
            title={m.aichat_set_title()}
          >
            <span>{activeModelChip}</span>
          </button>
        {/if}

        <button
          type="button"
          class="icon-btn"
          class:is-active={settingsOpen}
          onclick={() => (settingsOpen = !settingsOpen)}
          title={m.aichat_set_title()}
          aria-label={m.aichat_set_title()}
        >
          <KeyRound size={15} />
        </button>

        <button
          type="button"
          class="send-btn"
          onclick={() => void send()}
          disabled={!canSend}
          title={m.aichat_send()}
          aria-label={m.aichat_send()}
        >
          {#if isSending}
            <Loader2 size={16} class="spin" />
          {:else}
            <ArrowUp size={16} />
          {/if}
        </button>

        <button
          type="button"
          class="icon-btn"
          onclick={() => {
            collapsed = true;
            settingsOpen = false;
            expanded = false;
          }}
          title={m.aichat_collapse()}
          aria-label={m.aichat_collapse()}
        >
          <ChevronDown size={15} />
        </button>
      </div>
    </div>
  {/if}
</div>

<style>
  .ext-ai-dock {
    position: fixed;
    left: 50%;
    bottom: 16px;
    transform: translateX(-50%);
    width: min(760px, calc(100% - 32px));
    z-index: 45;
    display: flex;
    flex-direction: column;
    gap: 8px;
    pointer-events: none;
  }

  .ext-ai-dock.is-collapsed {
    width: auto;
  }

  .ext-ai-dock > * {
    pointer-events: auto;
  }

  .ai-pill {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    padding: 9px 16px;
    border-radius: 999px;
    border: 1px solid var(--color-border);
    background: var(--color-bg-primary);
    color: var(--color-text-primary);
    font-size: 13px;
    font-weight: 600;
    cursor: pointer;
    box-shadow: 0 8px 24px rgba(15, 23, 42, 0.14);
  }

  .pill-count {
    font-size: 11px;
    padding: 1px 6px;
    border-radius: 999px;
    background: var(--color-bg-secondary);
    color: var(--color-text-muted);
  }

  .composer-bar {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 8px 10px;
    border-radius: 16px;
    border: 1px solid var(--color-border);
    background: color-mix(in srgb, var(--color-bg-primary) 94%, transparent);
    backdrop-filter: blur(12px);
    box-shadow: 0 12px 32px rgba(15, 23, 42, 0.16);
  }

  .context-tag {
    font-size: 11px;
    font-weight: 700;
    padding: 3px 8px;
    border-radius: 999px;
    background: var(--color-bg-secondary);
    color: var(--color-text-secondary);
    white-space: nowrap;
    max-width: 110px;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .composer-input {
    flex: 1;
    min-width: 0;
    resize: none;
    border: none;
    background: transparent;
    color: var(--color-text-primary);
    font: inherit;
    font-size: 13.5px;
    line-height: 1.4;
    padding: 4px 2px;
    outline: none;
  }

  .composer-controls {
    display: flex;
    align-items: center;
    gap: 5px;
    flex-shrink: 0;
  }

  .model-chip,
  .model-chip-btn {
    max-width: 175px;
    padding: 5px 9px;
    border-radius: 10px;
    border: 1px solid var(--color-border);
    background: var(--color-bg-secondary);
    color: var(--color-text-primary);
    font-size: 12px;
    font-weight: 600;
    cursor: pointer;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .icon-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 30px;
    height: 30px;
    border-radius: 9px;
    border: 1px solid transparent;
    background: transparent;
    color: var(--color-text-secondary);
    cursor: pointer;
  }

  .icon-btn:hover,
  .icon-btn.is-active {
    background: var(--color-bg-secondary);
    color: var(--color-text-primary);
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
    color: #fff;
    cursor: pointer;
  }

  .send-btn:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }

  .settings-popover,
  .history-panel {
    border-radius: 16px;
    border: 1px solid var(--color-border);
    background: var(--color-bg-primary);
    box-shadow: 0 16px 40px rgba(15, 23, 42, 0.2);
    overflow: hidden;
  }

  .popover-head,
  .history-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 10px 12px;
    border-bottom: 1px solid var(--color-border);
  }

  .popover-title,
  .history-meta {
    display: flex;
    align-items: center;
    gap: 7px;
    font-size: 13px;
    font-weight: 600;
    color: var(--color-text-primary);
  }

  .popover-head-actions,
  .history-actions {
    display: flex;
    align-items: center;
    gap: 6px;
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

  .popover-body {
    max-height: 62vh;
    overflow-y: auto;
    padding: 12px;
  }

  .tools-pill {
    font-size: 11px;
    font-weight: 600;
    padding: 2px 7px;
    border-radius: 999px;
    background: var(--color-bg-secondary);
    color: var(--color-text-secondary);
  }

  .tools-pill.is-muted {
    color: var(--color-text-muted);
  }

  .history-messages {
    max-height: 280px;
    overflow-y: auto;
    padding: 12px;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .chat-msg {
    display: flex;
    flex-direction: column;
    gap: 4px;
    max-width: 88%;
  }

  .chat-msg.is-user {
    align-self: flex-end;
  }

  .chat-msg.is-assistant {
    align-self: flex-start;
  }

  .chat-bubble {
    padding: 8px 12px;
    border-radius: 12px;
    font-size: 13px;
    line-height: 1.45;
    white-space: pre-wrap;
    background: var(--color-bg-secondary);
    color: var(--color-text-primary);
  }

  .chat-msg.is-user .chat-bubble {
    background: var(--color-primary);
    color: #fff;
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
    font-size: 12.5px;
    font-weight: 600;
    color: var(--color-text-primary);
  }

  .confirm-list {
    margin: 0;
    padding-left: 16px;
    font-size: 11.5px;
    color: var(--color-text-secondary);
    display: flex;
    flex-direction: column;
    gap: 3px;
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
    padding: 5px 11px;
    border-radius: 8px;
    font-size: 12px;
    font-weight: 600;
    cursor: pointer;
  }

  .btn-confirm {
    border: none;
    background: var(--color-primary);
    color: #fff;
  }

  .btn-cancel {
    border: 1px solid var(--color-border);
    background: var(--color-bg-primary);
    color: var(--color-text-secondary);
  }

  .error-strip {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 8px 12px;
    background: var(--color-error-bg);
    color: var(--color-error);
    font-size: 12.5px;
  }

  :global(.ext-ai-dock .spin) {
    animation: lf-spin 0.8s linear infinite;
  }

  @keyframes lf-spin {
    to {
      transform: rotate(360deg);
    }
  }
</style>
