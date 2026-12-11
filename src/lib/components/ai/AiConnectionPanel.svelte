<!--
  LIGHTFRAME — Panneau unifié de connexion IA (Constructeur + « Connecter une IA »).
  - OpenRouter : connexion OAuth PKCE en 1 clic (popup sans quitter la page) ou clé manuelle.
  - Anthropic, OpenAI, Gemini : lien direct vers la console de clés, détection auto du préfixe au
    collage, test de clé à coût zéro et chargement en direct des modèles réels du compte.
  - IA locale : scan parallèle automatique (oMLX, Ollama, LM Studio, llama-server, Jan) avec
    diagnostic clé / CORS et activation en un clic.
-->
<script lang="ts">
  import {
    AI_PROVIDER_META,
    DEFAULT_MODEL_BY_PROVIDER,
    detectProviderFromApiKey,
    isAiKeyProvider,
    modelDisplayLabel,
    presetsForProvider,
    type AiChatProvider,
    type AiKeyProvider,
    type AiModelPreset
  } from '#lib/ai/models.js';
  import {
    DEFAULT_LOCAL_AI_CONFIG,
    LOCAL_AI_PRESETS,
    fetchLocalModels,
    loadLocalAiConfig,
    saveLocalAiConfig,
    scanLocalAiServers,
    type LocalAiConfig,
    type LocalAiPresetId,
    type LocalServerScanResult
  } from '#lib/ai/local-config.js';
  import type { SiteAiSettings } from '#lib/server/ai-chat/settings.js';
  import type { ProbedAiModel } from '#lib/server/ai-chat/probe.js';
  import {
    AlertCircle,
    Check,
    Copy,
    ExternalLink,
    KeyRound,
    Loader2,
    Monitor,
    PlugsConnected,
    RefreshCw,
    Search,
    Sparkles,
    Trash2,
    Zap
  } from '#lib/components/icons.js';
  import { m } from '#lib/paraglide/messages.js';

  export interface ActiveAiConfigPayload {
    configured: boolean;
    provider: AiChatProvider;
    model: string;
    modelLabel: string;
    usingSiteKey: boolean;
    presets: AiModelPreset[];
    canConfigure: boolean;
  }

  type PanelTab = AiChatProvider | 'local';

  interface ProbeState {
    ok: boolean;
    models: ProbedAiModel[];
    latencyMs: number;
    creditsRemainingUsd?: number | null;
    error?: string;
  }

  let {
    siteId,
    canConfigure = false,
    compact = false,
    hideWorkersAi = false,
    initialSettings = null,
    onConfigChange,
    onLocalChange,
    onSettingsChange
  }: {
    siteId: string;
    canConfigure?: boolean;
    compact?: boolean;
    hideWorkersAi?: boolean;
    initialSettings?: SiteAiSettings | null;
    onConfigChange?: (config: ActiveAiConfigPayload) => void;
    onLocalChange?: (local: LocalAiConfig) => void;
    onSettingsChange?: (settings: SiteAiSettings) => void;
  } = $props();

  function emptySettings(): SiteAiSettings {
    return {
      provider: 'workers-ai',
      model: DEFAULT_MODEL_BY_PROVIDER['workers-ai'],
      hasApiKey: false,
      keyHint: '',
      updatedAt: null,
      keys: {
        openrouter: { hasKey: false, keyHint: '', updatedAt: null },
        anthropic: { hasKey: false, keyHint: '', updatedAt: null },
        openai: { hasKey: false, keyHint: '', updatedAt: null },
        gemini: { hasKey: false, keyHint: '', updatedAt: null }
      }
    };
  }

  let settings = $state<SiteAiSettings>(emptySettings());
  let localConfig = $state<LocalAiConfig>({ ...DEFAULT_LOCAL_AI_CONFIG });
  let tab = $state<PanelTab>('openrouter');
  let tabInitialized = false;

  // État formulaire cloud
  let selectedModel = $state(DEFAULT_MODEL_BY_PROVIDER.openrouter);
  let customModel = $state('');
  let apiKeyInput = $state('');
  let modelFilter = $state('');
  let showManualOpenRouterKey = $state(false);
  let saving = $state(false);
  let probing = $state(false);
  let oauthLaunching = $state(false);
  let feedback = $state('');
  let errorMsg = $state('');
  let probeByProvider = $state<Partial<Record<AiKeyProvider, ProbeState>>>({});

  // État scanner IA locale
  let scanningLocal = $state(false);
  let localScannedOnce = $state(false);
  let scanResults = $state<LocalServerScanResult[]>([]);
  let pickedLocalModelByPreset = $state<Partial<Record<LocalAiPresetId, string>>>({});
  let localKeyByPreset = $state<Partial<Record<LocalAiPresetId, string>>>({});
  let copiedPreset = $state<string | null>(null);

  // Formulaire adresse locale personnalisée
  let customLocalUrl = $state(DEFAULT_LOCAL_AI_CONFIG.baseUrl);
  let customLocalKey = $state('');
  let customLocalModel = $state('');
  let customLocalModels = $state<string[]>([]);
  let testingCustomLocal = $state(false);

  const PROVIDER_NAMES: Record<AiChatProvider, () => string> = {
    openrouter: m.aichat_set_provider_openrouter,
    anthropic: m.aichat_set_provider_anthropic,
    openai: m.aichat_set_provider_openai,
    gemini: m.aichat_set_provider_gemini,
    'workers-ai': m.aichat_set_provider_workers
  };

  let isHttps = $derived(typeof window !== 'undefined' && window.location.protocol === 'https:');
  let currentOrigin = $derived(typeof window !== 'undefined' ? window.location.origin : '');
  let isLocalActive = $derived(localConfig.enabled && Boolean(localConfig.model));

  let activeBannerText = $derived.by(() => {
    if (isLocalActive) {
      const server = localConfig.serverLabel || m.aichat_set_provider_local();
      return m.aichat_active_label({ provider: server, model: localConfig.model });
    }
    const providerLabel = PROVIDER_NAMES[settings.provider]();
    return m.aichat_active_label({
      provider: providerLabel,
      model: modelDisplayLabel(settings.provider, settings.model)
    });
  });

  let currentProbe = $derived(tab !== 'local' && isAiKeyProvider(tab) ? probeByProvider[tab] ?? null : null);
  let currentKeyInfo = $derived(tab !== 'local' && isAiKeyProvider(tab) ? settings.keys[tab] : null);
  let currentMeta = $derived(tab !== 'local' ? AI_PROVIDER_META[tab] : null);

  let availableModels = $derived.by<ProbedAiModel[]>(() => {
    if (tab === 'local') return [];
    const probed = isAiKeyProvider(tab) ? probeByProvider[tab]?.models : undefined;
    const base: ProbedAiModel[] =
      probed && probed.length > 0
        ? probed
        : presetsForProvider(tab).map((preset) => ({
            id: preset.id,
            label:
              preset.inputPerMillionUsd > 0
                ? `${preset.label} (${m.aichat_price_per_million({ input: String(preset.inputPerMillionUsd), output: String(preset.outputPerMillionUsd) })})`
                : preset.label,
            recommended: true
          }));

    if (selectedModel && !base.some((item) => item.id === selectedModel)) {
      return [{ id: selectedModel, label: selectedModel }, ...base];
    }
    return base;
  });

  let filteredModels = $derived.by(() => {
    const q = modelFilter.trim().toLowerCase();
    if (!q) return availableModels;
    return availableModels.filter((item) => item.id.toLowerCase().includes(q) || item.label.toLowerCase().includes(q));
  });

  let foundServers = $derived(scanResults.filter((item) => item.status !== 'unreachable'));

  function syncDraftsForTab(nextTab: PanelTab, currentSettings: SiteAiSettings) {
    modelFilter = '';
    apiKeyInput = '';
    feedback = '';
    errorMsg = '';
    if (nextTab === 'local') return;

    const presets = presetsForProvider(nextTab);
    if (currentSettings.provider === nextTab && currentSettings.model) {
      const liveModels = isAiKeyProvider(nextTab) ? probeByProvider[nextTab]?.models ?? [] : [];
      const known =
        presets.some((preset) => preset.id === currentSettings.model) ||
        liveModels.some((item) => item.id === currentSettings.model);
      selectedModel = known ? currentSettings.model : DEFAULT_MODEL_BY_PROVIDER[nextTab];
      customModel = known ? '' : currentSettings.model;
    } else {
      selectedModel = DEFAULT_MODEL_BY_PROVIDER[nextTab];
      customModel = '';
    }
  }

  function selectTab(nextTab: PanelTab) {
    tab = nextTab;
    syncDraftsForTab(nextTab, settings);
    if (nextTab === 'local' && !localScannedOnce) {
      void runLocalScan();
    } else if (nextTab !== 'local' && isAiKeyProvider(nextTab) && settings.keys[nextTab].hasKey && !probeByProvider[nextTab]) {
      void runCloudProbe(nextTab, false);
    }
  }

  async function refreshSettingsFromServer(focusProvider?: AiChatProvider) {
    if (!siteId || !canConfigure) return;
    try {
      const res = await fetch(`/api/sites/${encodeURIComponent(siteId)}/ai-settings`);
      if (!res.ok) return;
      const payload = (await res.json()) as { settings: SiteAiSettings; config: ActiveAiConfigPayload };
      settings = payload.settings;
      onSettingsChange?.(payload.settings);
      if (payload.config) onConfigChange?.(payload.config);

      if (focusProvider) {
        tab = focusProvider;
        syncDraftsForTab(focusProvider, payload.settings);
        if (isAiKeyProvider(focusProvider) && payload.settings.keys[focusProvider].hasKey) {
          void runCloudProbe(focusProvider, false);
        }
      } else if (!tabInitialized) {
        tabInitialized = true;
        const nextTab: PanelTab = localConfig.enabled
          ? 'local'
          : payload.settings.provider !== 'workers-ai'
            ? payload.settings.provider
            : 'openrouter';
        tab = nextTab;
        syncDraftsForTab(nextTab, payload.settings);
        if (nextTab === 'local') {
          void runLocalScan();
        } else if (isAiKeyProvider(nextTab) && payload.settings.keys[nextTab].hasKey) {
          void runCloudProbe(nextTab, false);
        }
      }
    } catch {
      // Ignoré : garde l'état local connu.
    }
  }

  $effect(() => {
    if (!siteId) return;
    const loaded = loadLocalAiConfig(siteId);
    localConfig = loaded;
    customLocalUrl = loaded.baseUrl;
    customLocalModel = loaded.model;
    customLocalKey = loaded.apiKey;

    if (initialSettings) {
      settings = initialSettings;
      if (!tabInitialized) {
        tabInitialized = true;
        const startTab: PanelTab = loaded.enabled
          ? 'local'
          : canConfigure
            ? initialSettings.provider === 'workers-ai'
              ? 'openrouter'
              : initialSettings.provider
            : 'local';
        tab = startTab;
        syncDraftsForTab(startTab, initialSettings);
        if (startTab === 'local') void runLocalScan();
      }
    } else if (!canConfigure) {
      tab = 'local';
      if (!localScannedOnce) void runLocalScan();
    }

    if (canConfigure) {
      void refreshSettingsFromServer();
    }
  });

  // Écoute le retour de la popup OAuth PKCE OpenRouter.
  $effect(() => {
    if (typeof window === 'undefined') return;
    const handler = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      const data = event.data as { type?: unknown; ok?: unknown; siteId?: unknown; message?: unknown } | null;
      if (!data || data.type !== 'lf-openrouter-oauth' || data.siteId !== siteId) return;
      oauthLaunching = false;
      if (data.ok) {
        errorMsg = '';
        feedback = m.aichat_set_saved();
        if (localConfig.enabled) {
          localConfig = saveLocalAiConfig(siteId, { ...localConfig, enabled: false });
          onLocalChange?.(localConfig);
        }
        void refreshSettingsFromServer('openrouter');
      } else {
        errorMsg = typeof data.message === 'string' && data.message ? data.message : m.aichat_oauth_cancelled();
      }
    };
    window.addEventListener('message', handler);
    return () => window.removeEventListener('message', handler);
  });

  async function startOpenRouterOAuth() {
    if (oauthLaunching || !canConfigure) return;
    oauthLaunching = true;
    errorMsg = '';
    feedback = '';

    // Ouvre la popup directement dans le gestionnaire de clic pour ne pas être bloqué par le navigateur.
    const width = 540;
    const height = 700;
    const left = Math.max(0, Math.round(window.screenX + (window.outerWidth - width) / 2));
    const top = Math.max(0, Math.round(window.screenY + (window.outerHeight - height) / 2));
    const popup = window.open(
      'about:blank',
      'lf_openrouter_oauth',
      `width=${width},height=${height},left=${left},top=${top},noopener=no`
    );

    try {
      const res = await fetch(`/api/sites/${encodeURIComponent(siteId)}/ai-settings/openrouter/start`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          returnTo: window.location.pathname,
          popup: Boolean(popup)
        })
      });
      if (!res.ok) {
        popup?.close();
        const err = (await res.json().catch(() => null)) as { message?: string } | null;
        throw new Error(err?.message || m.aichat_err_failed());
      }
      const { authUrl } = (await res.json()) as { authUrl: string };
      if (popup && !popup.closed) {
        popup.location.href = authUrl;
        const poll = window.setInterval(() => {
          if (popup.closed) {
            window.clearInterval(poll);
            oauthLaunching = false;
          }
        }, 600);
      } else {
        window.location.href = authUrl;
      }
    } catch (err) {
      popup?.close();
      oauthLaunching = false;
      errorMsg = err instanceof Error ? err.message : m.aichat_err_failed();
    }
  }

  async function runCloudProbe(targetProvider: AiKeyProvider, saveOnSuccess: boolean) {
    if (probing || !canConfigure) return;
    probing = true;
    errorMsg = '';
    if (saveOnSuccess) feedback = '';
    try {
      const chosenModel = customModel.trim() || selectedModel;
      const res = await fetch(`/api/sites/${encodeURIComponent(siteId)}/ai-settings/probe`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          provider: targetProvider,
          apiKey: apiKeyInput.trim(),
          save: saveOnSuccess,
          model: chosenModel
        })
      });
      const payload = (await res.json().catch(() => null)) as {
        probe?: ProbeState;
        settings?: SiteAiSettings;
        config?: ActiveAiConfigPayload | null;
        message?: string;
      } | null;

      if (!res.ok || !payload?.probe) {
        throw new Error(payload?.message || m.aichat_err_failed());
      }

      probeByProvider = { ...probeByProvider, [targetProvider]: payload.probe };

      if (!payload.probe.ok) {
        errorMsg = payload.probe.error || m.aichat_err_failed();
        return;
      }

      if (payload.probe.models.length > 0 && !payload.probe.models.some((item) => item.id === selectedModel)) {
        selectedModel = payload.probe.models[0].id;
      }

      if (payload.settings) {
        settings = payload.settings;
        onSettingsChange?.(payload.settings);
        apiKeyInput = '';
        if (localConfig.enabled) {
          localConfig = saveLocalAiConfig(siteId, { ...localConfig, enabled: false });
          onLocalChange?.(localConfig);
        }
        feedback = m.aichat_set_saved();
      }
      if (payload.config) {
        onConfigChange?.(payload.config);
      }
    } catch (err) {
      errorMsg = err instanceof Error ? err.message : m.aichat_err_failed();
    } finally {
      probing = false;
    }
  }

  function handleKeyInput(value: string) {
    apiKeyInput = value;
    errorMsg = '';
    const detected = detectProviderFromApiKey(value);
    if (detected && canConfigure && detected !== tab) {
      tab = detected;
      selectedModel = DEFAULT_MODEL_BY_PROVIDER[detected];
      customModel = '';
      feedback = m.aichat_detected_provider({ provider: PROVIDER_NAMES[detected]() });
    }
    if (detected && value.trim().length >= 20) {
      void runCloudProbe(detected, false);
    }
  }

  async function saveCloudSettings(removeKey = false) {
    if (tab === 'local' || saving || !canConfigure) return;
    saving = true;
    errorMsg = '';
    feedback = '';
    try {
      // Si l'utilisateur colle une nouvelle clé, on la vérifie avant de l'enregistrer pour éviter une clé cassée.
      if (!removeKey && isAiKeyProvider(tab) && apiKeyInput.trim()) {
        saving = false;
        await runCloudProbe(tab, true);
        return;
      }

      const chosenModel = customModel.trim() || selectedModel;
      const res = await fetch(`/api/sites/${encodeURIComponent(siteId)}/ai-settings`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          provider: tab,
          model: chosenModel,
          apiKey: '',
          removeApiKey: removeKey
        })
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => null)) as { message?: string } | null;
        throw new Error(err?.message || m.aichat_err_failed());
      }
      const payload = (await res.json()) as { settings: SiteAiSettings; config: ActiveAiConfigPayload };
      settings = payload.settings;
      onSettingsChange?.(payload.settings);
      if (payload.config) onConfigChange?.(payload.config);
      if (removeKey && isAiKeyProvider(tab)) {
        const nextProbes = { ...probeByProvider };
        delete nextProbes[tab];
        probeByProvider = nextProbes;
      } else if (localConfig.enabled) {
        localConfig = saveLocalAiConfig(siteId, { ...localConfig, enabled: false });
        onLocalChange?.(localConfig);
      }
      feedback = m.aichat_set_saved();
    } catch (err) {
      errorMsg = err instanceof Error ? err.message : m.aichat_err_failed();
    } finally {
      saving = false;
    }
  }

  async function runLocalScan() {
    if (scanningLocal) return;
    scanningLocal = true;
    errorMsg = '';
    try {
      const results = await scanLocalAiServers({
        origin: currentOrigin,
        apiKeys: localKeyByPreset
      });
      scanResults = results;
      localScannedOnce = true;
      const nextPicked: Partial<Record<LocalAiPresetId, string>> = { ...pickedLocalModelByPreset };
      for (const server of results) {
        if (server.status === 'ready' && server.models.length > 0 && !nextPicked[server.presetId]) {
          nextPicked[server.presetId] = server.models[0];
        }
      }
      pickedLocalModelByPreset = nextPicked;
    } finally {
      scanningLocal = false;
    }
  }

  function activateScannedServer(server: LocalServerScanResult) {
    errorMsg = '';
    feedback = '';
    const chosenModel = pickedLocalModelByPreset[server.presetId] || server.models[0] || '';
    if (!chosenModel) {
      errorMsg = m.aichat_local_no_models({ server: server.label });
      return;
    }
    const saved = saveLocalAiConfig(siteId, {
      enabled: true,
      baseUrl: server.baseUrl,
      model: chosenModel,
      apiKey: localKeyByPreset[server.presetId] ?? '',
      serverLabel: server.label
    });
    localConfig = saved;
    customLocalUrl = saved.baseUrl;
    customLocalModel = saved.model;
    customLocalKey = saved.apiKey;
    onLocalChange?.(saved);
    feedback = m.aichat_local_saved();
  }

  function disableLocalAi() {
    const saved = saveLocalAiConfig(siteId, { ...localConfig, enabled: false });
    localConfig = saved;
    onLocalChange?.(saved);
    feedback = '';
    errorMsg = '';
  }

  async function testCustomLocalEndpoint() {
    if (testingCustomLocal) return;
    testingCustomLocal = true;
    errorMsg = '';
    feedback = '';
    try {
      const list = await fetchLocalModels(customLocalUrl, customLocalKey);
      customLocalModels = list;
      if (list.length > 0 && !customLocalModel.trim()) {
        customLocalModel = list[0];
      }
      feedback = m.aichat_probe_ok({ count: String(list.length), ms: '<100' });
    } catch {
      errorMsg = m.aichat_local_detect_err();
    } finally {
      testingCustomLocal = false;
    }
  }

  function activateCustomLocal() {
    errorMsg = '';
    feedback = '';
    if (!customLocalModel.trim()) {
      errorMsg = m.common_invalid_request();
      return;
    }
    const saved = saveLocalAiConfig(siteId, {
      enabled: true,
      baseUrl: customLocalUrl,
      model: customLocalModel,
      apiKey: customLocalKey,
      serverLabel: ''
    });
    localConfig = saved;
    onLocalChange?.(saved);
    feedback = m.aichat_local_saved();
  }

  async function copyCommand(id: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      copiedPreset = id;
      setTimeout(() => {
        if (copiedPreset === id) copiedPreset = null;
      }, 2000);
    } catch {
      // L'utilisateur peut sélectionner la commande manuellement.
    }
  }
</script>

<div class="aip" class:is-compact={compact}>
  <div class="aip-status-bar">
    <span class="aip-status-dot" class:is-on={isLocalActive || settings.hasApiKey || (!hideWorkersAi && settings.provider === 'workers-ai')}></span>
    <span class="aip-status-text">{hideWorkersAi && !isLocalActive && !settings.hasApiKey ? m.clone_ai_not_connected() : activeBannerText}</span>
    {#if isLocalActive}
      <button type="button" class="aip-link-btn" onclick={disableLocalAi}>{m.aichat_local_disable()}</button>
    {/if}
  </div>

  <div class="aip-tabs" role="tablist" aria-label={m.aichat_set_provider_label()}>
    {#if canConfigure}
      <button
        type="button"
        role="tab"
        aria-selected={tab === 'openrouter'}
        class="aip-tab"
        class:is-active={tab === 'openrouter'}
        onclick={() => selectTab('openrouter')}
      >
        <span class="aip-tab-dot" class:is-ready={settings.keys.openrouter.hasKey} title={settings.keys.openrouter.hasKey ? m.aichat_badge_connected() : undefined}></span>
        <span>{m.aichat_set_provider_openrouter()}</span>
        <span class="aip-chip is-accent">{m.aichat_badge_one_click()}</span>
      </button>

      <button
        type="button"
        role="tab"
        aria-selected={tab === 'anthropic'}
        class="aip-tab"
        class:is-active={tab === 'anthropic'}
        onclick={() => selectTab('anthropic')}
      >
        <span class="aip-tab-dot" class:is-ready={settings.keys.anthropic.hasKey} title={settings.keys.anthropic.hasKey ? m.aichat_badge_connected() : undefined}></span>
        <span>{m.aichat_set_provider_anthropic()}</span>
      </button>

      <button
        type="button"
        role="tab"
        aria-selected={tab === 'openai'}
        class="aip-tab"
        class:is-active={tab === 'openai'}
        onclick={() => selectTab('openai')}
      >
        <span class="aip-tab-dot" class:is-ready={settings.keys.openai.hasKey} title={settings.keys.openai.hasKey ? m.aichat_badge_connected() : undefined}></span>
        <span>{m.aichat_set_provider_openai()}</span>
      </button>

      <button
        type="button"
        role="tab"
        aria-selected={tab === 'gemini'}
        class="aip-tab"
        class:is-active={tab === 'gemini'}
        onclick={() => selectTab('gemini')}
      >
        <span class="aip-tab-dot" class:is-ready={settings.keys.gemini.hasKey} title={settings.keys.gemini.hasKey ? m.aichat_badge_connected() : undefined}></span>
        <span>{m.aichat_set_provider_gemini()}</span>
      </button>

      {#if !hideWorkersAi}
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'workers-ai'}
          class="aip-tab"
          class:is-active={tab === 'workers-ai'}
          onclick={() => selectTab('workers-ai')}
        >
          <span>{m.aichat_set_provider_workers()}</span>
        </button>
      {/if}
    {/if}

    <button
      type="button"
      role="tab"
      aria-selected={tab === 'local'}
      class="aip-tab"
      class:is-active={tab === 'local'}
      onclick={() => selectTab('local')}
    >
      <span class="aip-tab-dot" class:is-ready={isLocalActive} title={isLocalActive ? m.aichat_badge_connected() : undefined}></span>
      <span>{m.aichat_set_provider_local()}</span>
      <span class="aip-chip">{m.aichat_badge_auto()}</span>
    </button>
  </div>

  {#if tab === 'local'}
    <div class="aip-panel" role="tabpanel">
      <div class="aip-local-head">
        <button type="button" class="aip-btn aip-btn-primary" onclick={runLocalScan} disabled={scanningLocal}>
          {#if scanningLocal}
            <Loader2 size={14} class="spin" />
            <span>{m.aichat_local_scanning()}</span>
          {:else}
            <RefreshCw size={14} />
            <span>{m.aichat_local_scan()}</span>
          {/if}
        </button>
        {#if isHttps}
          <p class="aip-hint">{m.aichat_local_lna_hint()}</p>
        {/if}
      </div>

      {#if foundServers.length > 0}
        <div class="aip-server-list">
          {#each foundServers as server (server.presetId)}
            <div class="aip-server-card" class:is-ready={server.status === 'ready'} class:is-warn={server.status !== 'ready'}>
              <div class="aip-server-top">
                <div class="aip-server-title">
                  <Monitor size={15} weight="duotone" />
                  <strong>{server.label}</strong>
                  <span class="aip-mono-sub">:{server.port}</span>
                </div>
                {#if server.status === 'ready'}
                  <span class="aip-badge is-ok">
                    <Check size={12} />
                    {m.aichat_local_found_ready({ count: String(server.models.length), ms: String(server.latencyMs) })}
                  </span>
                {:else if server.status === 'auth_required'}
                  <span class="aip-badge is-warn">
                    <KeyRound size={12} />
                    {m.aichat_local_found_auth({ port: String(server.port) })}
                  </span>
                {:else}
                  <span class="aip-badge is-warn">
                    <AlertCircle size={12} />
                    {m.aichat_local_found_cors({ port: String(server.port) })}
                  </span>
                {/if}
              </div>

              {#if server.status === 'ready'}
                {#if server.models.length > 0}
                  <div class="aip-server-row">
                    <select
                      class="aip-input mono"
                      aria-label={m.aichat_local_model()}
                      value={pickedLocalModelByPreset[server.presetId] ?? server.models[0]}
                      onchange={(e) => {
                        pickedLocalModelByPreset = {
                          ...pickedLocalModelByPreset,
                          [server.presetId]: (e.currentTarget as HTMLSelectElement).value
                        };
                      }}
                    >
                      {#each server.models as modelId (modelId)}
                        <option value={modelId}>{modelId}</option>
                      {/each}
                    </select>
                    <button type="button" class="aip-btn aip-btn-primary" onclick={() => activateScannedServer(server)}>
                      <Zap size={13} />
                      <span>{m.aichat_local_use_server({ server: server.label })}</span>
                    </button>
                  </div>
                {:else}
                  <div class="aip-server-row">
                    <p class="aip-hint">{m.aichat_local_no_models({ server: server.label })}</p>
                    <button type="button" class="aip-btn aip-btn-ghost" onclick={runLocalScan}>
                      <RefreshCw size={13} />
                      <span>{m.aichat_local_retest()}</span>
                    </button>
                  </div>
                {/if}
              {:else if server.status === 'auth_required'}
                <div class="aip-server-row">
                  <input
                    type="password"
                    class="aip-input mono"
                    placeholder={m.aichat_local_api_key()}
                    value={localKeyByPreset[server.presetId] ?? ''}
                    oninput={(e) => {
                      localKeyByPreset = {
                        ...localKeyByPreset,
                        [server.presetId]: (e.currentTarget as HTMLInputElement).value
                      };
                    }}
                  />
                  <button type="button" class="aip-btn aip-btn-primary" onclick={runLocalScan}>
                    <RefreshCw size={13} />
                    <span>{m.aichat_local_retest()}</span>
                  </button>
                </div>
                {#if server.adminUrl}
                  <a class="aip-ext-link" href={server.adminUrl} target="_blank" rel="noopener noreferrer">
                    <span>{m.aichat_local_open_admin()}</span>
                    <ExternalLink size={12} />
                  </a>
                {/if}
              {:else if server.status === 'cors_blocked'}
                {#if server.presetId === 'ollama' && server.corsFixCommand}
                  <p class="aip-hint">{m.aichat_local_cors_ollama()}</p>
                  <div class="aip-cmd-box">
                    <code class="mono">{server.corsFixCommand}</code>
                    <button type="button" class="aip-btn aip-btn-ghost" onclick={() => copyCommand(server.presetId, server.corsFixCommand ?? '')}>
                      {#if copiedPreset === server.presetId}<Check size={12} /> {m.aichat_copied()}{:else}<Copy size={12} /> {m.aichat_copy_cmd()}{/if}
                    </button>
                  </div>
                {:else if server.presetId === 'lmstudio'}
                  <p class="aip-hint">{m.aichat_local_cors_lmstudio()}</p>
                {:else}
                  <p class="aip-hint">{m.aichat_local_cors_generic({ origin: currentOrigin || 'https://…' })}</p>
                {/if}
                <div class="aip-row-end">
                  <button type="button" class="aip-btn aip-btn-ghost" onclick={runLocalScan}>
                    <RefreshCw size={13} />
                    <span>{m.aichat_local_retest()}</span>
                  </button>
                </div>
              {/if}
            </div>
          {/each}
        </div>
      {:else if localScannedOnce && !scanningLocal}
        <p class="aip-empty-scan">{m.aichat_local_none_found()}</p>
      {/if}

      <details class="aip-details" open={localScannedOnce && foundServers.length === 0}>
        <summary>{m.aichat_local_manual_toggle()}</summary>
        <div class="aip-details-body">
          <div class="aip-presets">
            {#each LOCAL_AI_PRESETS as preset (preset.id)}
              <button
                type="button"
                class="aip-preset-chip"
                onclick={() => {
                  customLocalUrl = preset.baseUrl;
                  if (!customLocalModel.trim() && preset.defaultModel) customLocalModel = preset.defaultModel;
                }}
              >
                {preset.label} (:{preset.port})
              </button>
            {/each}
          </div>

          <label class="aip-field">
            <span>{m.aichat_local_endpoint()}</span>
            <div class="aip-inline-input">
              <input type="url" class="aip-input mono" bind:value={customLocalUrl} placeholder={LOCAL_AI_PRESETS[0].baseUrl} />
              <button type="button" class="aip-btn aip-btn-ghost" onclick={testCustomLocalEndpoint} disabled={testingCustomLocal}>
                {#if testingCustomLocal}<Loader2 size={13} class="spin" />{/if}
                <span>{m.aichat_local_detect()}</span>
              </button>
            </div>
          </label>

          <label class="aip-field">
            <span>{m.aichat_local_api_key()}</span>
            <input type="password" class="aip-input mono" bind:value={customLocalKey} autocomplete="off" />
          </label>

          <label class="aip-field">
            <span>{m.aichat_local_model()}</span>
            {#if customLocalModels.length > 0}
              <select class="aip-input mono" bind:value={customLocalModel}>
                {#each customLocalModels as modelId (modelId)}
                  <option value={modelId}>{modelId}</option>
                {/each}
              </select>
            {:else}
              <input type="text" class="aip-input mono" bind:value={customLocalModel} placeholder={LOCAL_AI_PRESETS[1].defaultModel} />
            {/if}
          </label>

          <div class="aip-actions">
            <button type="button" class="aip-btn aip-btn-primary" onclick={activateCustomLocal}>
              {m.aichat_local_enable()}
            </button>
            {#if localConfig.enabled}
              <button type="button" class="aip-btn aip-btn-ghost" onclick={disableLocalAi}>
                {m.aichat_local_disable()}
              </button>
            {/if}
          </div>
        </div>
      </details>
    </div>
  {:else if canConfigure}
    <div class="aip-panel" role="tabpanel">
      {#if tab === 'openrouter'}
        <div class="aip-oauth-hero">
          <div class="aip-oauth-copy">
            <strong><PlugsConnected size={15} weight="duotone" /> {m.aichat_set_provider_openrouter()}</strong>
            <p>{m.aichat_oauth_desc()}</p>
          </div>
          <button type="button" class="aip-btn aip-btn-primary" onclick={startOpenRouterOAuth} disabled={oauthLaunching}>
            {#if oauthLaunching}<Loader2 size={14} class="spin" />{:else}<Sparkles size={14} />{/if}
            <span>{m.aichat_oauth_btn()}</span>
          </button>
        </div>
      {:else if currentMeta?.consoleKeysUrl}
        <div class="aip-console-box">
          <p class="aip-hint">{m.aichat_open_key_hint()}</p>
          <a class="aip-btn aip-btn-ghost" href={currentMeta.consoleKeysUrl} target="_blank" rel="noopener noreferrer">
            <span>{m.aichat_open_key_page({ provider: PROVIDER_NAMES[tab]() })}</span>
            <ExternalLink size={13} />
          </a>
        </div>
      {/if}

      {#if isAiKeyProvider(tab)}
        {#if currentKeyInfo?.hasKey}
          <div class="aip-saved-key-row">
            <span class="aip-badge is-ok">
              <Check size={12} />
              {m.aichat_set_key_saved()}{#if currentKeyInfo.keyHint} · <code class="mono">{currentKeyInfo.keyHint}</code>{/if}
            </span>
            <div class="aip-saved-key-actions">
              <button type="button" class="aip-btn aip-btn-ghost" onclick={() => runCloudProbe(tab as AiKeyProvider, false)} disabled={probing}>
                {#if probing}<Loader2 size={12} class="spin" />{:else}<RefreshCw size={12} />{/if}
                <span>{m.aichat_test_key()}</span>
              </button>
              <button
                type="button"
                class="aip-icon-danger"
                title={m.aichat_set_key_remove()}
                aria-label={m.aichat_set_key_remove()}
                onclick={() => saveCloudSettings(true)}
                disabled={saving}
              >
                <Trash2 size={13} />
              </button>
            </div>
          </div>
        {/if}

        {#if tab !== 'openrouter' || showManualOpenRouterKey || !currentKeyInfo?.hasKey}
          {#if tab === 'openrouter' && !showManualOpenRouterKey}
            <button type="button" class="aip-link-btn" onclick={() => (showManualOpenRouterKey = true)}>
              {m.aichat_oauth_or_manual()}
            </button>
          {:else}
            <label class="aip-field">
              <span>{m.aichat_set_key_label()}</span>
              <div class="aip-inline-input">
                <input
                  type="password"
                  class="aip-input mono"
                  value={apiKeyInput}
                  oninput={(e) => handleKeyInput((e.currentTarget as HTMLInputElement).value)}
                  placeholder={currentKeyInfo?.hasKey ? m.aichat_set_api_key_placeholder() : (currentMeta?.keyPlaceholder ?? '')}
                  autocomplete="new-password"
                />
                <button
                  type="button"
                  class="aip-btn aip-btn-ghost"
                  onclick={() => runCloudProbe(tab as AiKeyProvider, false)}
                  disabled={probing || (!apiKeyInput.trim() && !currentKeyInfo?.hasKey)}
                >
                  {#if probing}<Loader2 size={13} class="spin" />{/if}
                  <span>{m.aichat_test_key()}</span>
                </button>
              </div>
            </label>
          {/if}
        {/if}

        {#if currentProbe?.ok}
          <div class="aip-probe-ok">
            <Check size={13} />
            <span>{m.aichat_probe_ok({ count: String(currentProbe.models.length), ms: String(currentProbe.latencyMs) })}</span>
            {#if typeof currentProbe.creditsRemainingUsd === 'number'}
              <span class="aip-credits">· {m.aichat_probe_credits({ amount: `$${currentProbe.creditsRemainingUsd.toFixed(2)}` })}</span>
            {/if}
          </div>
        {/if}
      {/if}

      <div class="aip-field">
        <div class="aip-field-head">
          <label for="aip-model-{siteId}">{m.aichat_set_model_label()}</label>
          {#if availableModels.length > 8}
            <span class="aip-search-wrap">
              <Search size={12} />
              <input type="search" class="aip-search-input" bind:value={modelFilter} placeholder={m.aichat_search_models()} />
            </span>
          {/if}
        </div>
        <select id="aip-model-{siteId}" class="aip-input" bind:value={selectedModel}>
          {#each filteredModels as item (item.id)}
            <option value={item.id}>{item.recommended ? `★ ${item.label}` : item.label}</option>
          {/each}
        </select>
      </div>

      <details class="aip-details">
        <summary>{m.aichat_set_custom_model()}</summary>
        <div class="aip-details-body">
          <input
            type="text"
            class="aip-input mono"
            bind:value={customModel}
            placeholder={currentMeta?.exampleModel ?? ''}
            autocomplete="off"
          />
        </div>
      </details>

      <div class="aip-actions">
        <button type="button" class="aip-btn aip-btn-primary" onclick={() => saveCloudSettings(false)} disabled={saving || probing}>
          {#if saving || probing}<Loader2 size={13} class="spin" />{/if}
          <span>{apiKeyInput.trim() ? m.aichat_connect_and_save() : m.common_save()}</span>
        </button>
      </div>
    </div>
  {/if}

  {#if feedback}
    <p class="aip-msg is-ok" role="status"><Check size={13} /> {feedback}</p>
  {/if}
  {#if errorMsg}
    <p class="aip-msg is-err" role="alert"><AlertCircle size={13} /> {errorMsg}</p>
  {/if}
</div>

<style>
  .aip {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .aip-status-bar {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 8px 11px;
    border-radius: var(--radius-lg);
    background: var(--color-bg-secondary);
    border: 1px solid var(--color-border);
    font-size: 12px;
    color: var(--color-text-secondary);
  }

  .aip-status-dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--color-text-muted);
    flex-shrink: 0;
  }

  .aip-status-dot.is-on {
    background: var(--color-success, #16a34a);
    box-shadow: 0 0 0 3px color-mix(in srgb, var(--color-success, #16a34a) 18%, transparent);
  }

  .aip-status-text {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-weight: 500;
    color: var(--color-text-primary);
  }

  .aip-tabs {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }

  .aip-tab {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 6px 10px;
    border-radius: var(--radius-md);
    border: 1px solid var(--color-border);
    background: var(--color-bg-secondary);
    color: var(--color-text-secondary);
    font-size: 12px;
    font-weight: 500;
    cursor: pointer;
    transition: all 140ms ease;
  }

  .aip-tab:hover {
    color: var(--color-text-primary);
    border-color: var(--color-text-muted);
  }

  .aip-tab.is-active {
    background: var(--color-text-primary);
    border-color: var(--color-text-primary);
    color: var(--color-bg-primary);
  }

  .aip-tab-dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: transparent;
    display: none;
  }

  .aip-tab-dot.is-ready {
    display: inline-block;
    background: #22c55e;
  }

  .aip-chip {
    font-size: 10px;
    font-weight: 600;
    padding: 1px 5px;
    border-radius: 999px;
    background: color-mix(in srgb, currentColor 12%, transparent);
  }

  .aip-chip.is-accent {
    background: color-mix(in srgb, #6366f1 18%, transparent);
    color: #4f46e5;
  }

  .aip-tab.is-active .aip-chip.is-accent {
    background: rgba(255, 255, 255, 0.22);
    color: inherit;
  }

  .aip-panel {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .aip-oauth-hero {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
    padding: 12px 14px;
    border-radius: var(--radius-lg);
    background: color-mix(in srgb, var(--color-bg-secondary) 80%, #6366f1 6%);
    border: 1px solid color-mix(in srgb, var(--color-border) 75%, #6366f1 25%);
  }

  .aip-oauth-copy {
    flex: 1;
    min-width: 200px;
  }

  .aip-oauth-copy strong {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 13px;
    color: var(--color-text-primary);
  }

  .aip-oauth-copy p {
    margin: 3px 0 0;
    font-size: 12px;
    line-height: 1.45;
    color: var(--color-text-secondary);
  }

  .aip-console-box {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    flex-wrap: wrap;
    padding: 10px 12px;
    border-radius: var(--radius-lg);
    background: var(--color-bg-secondary);
    border: 1px solid var(--color-border);
  }

  .aip-saved-key-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    flex-wrap: wrap;
    padding: 8px 10px;
    border-radius: var(--radius-md);
    background: color-mix(in srgb, #16a34a 7%, var(--color-bg-secondary));
    border: 1px solid color-mix(in srgb, #16a34a 24%, var(--color-border));
  }

  .aip-saved-key-actions {
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }

  .aip-badge {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    font-size: 11.5px;
    font-weight: 600;
    padding: 2px 8px;
    border-radius: 999px;
  }

  .aip-badge.is-ok {
    color: #15803d;
    background: color-mix(in srgb, #16a34a 14%, transparent);
  }

  .aip-badge.is-warn {
    color: #b45309;
    background: color-mix(in srgb, #f59e0b 16%, transparent);
  }

  .aip-probe-ok {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
    font-size: 12px;
    font-weight: 500;
    color: #15803d;
  }

  .aip-credits {
    color: var(--color-text-secondary);
    font-weight: 500;
  }

  .aip-field {
    display: flex;
    flex-direction: column;
    gap: 5px;
    font-size: 12px;
    font-weight: 600;
    color: var(--color-text-primary);
  }

  .aip-field-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  .aip-search-wrap {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 3px 8px;
    border-radius: var(--radius-md);
    border: 1px solid var(--color-border);
    background: var(--color-bg-secondary);
    color: var(--color-text-muted);
  }

  .aip-search-input {
    border: none;
    background: transparent;
    color: var(--color-text-primary);
    font-size: 11.5px;
    width: 130px;
    outline: none;
  }

  .aip-inline-input {
    display: flex;
    gap: 6px;
    align-items: stretch;
  }

  .aip-input {
    flex: 1;
    min-width: 0;
    width: 100%;
    padding: 8px 10px;
    border-radius: var(--radius-md);
    border: 1px solid var(--color-border);
    background: var(--color-bg-secondary);
    color: var(--color-text-primary);
    font-size: 12.5px;
    font-family: inherit;
    outline: none;
  }

  .aip-input:focus {
    border-color: var(--color-text-primary);
  }

  .mono {
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: 12px;
  }

  .aip-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    padding: 7px 12px;
    border-radius: var(--radius-md);
    font-size: 12px;
    font-weight: 600;
    cursor: pointer;
    text-decoration: none;
    white-space: nowrap;
    border: 1px solid transparent;
    transition: opacity 140ms ease, background 140ms ease;
  }

  .aip-btn:disabled {
    opacity: 0.55;
    cursor: default;
  }

  .aip-btn-primary {
    background: var(--color-text-primary);
    color: var(--color-bg-primary);
  }

  .aip-btn-primary:hover:not(:disabled) {
    opacity: 0.9;
  }

  .aip-btn-ghost {
    background: var(--color-bg-secondary);
    border-color: var(--color-border);
    color: var(--color-text-primary);
  }

  .aip-btn-ghost:hover:not(:disabled) {
    background: var(--color-bg-tertiary);
  }

  .aip-icon-danger {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 28px;
    height: 28px;
    border-radius: var(--radius-md);
    border: 1px solid var(--color-border);
    background: transparent;
    color: var(--color-danger, #dc2626);
    cursor: pointer;
  }

  .aip-icon-danger:hover {
    background: color-mix(in srgb, #dc2626 10%, transparent);
  }

  .aip-link-btn {
    border: none;
    background: transparent;
    color: var(--color-text-secondary);
    font-size: 12px;
    font-weight: 500;
    text-decoration: underline;
    cursor: pointer;
    padding: 0;
    align-self: flex-start;
  }

  .aip-link-btn:hover {
    color: var(--color-text-primary);
  }

  .aip-ext-link {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    font-size: 11.5px;
    color: var(--color-text-secondary);
    text-decoration: underline;
  }

  .aip-local-head {
    display: flex;
    align-items: center;
    gap: 10px;
    flex-wrap: wrap;
  }

  .aip-hint {
    margin: 0;
    font-size: 11.5px;
    line-height: 1.45;
    color: var(--color-text-secondary);
    flex: 1;
    min-width: 180px;
  }

  .aip-server-list {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .aip-server-card {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 10px 12px;
    border-radius: var(--radius-lg);
    background: var(--color-bg-secondary);
    border: 1px solid var(--color-border);
  }

  .aip-server-card.is-ready {
    border-color: color-mix(in srgb, #16a34a 35%, var(--color-border));
    background: color-mix(in srgb, #16a34a 5%, var(--color-bg-secondary));
  }

  .aip-server-card.is-warn {
    border-color: color-mix(in srgb, #f59e0b 35%, var(--color-border));
  }

  .aip-server-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    flex-wrap: wrap;
  }

  .aip-server-title {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 13px;
    color: var(--color-text-primary);
  }

  .aip-mono-sub {
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: 11.5px;
    color: var(--color-text-muted);
  }

  .aip-server-row {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }

  .aip-cmd-box {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 6px 8px;
    border-radius: var(--radius-md);
    background: var(--color-bg-primary);
    border: 1px solid var(--color-border);
    overflow-x: auto;
  }

  .aip-cmd-box code {
    font-size: 11px;
    color: var(--color-text-primary);
    white-space: nowrap;
  }

  .aip-row-end {
    display: flex;
    justify-content: flex-end;
  }

  .aip-empty-scan {
    margin: 0;
    padding: 10px 12px;
    border-radius: var(--radius-md);
    background: var(--color-bg-secondary);
    font-size: 12px;
    color: var(--color-text-secondary);
  }

  .aip-details {
    border-top: 1px solid var(--color-border);
    padding-top: 8px;
  }

  .aip-details summary {
    cursor: pointer;
    font-size: 12px;
    font-weight: 500;
    color: var(--color-text-secondary);
  }

  .aip-details-body {
    display: flex;
    flex-direction: column;
    gap: 8px;
    margin-top: 8px;
  }

  .aip-presets {
    display: flex;
    flex-wrap: wrap;
    gap: 5px;
  }

  .aip-preset-chip {
    padding: 4px 8px;
    border-radius: var(--radius-md);
    border: 1px solid var(--color-border);
    background: var(--color-bg-secondary);
    color: var(--color-text-secondary);
    font-size: 11.5px;
    cursor: pointer;
  }

  .aip-preset-chip:hover {
    color: var(--color-text-primary);
    background: var(--color-bg-tertiary);
  }

  .aip-actions {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-top: 2px;
  }

  .aip-msg {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    margin: 0;
    font-size: 12px;
    font-weight: 500;
  }

  .aip-msg.is-ok {
    color: #15803d;
  }

  .aip-msg.is-err {
    color: var(--color-danger, #dc2626);
  }

  .aip.is-compact {
    max-height: 460px;
    overflow-y: auto;
    padding-right: 2px;
  }

  :global(.spin) {
    animation: aip-spin 900ms linear infinite;
  }

  @keyframes aip-spin {
    to {
      transform: rotate(360deg);
    }
  }
</style>
