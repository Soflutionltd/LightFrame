<!--
  LIGHTFRAME — Panneau latéral de chat IA intégré dans la colonne gauche du constructeur.
  Pleine hauteur sans jamais masquer l'aperçu du site, historique multi-conversations par page
  (nouveau fil, reprise d'anciens fils, suppression par fil), changement de modèle à la volée,
  configuration rapide de la clé API et support d'une IA locale (Ollama / LM Studio / oMLX).
-->
<script lang="ts">
  import { tick } from 'svelte';
  import {
    ArrowUp,
    ExternalLink,
    History,
    KeyRound,
    Loader2,
    MessageSquare,
    Plus,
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
    threadId?: string | null;
    role: 'user' | 'assistant';
    content: string;
    provider: string;
    model: string;
    inputTokens: number;
    outputTokens: number;
    cacheReadTokens?: number;
    cacheWriteTokens?: number;
    editsCount: number;
    createdAt: string;
  }

  interface ChatThread {
    id: string;
    title: string;
    messageCount: number;
    createdAt: string;
    updatedAt: string;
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
    cacheReadTokens?: number;
    cacheWriteTokens?: number;
    estimatedCostUsd: number;
  }

  function sumTokens(entry: {
    inputTokens: number;
    outputTokens: number;
    cacheReadTokens?: number;
    cacheWriteTokens?: number;
  }): number {
    return entry.inputTokens + entry.outputTokens + (entry.cacheReadTokens ?? 0) + (entry.cacheWriteTokens ?? 0);
  }

  function formatEstimatedUsd(cost: number): string {
    if (cost <= 0) return '$0.000';
    return cost < 0.01 ? `$${cost.toFixed(4)}` : `$${cost.toFixed(3)}`;
  }

  function formatThreadDate(iso: string): string {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return '';
    return date.toLocaleString(undefined, {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit'
    });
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

  let settingsOpen = $state(false);
  let historyOpen = $state(false);
  let prompt = $state('');
  let isSending = $state(false);
  let isLoadingHistory = $state(false);
  let errorMessage = $state('');
  let messages = $state<ChatMessage[]>([]);
  let threads = $state<ChatThread[]>([]);
  let activeThreadId = $state<string | null>(null);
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

  async function fetchThreadState(currentSiteId: string, currentPageId: string, threadId?: string | null, signal?: AbortSignal) {
    isLoadingHistory = true;
    errorMessage = '';
    try {
      const qs = threadId ? `?threadId=${encodeURIComponent(threadId)}` : '';
      const res = await fetch(
        `/api/sites/${encodeURIComponent(currentSiteId)}/pages/${encodeURIComponent(currentPageId)}/ai-chat${qs}`,
        { signal }
      );
      if (!res.ok) return;
      const payload = (await res.json()) as {
        messages: ChatMessage[];
        threads?: ChatThread[];
        activeThreadId?: string | null;
        config: ChatConfig;
        usage: ChatUsage;
      };
      messages = payload.messages ?? [];
      threads = payload.threads ?? [];
      activeThreadId = payload.activeThreadId ?? null;
      config = payload.config ?? config;
      usage = payload.usage ?? usage;
      selectedModel = payload.config?.model ?? selectedModel;
      await scrollLogToBottom();
    } catch {
      // Ignoré lors d'un changement de page rapide ou d'une annulation réseau.
    } finally {
      if (!signal?.aborted) {
        isLoadingHistory = false;
      }
    }
  }

  // Recharge les fils, l'historique actif et la config dès qu'on change de page.
  $effect(() => {
    const currentSiteId = siteId;
    const currentPageId = pageId;
    if (!currentSiteId || !currentPageId) return;

    const controller = new AbortController();
    lastAppliedMessageId = null;
    historyOpen = false;
    void fetchThreadState(currentSiteId, currentPageId, null, controller.signal);

    return () => controller.abort();
  });

  function toggleSettings() {
    settingsOpen = !settingsOpen;
    if (settingsOpen) historyOpen = false;
  }

  function toggleHistory() {
    historyOpen = !historyOpen;
    if (historyOpen) settingsOpen = false;
  }

  function startNewConversation() {
    if (isSending) return;
    activeThreadId = null;
    messages = [];
    lastAppliedMessageId = null;
    errorMessage = '';
    historyOpen = false;
    settingsOpen = false;
  }

  async function selectThread(threadId: string) {
    if (isSending) return;
    historyOpen = false;
    settingsOpen = false;
    lastAppliedMessageId = null;
    await fetchThreadState(siteId, pageId, threadId);
  }

  async function deleteThread(event: MouseEvent, threadId: string) {
    event.stopPropagation();
    if (isSending) return;
    errorMessage = '';
    try {
      const res = await fetch(
        `/api/sites/${encodeURIComponent(siteId)}/pages/${encodeURIComponent(pageId)}/ai-chat?threadId=${encodeURIComponent(threadId)}`,
        { method: 'DELETE' }
      );
      if (!res.ok) return;
      const payload = (await res.json()) as { threads?: ChatThread[] };
      threads = payload.threads ?? threads.filter((t) => t.id !== threadId);
      if (activeThreadId === threadId) {
        const nextThread = threads[0] ?? null;
        if (nextThread) {
          await fetchThreadState(siteId, pageId, nextThread.id);
        } else {
          activeThreadId = null;
          messages = [];
          lastAppliedMessageId = null;
        }
      }
    } catch {
      errorMessage = m.common_invalid_request();
    }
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
    historyOpen = false;
    isSending = true;

    const activeProvider = isLocalActive ? 'local' : config.provider;
    const activeModel = isLocalActive ? localConfig.model : selectedModel || config.model;

    const optimisticUser: ChatMessage = {
      id: `pending-${Date.now()}`,
      threadId: activeThreadId,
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
              threadId: activeThreadId,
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
              threadId: activeThreadId,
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
        threadId?: string | null;
        threads?: ChatThread[];
        userMessage: ChatMessage;
        assistantMessage: ChatMessage;
        blocks: Block[];
        touchedBlockId: string | null;
        editsCount: number;
        usage: ChatUsage;
      };

      if (payload.threadId) {
        activeThreadId = payload.threadId;
      }
      if (payload.threads) {
        threads = payload.threads;
      }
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

<section class="sidebar-ai" aria-label={m.aichat_title()}>
  <!-- Compact sidebar top controls: New chat + History + Settings -->
  <header class="ai-toolbar">
    <div class="ai-toolbar-left">
      <button
        type="button"
        class="ai-tool-btn primary"
        onclick={startNewConversation}
        disabled={isSending}
        title={m.aichat_clear()}
      >
        <Plus size={13} />
        <span>{m.aichat_thread_new()}</span>
      </button>

      <button
        type="button"
        class="ai-tool-btn"
        class:active={historyOpen}
        onclick={toggleHistory}
        aria-label={m.aichat_history_aria()}
        title={m.aichat_threads_title()}
      >
        <History size={13} />
        <span>{m.aichat_threads_title()}</span>
        {#if threads.length > 0}
          <span class="ai-count-badge">{threads.length}</span>
        {/if}
      </button>
    </div>

    <div class="ai-toolbar-right">
      <button
        type="button"
        class="ai-icon-btn"
        class:active={settingsOpen}
        class:needs-key={!isReady}
        onclick={toggleSettings}
        aria-label={m.aichat_configure()}
        title={m.aichat_configure()}
      >
        <KeyRound size={14} />
      </button>
    </div>
  </header>

  {#if settingsOpen}
    <!-- Inline API / Local AI connection panel -->
    <div class="ai-subpanel" role="dialog" aria-label={m.aichat_set_title()}>
      <div class="ai-subpanel-header">
        <span class="ai-subpanel-title">
          <KeyRound size={14} weight="duotone" />
          {m.aichat_set_title()}
        </span>
        <div class="ai-subpanel-actions">
          <a href={connectHref} class="ai-ext-link" title={m.aichat_open_full_settings()}>
            <ExternalLink size={13} />
          </a>
          <button
            type="button"
            class="ai-icon-btn"
            onclick={() => (settingsOpen = false)}
            aria-label={m.common_close()}
          >
            <X size={14} />
          </button>
        </div>
      </div>

      <div class="ai-subpanel-body">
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
  {:else if historyOpen}
    <!-- Multi-conversation history list -->
    <div class="ai-subpanel">
      <div class="ai-subpanel-header">
        <span class="ai-subpanel-title">
          <History size={14} />
          {m.aichat_threads_title()}
        </span>
        <button
          type="button"
          class="ai-icon-btn"
          onclick={() => (historyOpen = false)}
          aria-label={m.common_close()}
        >
          <X size={14} />
        </button>
      </div>

      <div class="ai-thread-list">
        {#if threads.length === 0}
          <p class="ai-empty-hint">{m.aichat_threads_empty()}</p>
        {:else}
          {#each threads as thread (thread.id)}
            <div class="ai-thread-row" class:active={thread.id === activeThreadId}>
              <button
                type="button"
                class="ai-thread-select"
                onclick={() => selectThread(thread.id)}
              >
                <div class="ai-thread-title-line">
                  <MessageSquare size={13} />
                  <span class="ai-thread-title">{thread.title || m.aichat_thread_legacy()}</span>
                </div>
                <div class="ai-thread-meta">
                  <span>{formatThreadDate(thread.updatedAt)}</span>
                  <span>·</span>
                  <span>{m.aichat_thread_messages({ count: thread.messageCount })}</span>
                </div>
              </button>
              <button
                type="button"
                class="ai-thread-delete"
                onclick={(event) => deleteThread(event, thread.id)}
                aria-label={m.aichat_thread_delete()}
                title={m.aichat_thread_delete()}
              >
                <Trash2 size={13} />
              </button>
            </div>
          {/each}
        {/if}
      </div>
    </div>
  {:else}
    <!-- Full-height scrollable conversation stream -->
    <div class="ai-log" bind:this={logEl} role="log" aria-live="polite">
      {#if isLoadingHistory && messages.length === 0}
        <div class="ai-empty-state">
          <Loader2 size={18} class="spin" />
        </div>
      {:else if messages.length === 0}
        <div class="ai-empty-state">
          <div class="ai-empty-icon">
            <Sparkles size={20} weight="duotone" />
          </div>
          <p class="ai-empty-title">{m.aichat_title()}</p>
          <p class="ai-empty-hint">{m.aichat_empty()}</p>
          {#if !isReady}
            <button type="button" class="ai-connect-cta" onclick={toggleSettings}>
              <KeyRound size={13} />
              <span>{m.aichat_configure()}</span>
            </button>
          {/if}
        </div>
      {:else}
        {#each messages as entry (entry.id)}
          {@const entryTokens = sumTokens(entry)}
          <div
            class="ai-msg"
            class:ai-msg-user={entry.role === 'user'}
            class:ai-msg-assistant={entry.role === 'assistant'}
          >
            <p class="ai-msg-text">{entry.content}</p>
            {#if entry.role === 'assistant' && (entry.editsCount > 0 || entryTokens > 0)}
              <div class="ai-msg-meta">
                {#if entry.editsCount > 0}
                  <span class="ai-msg-edits">{m.aichat_edits_applied({ count: entry.editsCount })}</span>
                {/if}
                {#if entryTokens > 0}
                  <span class="ai-msg-tokens">{m.aichat_tokens_short({ count: entryTokens.toLocaleString() })}</span>
                {/if}
                {#if entry.id === lastAppliedMessageId && canUndo}
                  <button type="button" class="ai-msg-undo" onclick={handleUndoClick}>
                    <Undo2 size={11} />
                    <span>{m.aichat_undo()}</span>
                  </button>
                {/if}
              </div>
            {/if}
          </div>
        {/each}
      {/if}

      {#if isSending}
        <div class="ai-msg ai-msg-assistant ai-msg-thinking">
          <Loader2 size={14} class="spin" />
          <span>…</span>
        </div>
      {/if}
    </div>
  {/if}

  {#if errorMessage}
    <div class="ai-error" role="alert">
      <span>{errorMessage}</span>
      <button type="button" class="ai-icon-btn" onclick={() => (errorMessage = '')} aria-label={m.common_close()}>
        <X size={13} />
      </button>
    </div>
  {/if}

  <!-- Anchored composer at bottom of left sidebar -->
  <div class="ai-composer">
    <div class="ai-composer-box">
      <textarea
        bind:value={prompt}
        rows={2}
        placeholder={m.aichat_bar_placeholder()}
        disabled={isSending}
        onfocus={handleInputInteract}
        onkeydown={handleKeydown}
        class="ai-textarea"
      ></textarea>

      <div class="ai-composer-footer">
        <div class="ai-model-wrap">
          {#if isLocalActive}
            <span class="ai-local-pill" title={localConfig.baseUrl}>{localConfig.model}</span>
          {:else if config.configured && modelOptions.length > 0}
            <select
              bind:value={selectedModel}
              aria-label={m.aichat_model_aria()}
              class="ai-model-select"
              disabled={isSending}
            >
              {#each modelOptions as option (option.id)}
                <option value={option.id}>{option.label}</option>
              {/each}
            </select>
          {:else}
            <button type="button" class="ai-setup-inline" onclick={toggleSettings}>
              <KeyRound size={12} />
              <span>{m.aichat_configure()}</span>
            </button>
          {/if}

          {#if usage.calls > 0}
            <span class="ai-usage-pill" title={m.aichat_set_usage({ calls: usage.calls, tokens: sumTokens(usage).toLocaleString() })}>
              {m.aichat_tokens_short({ count: sumTokens(usage).toLocaleString() })}{#if usage.estimatedCostUsd > 0} · ~{formatEstimatedUsd(usage.estimatedCostUsd)}{/if}
            </span>
          {/if}
        </div>

        <button
          type="button"
          class="ai-send-btn"
          onclick={handleSend}
          disabled={isSending || !prompt.trim()}
          aria-label={m.aichat_send()}
          title={m.aichat_send()}
        >
          {#if isSending}
            <Loader2 size={14} class="spin" />
          {:else}
            <ArrowUp size={15} />
          {/if}
        </button>
      </div>
    </div>
  </div>
</section>

<style>
  .sidebar-ai {
    display: flex;
    flex-direction: column;
    flex: 1;
    min-height: 0;
    height: 100%;
    overflow: hidden;
    background: var(--panel-bg);
  }

  .ai-toolbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    padding: 8px 12px;
    border-bottom: 1px solid var(--color-border);
    flex-shrink: 0;
  }

  .ai-toolbar-left,
  .ai-toolbar-right {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
  }

  .ai-tool-btn {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    height: 28px;
    padding: 0 9px;
    border-radius: 7px;
    border: 1px solid var(--color-border);
    background: var(--color-bg-primary, #ffffff);
    color: var(--color-text-secondary, var(--color-text-muted));
    font-size: 11.5px;
    font-weight: 500;
    cursor: pointer;
    transition: border-color 140ms ease, color 140ms ease, background-color 140ms ease;
  }

  .ai-tool-btn:hover:not(:disabled) {
    border-color: color-mix(in srgb, var(--color-primary) 45%, var(--color-border));
    color: var(--color-text-primary);
  }

  .ai-tool-btn.primary {
    background: color-mix(in srgb, var(--color-primary) 10%, var(--color-bg-primary, #ffffff));
    border-color: color-mix(in srgb, var(--color-primary) 30%, transparent);
    color: var(--color-primary);
    font-weight: 600;
  }

  .ai-tool-btn.active {
    background: var(--color-bg-secondary, #f1f5f9);
    border-color: var(--color-primary);
    color: var(--color-primary);
  }

  .ai-tool-btn:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  .ai-count-badge {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 16px;
    height: 16px;
    padding: 0 4px;
    border-radius: 999px;
    background: var(--color-bg-secondary, #e2e8f0);
    color: var(--color-text-primary);
    font-size: 10px;
    font-weight: 600;
  }

  .ai-icon-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 28px;
    height: 28px;
    border-radius: 7px;
    border: 1px solid transparent;
    background: transparent;
    color: var(--color-text-muted);
    cursor: pointer;
    transition: background-color 140ms ease, color 140ms ease, border-color 140ms ease;
  }

  .ai-icon-btn:hover,
  .ai-icon-btn.active {
    background: var(--color-bg-secondary, #f1f5f9);
    color: var(--color-text-primary);
  }

  .ai-icon-btn.needs-key {
    color: #d97706;
    border-color: rgba(217, 119, 6, 0.35);
    background: rgba(217, 119, 6, 0.08);
  }

  .ai-subpanel {
    display: flex;
    flex-direction: column;
    flex: 1;
    min-height: 0;
    overflow: hidden;
  }

  .ai-subpanel-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 10px 12px;
    border-bottom: 1px solid var(--color-border);
    flex-shrink: 0;
  }

  .ai-subpanel-title {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 12px;
    font-weight: 600;
    color: var(--color-text-primary);
  }

  .ai-subpanel-actions {
    display: flex;
    align-items: center;
    gap: 4px;
  }

  .ai-ext-link {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 28px;
    height: 28px;
    border-radius: 7px;
    color: var(--color-text-muted);
  }

  .ai-ext-link:hover {
    background: var(--color-bg-secondary, #f1f5f9);
    color: var(--color-text-primary);
  }

  .ai-subpanel-body {
    flex: 1;
    overflow-y: auto;
    padding: 12px;
  }

  .ai-thread-list {
    flex: 1;
    overflow-y: auto;
    padding: 10px 10px 14px;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .ai-thread-row {
    display: flex;
    align-items: center;
    gap: 4px;
    border-radius: 10px;
    border: 1px solid var(--color-border);
    background: var(--color-bg-primary, #ffffff);
    padding: 4px 6px 4px 4px;
    transition: border-color 140ms ease, background-color 140ms ease;
  }

  .ai-thread-row:hover {
    border-color: color-mix(in srgb, var(--color-primary) 40%, var(--color-border));
  }

  .ai-thread-row.active {
    border-color: var(--color-primary);
    background: color-mix(in srgb, var(--color-primary) 8%, var(--color-bg-primary, #ffffff));
  }

  .ai-thread-select {
    flex: 1;
    min-width: 0;
    border: 0;
    background: transparent;
    padding: 6px;
    text-align: left;
    cursor: pointer;
    color: inherit;
  }

  .ai-thread-title-line {
    display: flex;
    align-items: center;
    gap: 6px;
    color: var(--color-text-primary);
  }

  .ai-thread-title {
    font-size: 12.5px;
    font-weight: 600;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .ai-thread-meta {
    display: flex;
    align-items: center;
    gap: 5px;
    margin-top: 3px;
    padding-left: 19px;
    font-size: 11px;
    color: var(--color-text-muted);
  }

  .ai-thread-delete {
    flex-shrink: 0;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 26px;
    height: 26px;
    border: 0;
    border-radius: 7px;
    background: transparent;
    color: var(--color-text-muted);
    cursor: pointer;
    opacity: 0.7;
    transition: opacity 140ms ease, color 140ms ease, background-color 140ms ease;
  }

  .ai-thread-delete:hover {
    opacity: 1;
    color: #dc2626;
    background: rgba(220, 38, 38, 0.08);
  }

  .ai-log {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: 14px 12px;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .ai-empty-state {
    margin: auto 0;
    padding: 20px 12px;
    text-align: center;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
  }

  .ai-empty-icon {
    width: 40px;
    height: 40px;
    border-radius: 12px;
    display: flex;
    align-items: center;
    justify-content: center;
    background: color-mix(in srgb, var(--color-primary) 12%, transparent);
    color: var(--color-primary);
  }

  .ai-empty-title {
    margin: 0;
    font-size: 13.5px;
    font-weight: 600;
    color: var(--color-text-primary);
  }

  .ai-empty-hint {
    margin: 0;
    font-size: 12px;
    line-height: 1.5;
    color: var(--color-text-muted);
    max-width: 260px;
  }

  .ai-connect-cta {
    margin-top: 4px;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 7px 12px;
    border-radius: 999px;
    border: 1px solid color-mix(in srgb, var(--color-primary) 35%, transparent);
    background: color-mix(in srgb, var(--color-primary) 10%, var(--color-bg-primary, #ffffff));
    color: var(--color-primary);
    font-size: 12px;
    font-weight: 600;
    cursor: pointer;
  }

  .ai-msg {
    max-width: 92%;
    padding: 9px 11px;
    border-radius: 12px;
    font-size: 12.5px;
    line-height: 1.5;
    word-break: break-word;
  }

  .ai-msg-user {
    align-self: flex-end;
    background: var(--color-primary);
    color: #ffffff;
    border-bottom-right-radius: 4px;
  }

  .ai-msg-user .ai-msg-text {
    color: inherit;
  }

  .ai-msg-assistant {
    align-self: flex-start;
    background: var(--color-bg-secondary, #f1f5f9);
    color: var(--color-text-primary);
    border: 1px solid var(--color-border);
    border-bottom-left-radius: 4px;
  }

  .ai-msg-thinking {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    color: var(--color-text-muted);
  }

  .ai-msg-text {
    margin: 0;
    white-space: pre-wrap;
  }

  .ai-msg-meta {
    margin-top: 6px;
    padding-top: 6px;
    border-top: 1px solid color-mix(in srgb, var(--color-border) 70%, transparent);
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
    font-size: 10.5px;
    color: var(--color-text-muted);
  }

  .ai-msg-edits {
    font-weight: 600;
    color: var(--color-primary);
  }

  .ai-msg-undo {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    padding: 2px 7px;
    border-radius: 999px;
    border: 1px solid var(--color-border);
    background: var(--color-bg-primary, #ffffff);
    color: var(--color-text-primary);
    font-size: 10.5px;
    font-weight: 600;
    cursor: pointer;
  }

  .ai-msg-undo:hover {
    border-color: var(--color-primary);
    color: var(--color-primary);
  }

  .ai-error {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    margin: 0 10px 8px;
    padding: 8px 10px;
    border-radius: 9px;
    background: rgba(220, 38, 38, 0.09);
    border: 1px solid rgba(220, 38, 38, 0.25);
    color: #b91c1c;
    font-size: 11.5px;
    flex-shrink: 0;
  }

  .ai-composer {
    padding: 10px 12px 12px;
    border-top: 1px solid var(--color-border);
    background: var(--panel-bg);
    flex-shrink: 0;
  }

  .ai-composer-box {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 8px 10px;
    border-radius: 12px;
    border: 1px solid var(--color-border);
    background: var(--color-bg-primary, #ffffff);
    transition: border-color 140ms ease, box-shadow 140ms ease;
  }

  .ai-composer-box:focus-within {
    border-color: var(--color-primary);
    box-shadow: 0 0 0 3px color-mix(in srgb, var(--color-primary) 14%, transparent);
  }

  .ai-textarea {
    width: 100%;
    border: 0;
    background: transparent;
    color: var(--color-text-primary);
    font: inherit;
    font-size: 12.5px;
    line-height: 1.45;
    resize: none;
    outline: none;
    max-height: 140px;
  }

  .ai-textarea::placeholder {
    color: var(--color-text-muted);
  }

  .ai-composer-footer {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  .ai-model-wrap {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
    flex: 1;
    overflow: hidden;
  }

  .ai-model-select {
    max-width: 155px;
    height: 24px;
    padding: 0 6px;
    border-radius: 6px;
    border: 1px solid var(--color-border);
    background: var(--color-bg-secondary, #f8fafc);
    color: var(--color-text-primary);
    font-size: 11px;
    font-weight: 500;
    text-overflow: ellipsis;
  }

  .ai-local-pill {
    max-width: 155px;
    padding: 2px 7px;
    border-radius: 6px;
    background: color-mix(in srgb, var(--color-primary) 12%, transparent);
    color: var(--color-primary);
    font-size: 11px;
    font-weight: 600;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .ai-setup-inline {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 3px 7px;
    border-radius: 6px;
    border: 1px solid rgba(217, 119, 6, 0.35);
    background: rgba(217, 119, 6, 0.08);
    color: #b45309;
    font-size: 11px;
    font-weight: 600;
    cursor: pointer;
  }

  .ai-usage-pill {
    font-size: 10px;
    color: var(--color-text-muted);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .ai-send-btn {
    flex-shrink: 0;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 28px;
    height: 28px;
    border: 0;
    border-radius: 999px;
    background: var(--color-primary);
    color: #ffffff;
    cursor: pointer;
    transition: opacity 140ms ease, transform 120ms ease;
  }

  .ai-send-btn:hover:not(:disabled) {
    filter: brightness(1.06);
  }

  .ai-send-btn:active:not(:disabled) {
    transform: scale(0.95);
  }

  .ai-send-btn:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }

  :global(.sidebar-ai .spin) {
    animation: lf-ai-spin 0.9s linear infinite;
  }

  @keyframes lf-ai-spin {
    to {
      transform: rotate(360deg);
    }
  }
</style>
