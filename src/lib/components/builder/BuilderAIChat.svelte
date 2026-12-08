<!--
  LIGHTFRAME — Barre de chat IA ancrée au bas du constructeur de pages.
  Haute lisibilité clair/sombre, repliable en pastille, historique par page,
  changement de modèle à la volée (Haiku, Sonnet, Opus, Fable, GPT…),
  configuration rapide de la clé API et support d'une IA locale (Ollama / LM Studio).
-->
<script lang="ts">
  import { tick } from 'svelte';
  import {
    ArrowUp,
    ChevronDown,
    ExternalLink,
    History,
    KeyRound,
    Loader2,
    Sparkles,
    Trash2,
    Undo2,
    X
  } from '#lib/components/icons.js';
  import type { AiChatProvider, AiModelPreset } from '#lib/ai/models.js';
  import {
    DEFAULT_LOCAL_AI_CONFIG,
    loadLocalAiConfig,
    runLocalBuilderChat,
    type LocalAiConfig
  } from '#lib/ai/local-config.js';
  import AiConnectionPanel from '#lib/components/ai/AiConnectionPanel.svelte';
  import type { ExtensionId } from '#lib/extensions/index.js';
  import type { Block } from '#lib/types/widget.js';
  import { m } from '#lib/paraglide/messages.js';

  interface ChatMessage {
    id: string;
    role: 'user' | 'assistant';
    content: string;
    provider: string;
    model: string;
    inputTokens: number;
    outputTokens: number;
    editsCount: number;
    createdAt: string;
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

  interface ChatUsage {
    calls: number;
    inputTokens: number;
    outputTokens: number;
    estimatedCostUsd: number;
  }

  interface Props {
    siteId: string;
    pageId: string;
    pageTitle: string;
    pageSlug: string;
    blocks: Block[];
    extensions: readonly ExtensionId[];
    selectedBlockId: string | null;
    canUndo: boolean;
    onapplyBlocks: (blocks: Block[], touchedBlockId: string | null, editsCount: number) => void;
    onundo: () => void;
  }

  let {
    siteId,
    pageId,
    pageTitle,
    pageSlug,
    blocks,
    extensions,
    selectedBlockId,
    canUndo,
    onapplyBlocks,
    onundo
  }: Props = $props();

  let collapsed = $state(false);
  let expanded = $state(false);
  let settingsOpen = $state(false);
  let prompt = $state('');
  let isSending = $state(false);
  let isLoadingHistory = $state(false);
  let errorMessage = $state('');
  let messages = $state<ChatMessage[]>([]);
  let config = $state<ChatConfig>({
    configured: false,
    provider: 'workers-ai',
    model: '',
    modelLabel: '',
    usingSiteKey: false,
    presets: [],
    canConfigure: false
  });
  let usage = $state<ChatUsage>({ calls: 0, inputTokens: 0, outputTokens: 0, estimatedCostUsd: 0 });
  let selectedModel = $state('');
  let lastAppliedMessageId = $state<string | null>(null);
  let logEl = $state<HTMLDivElement | null>(null);

  // IA locale (oMLX / Ollama / LM Studio…) stockée dans le navigateur pour ce site.
  let localConfig = $state<LocalAiConfig>({ ...DEFAULT_LOCAL_AI_CONFIG });

  let connectHref = $derived(`/app/sites/${siteId}/connect#builder-ai`);
  let isLocalActive = $derived(localConfig.enabled && Boolean(localConfig.model));
  let isReady = $derived(isLocalActive || config.configured);

  let modelOptions = $derived.by(() => {
    const list = config.presets.map((preset) => ({ id: preset.id, label: preset.label }));
    if (config.model && !list.some((item) => item.id === config.model)) {
      list.unshift({ id: config.model, label: config.model });
    }
    return list;
  });

  async function scrollLogToBottom() {
    await tick();
    if (logEl) {
      logEl.scrollTop = logEl.scrollHeight;
    }
  }

  $effect(() => {
    const currentSiteId = siteId;
    if (!currentSiteId) return;
    localConfig = loadLocalAiConfig(currentSiteId);
  });

  // Recharge l'historique et la config active dès qu'on change de page.
  $effect(() => {
    const currentSiteId = siteId;
    const currentPageId = pageId;
    if (!currentSiteId || !currentPageId) return;

    const controller = new AbortController();
    isLoadingHistory = true;
    errorMessage = '';
    lastAppliedMessageId = null;

    fetch(`/api/sites/${encodeURIComponent(currentSiteId)}/pages/${encodeURIComponent(currentPageId)}/ai-chat`, {
      signal: controller.signal
    })
      .then(async (res) => {
        if (!res.ok) return;
        const payload = (await res.json()) as {
          messages: ChatMessage[];
          config: ChatConfig;
          usage: ChatUsage;
        };
        messages = payload.messages ?? [];
        config = payload.config ?? config;
        usage = payload.usage ?? usage;
        selectedModel = payload.config?.model ?? '';
      })
      .catch(() => {
        // Ignoré lors d'un changement de page rapide ou d'une annulation réseau.
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          isLoadingHistory = false;
        }
      });

    return () => controller.abort();
  });

  function openQuickSettings() {
    if (settingsOpen) {
      settingsOpen = false;
      return;
    }
    expanded = false;
    settingsOpen = true;
  }

  function handleInputInteract() {
    if (!isReady && !isLoadingHistory) {
      errorMessage = m.aichat_need_key();
    }
  }

  async function handleSend() {
    const trimmed = prompt.trim();
    if (!trimmed || isSending || !pageId) return;

    if (!isReady) {
      errorMessage = m.aichat_need_key();
      return;
    }

    errorMessage = '';
    settingsOpen = false;
    isSending = true;
    expanded = true;

    const activeProvider = isLocalActive ? 'local' : config.provider;
    const activeModel = isLocalActive ? localConfig.model : selectedModel || config.model;

    const optimisticUser: ChatMessage = {
      id: `pending-${Date.now()}`,
      role: 'user',
      content: trimmed,
      provider: activeProvider,
      model: activeModel,
      inputTokens: 0,
      outputTokens: 0,
      editsCount: 0,
      createdAt: new Date().toISOString()
    };
    messages = [...messages, optimisticUser];
    prompt = '';
    await scrollLogToBottom();

    try {
      let response: Response;

      if (isLocalActive) {
        let localOut;
        try {
          localOut = await runLocalBuilderChat({
            config: localConfig,
            message: trimmed,
            history: messages
              .filter((entry) => entry.id !== optimisticUser.id)
              .slice(-12)
              .map((entry) => ({ role: entry.role, content: entry.content })),
            blocks,
            selectedBlockId,
            pageTitle,
            pageSlug,
            extensions
          });
        } catch {
          throw new Error(m.aichat_local_detect_err());
        }

        response = await fetch(
          `/api/sites/${encodeURIComponent(siteId)}/pages/${encodeURIComponent(pageId)}/ai-chat`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              mode: 'local-apply',
              message: trimmed,
              blocks,
              pageTitle,
              pageSlug,
              reply: localOut.reply,
              edits: localOut.edits,
              model: localConfig.model,
              inputTokens: localOut.inputTokens,
              outputTokens: localOut.outputTokens
            })
          }
        );
      } else {
        response = await fetch(
          `/api/sites/${encodeURIComponent(siteId)}/pages/${encodeURIComponent(pageId)}/ai-chat`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              message: trimmed,
              blocks,
              selectedBlockId,
              pageTitle,
              pageSlug,
              modelOverride: selectedModel && selectedModel !== config.model ? selectedModel : undefined
            })
          }
        );
      }

      if (!response.ok) {
        const errBody = (await response.json().catch(() => null)) as { message?: string } | null;
        throw new Error(errBody?.message || m.aichat_err_failed());
      }

      const payload = (await response.json()) as {
        userMessage: ChatMessage;
        assistantMessage: ChatMessage;
        blocks: Block[];
        touchedBlockId: string | null;
        editsCount: number;
        usage: ChatUsage;
      };

      messages = [
        ...messages.filter((entry) => entry.id !== optimisticUser.id),
        payload.userMessage,
        payload.assistantMessage
      ];
      usage = payload.usage ?? usage;

      if (payload.editsCount > 0) {
        lastAppliedMessageId = payload.assistantMessage.id;
        onapplyBlocks(payload.blocks, payload.touchedBlockId, payload.editsCount);
      }
      await scrollLogToBottom();
    } catch (err) {
      messages = messages.filter((entry) => entry.id !== optimisticUser.id);
      prompt = trimmed;
      errorMessage = err instanceof Error ? err.message : m.common_invalid_request();
    } finally {
      isSending = false;
    }
  }

  async function handleClear() {
    if (isSending || messages.length === 0) return;
    errorMessage = '';
    try {
      const res = await fetch(
        `/api/sites/${encodeURIComponent(siteId)}/pages/${encodeURIComponent(pageId)}/ai-chat`,
        { method: 'DELETE' }
      );
      if (res.ok) {
        messages = [];
        lastAppliedMessageId = null;
      }
    } catch {
      errorMessage = m.common_invalid_request();
    }
  }

  function handleKeydown(event: KeyboardEvent) {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      handleSend();
    }
  }

  function handleUndoClick() {
    lastAppliedMessageId = null;
    onundo();
  }
</script>

{#if collapsed}
  <button
    type="button"
    class="ai-collapsed-pill"
    onclick={() => (collapsed = false)}
    aria-label={m.aichat_expand()}
    title={m.aichat_expand()}
  >
    <Sparkles size={16} weight="duotone" />
    <span>{m.aichat_title()}</span>
  </button>
{:else}
  <section class="builder-ai-dock" class:expanded aria-label={m.aichat_title()}>
    {#if settingsOpen}
      <div class="quick-panel" role="dialog" aria-label={m.aichat_set_title()}>
        <header class="drawer-header">
          <div class="drawer-title">
            <KeyRound size={15} weight="duotone" />
            <span>{m.aichat_set_title()}</span>
          </div>
          <div class="drawer-actions">
            <a href={connectHref} class="panel-link">
              <span>{m.aichat_open_full_settings()}</span>
              <ExternalLink size={12} />
            </a>
            <button
              type="button"
              class="icon-btn"
              onclick={() => (settingsOpen = false)}
              aria-label={m.common_close()}
              title={m.common_close()}
            >
              <X size={15} />
            </button>
          </div>
        </header>

        <div class="quick-body">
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
              localConfig = nextLocal;
              errorMessage = '';
            }}
          />
        </div>
      </div>
    {:else if expanded}
      <div class="chat-drawer">
        <header class="drawer-header">
          <div class="drawer-title">
            <Sparkles size={15} weight="duotone" />
            <span>{m.aichat_title()}</span>
            {#if isLocalActive}
              <span class="drawer-model-pill">{localConfig.model}</span>
            {:else if config.configured && (selectedModel || config.modelLabel)}
              <span class="drawer-model-pill">{selectedModel || config.modelLabel}</span>
            {/if}
          </div>
          <div class="drawer-actions">
            {#if usage.calls > 0}
              <span class="drawer-usage">
                {(usage.inputTokens + usage.outputTokens).toLocaleString()} tok{#if usage.estimatedCostUsd > 0} · ~${usage.estimatedCostUsd.toFixed(3)}{/if}
              </span>
            {/if}
            {#if messages.length > 0}
              <button
                type="button"
                class="icon-btn"
                onclick={handleClear}
                disabled={isSending}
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
              aria-label={m.common_close()}
              title={m.common_close()}
            >
              <ChevronDown size={15} />
            </button>
          </div>
        </header>

        <div class="drawer-log" bind:this={logEl} role="log" aria-live="polite">
          {#if isLoadingHistory && messages.length === 0}
            <p class="drawer-empty">…</p>
          {:else if messages.length === 0}
            <p class="drawer-empty">{m.aichat_empty()}</p>
          {:else}
            {#each messages as entry (entry.id)}
              <div class="msg" class:msg-user={entry.role === 'user'} class:msg-assistant={entry.role === 'assistant'}>
                <p class="msg-text">{entry.content}</p>
                {#if entry.role === 'assistant' && (entry.editsCount > 0 || entry.inputTokens + entry.outputTokens > 0)}
                  <div class="msg-meta">
                    {#if entry.editsCount > 0}
                      <span class="msg-edits">{m.aichat_edits_applied({ count: entry.editsCount })}</span>
                    {/if}
                    {#if entry.inputTokens + entry.outputTokens > 0}
                      <span class="msg-tokens">{(entry.inputTokens + entry.outputTokens).toLocaleString()} tok</span>
                    {/if}
                    {#if entry.id === lastAppliedMessageId && canUndo}
                      <button type="button" class="msg-undo" onclick={handleUndoClick}>
                        <Undo2 size={12} />
                        <span>{m.aichat_undo()}</span>
                      </button>
                    {/if}
                  </div>
                {/if}
              </div>
            {/each}
          {/if}

          {#if isSending}
            <div class="msg msg-assistant msg-thinking">
              <Loader2 size={14} class="spin" />
              <span>…</span>
            </div>
          {/if}
        </div>
      </div>
    {/if}

    {#if errorMessage}
      <div class="bar-error" role="alert">
        <span>{errorMessage}</span>
        <button type="button" class="error-action" onclick={openQuickSettings}>
          <KeyRound size={12} />
          <span>{m.aichat_configure()}</span>
        </button>
      </div>
    {/if}

    <div class="chat-bar" class:needs-setup={!isReady && !isLoadingHistory}>
      <button
        type="button"
        class="bar-history-btn"
        class:active={expanded}
        onclick={() => {
          settingsOpen = false;
          expanded = !expanded;
          if (expanded) scrollLogToBottom();
        }}
        aria-expanded={expanded}
        aria-label={m.aichat_history_aria()}
        title={m.aichat_history_aria()}
      >
        <History size={15} />
        {#if messages.length > 0}
          <span class="history-count">{messages.length}</span>
        {/if}
      </button>

      <input
        type="text"
        class="bar-input"
        placeholder={m.aichat_bar_placeholder()}
        bind:value={prompt}
        onfocus={handleInputInteract}
        onkeydown={handleKeydown}
        disabled={isSending}
        aria-label={m.aichat_bar_placeholder()}
      />

      {#if isLocalActive}
        <button
          type="button"
          class="bar-model-btn"
          onclick={openQuickSettings}
          title={m.aichat_model_aria()}
        >
          {localConfig.model}
        </button>
      {:else if modelOptions.length > 1}
        <select
          class="bar-model-select"
          bind:value={selectedModel}
          disabled={isSending}
          aria-label={m.aichat_model_aria()}
          title={m.aichat_model_aria()}
        >
          {#each modelOptions as option (option.id)}
            <option value={option.id}>{option.label}</option>
          {/each}
        </select>
      {:else}
        <button
          type="button"
          class="bar-model-btn"
          onclick={openQuickSettings}
          title={m.aichat_model_aria()}
        >
          {config.configured ? (config.modelLabel || m.aichat_set_provider_workers()) : m.aichat_configure()}
        </button>
      {/if}

      <button
        type="button"
        class="bar-config-btn"
        class:active={settingsOpen}
        class:highlight={!isReady && !isLoadingHistory}
        onclick={openQuickSettings}
        title={m.aichat_configure()}
        aria-label={m.aichat_configure()}
        aria-expanded={settingsOpen}
      >
        <KeyRound size={15} />
      </button>

      <button
        type="button"
        class="bar-send-btn"
        onclick={handleSend}
        disabled={isSending || !prompt.trim()}
        aria-label={m.aichat_send()}
        title={m.aichat_send()}
      >
        {#if isSending}
          <Loader2 size={15} class="spin" />
        {:else}
          <ArrowUp size={15} />
        {/if}
      </button>

      <button
        type="button"
        class="bar-collapse-btn"
        onclick={() => {
          expanded = false;
          settingsOpen = false;
          collapsed = true;
        }}
        title={m.aichat_collapse()}
        aria-label={m.aichat_collapse()}
      >
        <ChevronDown size={15} />
      </button>
    </div>
  </section>
{/if}

<style>
  .ai-collapsed-pill {
    position: absolute;
    right: 20px;
    bottom: 24px;
    z-index: 60;
    display: inline-flex;
    align-items: center;
    gap: 8px;
    height: 40px;
    padding: 0 14px;
    border-radius: 999px;
    border: 1px solid var(--color-border-strong, var(--panel-border));
    background: var(--color-bg-elevated, var(--color-bg-primary));
    color: var(--color-text-primary);
    font-size: 13px;
    font-weight: 600;
    cursor: pointer;
    box-shadow: 0 10px 28px rgba(0, 0, 0, 0.22);
  }

  .ai-collapsed-pill:hover {
    background: var(--color-bg-secondary);
  }

  .builder-ai-dock {
    position: absolute;
    left: 50%;
    bottom: 28px;
    transform: translateX(-50%);
    z-index: 60;
    width: min(720px, calc(100% - 32px));
    display: flex;
    flex-direction: column;
    gap: 8px;
    pointer-events: none;
  }

  .chat-drawer,
  .quick-panel,
  .chat-bar,
  .bar-error {
    pointer-events: auto;
    border: 1px solid var(--color-border-strong, var(--panel-border));
    background: var(--color-bg-elevated, var(--color-bg-primary));
    box-shadow: 0 14px 40px rgba(0, 0, 0, 0.28);
  }

  .chat-drawer,
  .quick-panel {
    display: flex;
    flex-direction: column;
    border-radius: 16px;
    overflow: hidden;
  }

  .chat-drawer {
    max-height: min(46vh, 380px);
  }

  .drawer-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 10px 12px;
    border-bottom: 1px solid var(--color-border);
    font-size: 12.5px;
    color: var(--color-text-primary);
  }

  .drawer-title {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-weight: 600;
    min-width: 0;
  }

  .drawer-model-pill {
    padding: 2px 7px;
    border-radius: 999px;
    background: var(--color-bg-secondary);
    border: 1px solid var(--color-border);
    color: var(--color-text-secondary);
    font-size: 11px;
    font-weight: 500;
    max-width: 190px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .drawer-actions {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    flex-shrink: 0;
  }

  .panel-link {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    font-size: 11.5px;
    font-weight: 600;
    color: var(--color-primary);
    text-decoration: none;
    margin-right: 4px;
  }

  .panel-link:hover {
    text-decoration: underline;
  }

  .drawer-usage {
    font-size: 11px;
    color: var(--color-text-muted);
    margin-right: 4px;
  }

  .icon-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 26px;
    height: 26px;
    border: none;
    border-radius: 8px;
    background: transparent;
    color: var(--color-text-secondary);
    cursor: pointer;
  }

  .icon-btn:hover:not(:disabled) {
    background: var(--color-bg-secondary);
    color: var(--color-text-primary);
  }

  .quick-body {
    padding: 14px;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .drawer-log {
    flex: 1;
    overflow-y: auto;
    padding: 12px;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .drawer-empty {
    margin: 6px 0;
    font-size: 13px;
    line-height: 1.5;
    color: var(--color-text-secondary);
    text-align: center;
  }

  .msg {
    max-width: 88%;
    padding: 9px 12px;
    border-radius: 12px;
    font-size: 13px;
    line-height: 1.45;
    word-break: break-word;
  }

  .msg-user {
    align-self: flex-end;
    background: var(--color-primary);
    color: var(--color-on-primary);
    border-bottom-right-radius: 4px;
  }

  .msg-assistant {
    align-self: flex-start;
    background: var(--color-bg-secondary);
    color: var(--color-text-primary);
    border: 1px solid var(--color-border);
    border-bottom-left-radius: 4px;
  }

  .msg-thinking {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    color: var(--color-text-secondary);
  }

  .msg-text {
    margin: 0;
    white-space: pre-wrap;
  }

  .msg-meta {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    margin-top: 6px;
    font-size: 11px;
    color: var(--color-text-muted);
  }

  .msg-edits {
    padding: 1px 7px;
    border-radius: 999px;
    background: color-mix(in srgb, #15803d 18%, transparent);
    color: #16a34a;
    font-weight: 600;
  }

  .msg-tokens {
    font-variant-numeric: tabular-nums;
  }

  .msg-undo {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 2px 8px;
    border-radius: 999px;
    border: 1px solid var(--color-border);
    background: var(--color-bg-primary);
    color: var(--color-text-primary);
    font-size: 11px;
    font-weight: 600;
    cursor: pointer;
  }

  .msg-undo:hover {
    background: var(--color-bg-tertiary);
  }

  .bar-error {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 9px 12px;
    border-radius: 12px;
    background: var(--color-error-bg, #3b1316);
    color: var(--color-error, #fca5a5);
    font-size: 12.5px;
    line-height: 1.4;
  }

  .error-action {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 4px 10px;
    border-radius: 8px;
    border: 1px solid currentColor;
    background: transparent;
    color: inherit;
    font-size: 12px;
    font-weight: 600;
    cursor: pointer;
    flex-shrink: 0;
  }

  .chat-bar {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 7px 9px;
    border-radius: 14px;
  }

  .chat-bar.needs-setup {
    border-color: var(--color-warning, #d97706);
  }

  .bar-history-btn,
  .bar-config-btn,
  .bar-collapse-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 4px;
    height: 34px;
    min-width: 34px;
    padding: 0 8px;
    border: 1px solid transparent;
    border-radius: 9px;
    background: transparent;
    color: var(--color-text-primary);
    font-size: 12px;
    font-weight: 600;
    cursor: pointer;
    flex-shrink: 0;
  }

  .bar-history-btn:hover,
  .bar-history-btn.active,
  .bar-config-btn:hover,
  .bar-config-btn.active,
  .bar-collapse-btn:hover {
    background: var(--color-bg-secondary);
    border-color: var(--color-border);
  }

  .bar-config-btn.highlight {
    background: color-mix(in srgb, var(--color-primary) 16%, transparent);
    color: var(--color-primary);
    border-color: var(--color-primary);
  }

  .history-count {
    font-variant-numeric: tabular-nums;
  }

  .bar-input {
    flex: 1;
    min-width: 0;
    height: 34px;
    border: none;
    background: transparent;
    color: var(--color-text-primary);
    font-size: 13.5px;
    font-family: inherit;
    padding: 0 6px;
  }

  .bar-input:focus {
    outline: none;
  }

  .bar-input::placeholder {
    color: var(--color-text-secondary);
    opacity: 0.85;
  }

  .bar-model-select,
  .bar-model-btn {
    max-width: 158px;
    height: 32px;
    padding: 0 9px;
    border-radius: 8px;
    border: 1px solid var(--color-border);
    background: var(--color-bg-secondary);
    color: var(--color-text-primary);
    font-size: 11.5px;
    font-weight: 600;
    cursor: pointer;
    flex-shrink: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .bar-model-btn:hover {
    background: var(--color-bg-tertiary);
  }

  .bar-send-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 34px;
    height: 34px;
    border: none;
    border-radius: 9px;
    background: var(--color-primary);
    color: var(--color-on-primary);
    cursor: pointer;
    flex-shrink: 0;
  }

  .bar-send-btn:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }

  .bar-send-btn:hover:not(:disabled) {
    background: var(--color-primary-dark);
  }

  @media (max-width: 767px) {
    .builder-ai-dock {
      width: calc(100% - 16px);
      bottom: 14px;
    }

    .ai-collapsed-pill {
      right: 12px;
      bottom: 14px;
    }

    .bar-model-select,
    .bar-model-btn {
      max-width: 110px;
    }
  }
</style>
