<!--
  LIGHTFRAME - Connecter une IA : un bouton par assistant, sans adresse à recopier quand un lien
  peut le faire, puis la liste des assistants autorisés par ce compte.
-->
<script lang="ts">
  import { enhance } from '$app/forms';
  import { page } from '$app/state';
  import { AppTopbar } from '#lib/components/app/index.js';
  import AiConnectionPanel from '#lib/components/ai/AiConnectionPanel.svelte';
  import { CircleCheck, Check, Copy, ExternalLink, Eye, PenSquare, PlugsConnected, ShieldCheck, Sparkles } from '#lib/components/icons.js';
  import { getLocale } from '#lib/i18n.js';
  import { ASSISTANT_VISIBLE_MS } from '#lib/collab/site-protocol.js';
  import { approvalHeadline } from '#lib/utils/mcp-approval.js';
  import { m } from '#lib/paraglide/messages.js';
  import type { ActionData, PageData } from './$types';

  let { data, form }: { data: PageData; form: ActionData } = $props();

  type AssistantId = 'claude' | 'chatgpt' | 'cursor' | 'claude-code' | 'other';

  let siteId = $derived(page.params.siteId ?? '');
  let selected = $state<AssistantId>('claude');
  let copiedKey = $state<string | null>(null);
  let copyFailed = $state(false);

  /**
   * Nom du connecteur chez l'assistant : un par instance. Une instance dédiée porte le nom de son site ;
   * une instance multi-sites s'appelle LightFrame, et chaque site s'y ouvre à part.
   */
  let connectorName = $derived(data.monoSite && data.siteName ? data.siteName : 'LightFrame');
  /** Identifiant sans espace pour Cursor et Claude Code. */
  let connectorSlug = $derived(data.monoSite && data.siteSlug ? data.siteSlug : 'lightframe');

  // Ouvre la fenêtre « Ajouter un connecteur » de Claude, nom et adresse déjà remplis.
  let claudeLink = $derived(
    `https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=${encodeURIComponent(connectorName)}&connectorUrl=${encodeURIComponent(data.serverUrl)}`
  );
  // Lien d'installation de Cursor : la configuration du serveur, encodée.
  let cursorLink = $derived(
    `cursor://anysphere.cursor-deeplink/mcp/install?name=${encodeURIComponent(connectorSlug)}&config=${encodeURIComponent(btoa(JSON.stringify({ url: data.serverUrl })))}`
  );
  let claudeCodeCommand = $derived(`claude mcp add --transport http ${connectorSlug} ${data.serverUrl}`);

  const ASSISTANTS: Array<{ id: AssistantId; name: string; where: () => string; steps: Array<() => string> }> = [
    { id: 'claude', name: 'Claude', where: m.cai_claude_where, steps: [m.cai_claude_step_1, m.cai_claude_step_2, m.cai_authorize_step] },
    { id: 'chatgpt', name: 'ChatGPT', where: m.cai_chatgpt_where, steps: [m.cai_chatgpt_step_1, m.cai_chatgpt_step_2, m.cai_chatgpt_step_3, m.cai_authorize_step] },
    { id: 'cursor', name: 'Cursor', where: m.cai_cursor_where, steps: [m.cai_cursor_step_1, m.cai_cursor_step_2, m.cai_authorize_step] },
    { id: 'claude-code', name: 'Claude Code', where: m.cai_code_where, steps: [m.cai_code_step_1, m.cai_code_step_2, m.cai_authorize_step] },
    // Tout autre client MCP qui sait se connecter par OAuth (McpHub, par exemple) : l'adresse suffit.
    { id: 'other', name: m.cai_other_name(), where: m.cai_other_where, steps: [m.cai_other_step_1, m.cai_other_step_2, m.cai_authorize_step] }
  ];
  let current = $derived(ASSISTANTS.find((assistant) => assistant.id === selected) ?? ASSISTANTS[0]);

  /**
   * Assistant reconnu d'après une connexion : par l'adresse où il publie ses métadonnées, ou par le
   * nom qu'il a donné en s'enregistrant. Claude Code partage les connecteurs du compte Claude.
   */
  function assistantOf(connection: PageData['connections'][number]): AssistantId | null {
    if (connection.host === 'claude.ai') return 'claude';
    if (connection.host === 'chatgpt.com' || connection.host?.endsWith('.openai.com')) return 'chatgpt';
    if (connection.name?.toLowerCase().includes('cursor')) return 'cursor';
    if (connection.name?.toLowerCase().includes('mcphub')) return 'other';
    return null;
  }
  let connected = $derived(new Set(data.connections.map(assistantOf)));
  /** Connexion de l'assistant affiché : s'il est déjà relié, la page le dit au lieu de proposer de le relier. */
  let currentConnection = $derived(data.connections.find((connection) => assistantOf(connection) === selected) ?? null);

  const dateFormat = new Intl.DateTimeFormat(getLocale(), { dateStyle: 'long' });
  const dateTimeFormat = new Intl.DateTimeFormat(getLocale(), { dateStyle: 'long', timeStyle: 'short' });

  /** Dernière activité d'un assistant sur ce site : en cours, à telle date, ou aucune. */
  function activityText(lastUsedAt: string | null): string {
    if (!lastUsedAt) return m.cai_activity_never();
    if (Date.now() - new Date(lastUsedAt).getTime() < ASSISTANT_VISIBLE_MS) return m.cai_activity_now();
    return m.cai_activity_last({ date: dateTimeFormat.format(new Date(lastUsedAt)) });
  }

  type AutonomyChoice = 'ask' | 'hour' | 'day' | 'always';
  const AUTONOMY_CHOICES: Array<{ value: AutonomyChoice; label: () => string }> = [
    { value: 'ask', label: m.aut_ask },
    { value: 'hour', label: m.aut_hour },
    { value: 'day', label: m.aut_day },
    { value: 'always', label: m.aut_always }
  ];
  /** Position affichée : une période en cours n'est ni « 1 heure » ni « 24 heures », elle se lit dans la phrase d'état. */
  let savedChoice = $derived<AutonomyChoice | null>(data.autonomy.mode === 'ask' ? 'ask' : data.autonomy.until === null ? 'always' : null);
  let picked = $state<AutonomyChoice | null>(null);
  let choice = $derived(picked ?? savedChoice);

  const NOTE_KIND_LABELS = {
    decision: m.nbk_kind_decision,
    done: m.nbk_kind_done,
    todo: m.nbk_kind_todo,
    question: m.nbk_kind_question
  } as const;
  /** Effacer tout le carnet se confirme en deux temps. */
  let confirmingErase = $state(false);

  let totalMonthlyTokens = $derived(
    data.aiUsage.inputTokens +
      data.aiUsage.outputTokens +
      (data.aiUsage.cacheReadTokens ?? 0) +
      (data.aiUsage.cacheWriteTokens ?? 0)
  );
  const numberFormat = new Intl.NumberFormat(getLocale());

  async function copy(key: string, value: string) {
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      // Presse-papiers refusé par le navigateur : le texte reste affiché en dessous, à copier à la main.
      copyFailed = true;
      return;
    }
    copyFailed = false;
    copiedKey = key;
    setTimeout(() => {
      if (copiedKey === key) copiedKey = null;
    }, 2000);
  }
</script>

<svelte:head>
  <title>{m.nav_connect_ai()} | Lightframe</title>
</svelte:head>

<AppTopbar title={m.nav_connect_ai()} description={m.cai_description()} {siteId} siteSlug={data.siteSlug} monoSite={data.monoSite} />

{#snippet siteAccessForm(clientId: string, hasSite: boolean)}
  <form method="POST" action={hasSite ? '?/revokeSite' : '?/grantSite'} use:enhance>
    <input type="hidden" name="clientId" value={clientId} />
    <button type="submit" class="btn {hasSite ? 'btn-secondary' : 'btn-primary'}">{hasSite ? m.cai_site_revoke() : m.cai_site_grant()}</button>
  </form>
{/snippet}

{#snippet copyButton(key: string, value: string, label: string)}
  <button type="button" class="btn btn-secondary" onclick={() => copy(key, value)}>
    {#if copiedKey === key}<Check size={16} /> {m.cai_copied()}{:else}<Copy size={16} /> {label}{/if}
  </button>
{/snippet}

<div class="connect-page">
  {#if !data.available}
    <p class="notice" role="status">{m.cai_unavailable()}</p>
  {:else}
    {#if data.approvals.length}
      <section class="card" aria-labelledby="cai-approvals-title">
        <h2 id="cai-approvals-title" class="card-title"><ShieldCheck size={18} weight="duotone" /> {m.apv_pending_title()}</h2>
        <ul class="connections">
          {#each data.approvals as approval (approval.id)}
            <li>
              <span class="connection-name">{approvalHeadline(approval.details)}</span>
              <a class="btn btn-primary" href={`${page.url.pathname.replace(/\/$/, '')}/approve/${approval.id}`}>{m.apv_open()}</a>
            </li>
          {/each}
        </ul>
      </section>
    {/if}

    <section class="card" aria-labelledby="cai-connect-title">
      <h2 id="cai-connect-title" class="card-title"><PlugsConnected size={18} weight="duotone" /> {m.cai_connect_title()}</h2>
      <p class="card-text">{m.cai_connect_text()}</p>

      <div class="tabs" role="group" aria-label={m.cai_tabs_label()}>
        {#each ASSISTANTS as assistant (assistant.id)}
          <button
            type="button"
            class="tab"
            class:active={selected === assistant.id}
            aria-pressed={selected === assistant.id}
            onclick={() => (selected = assistant.id)}
          >
            {#if connected.has(assistant.id)}<span class="dot" aria-hidden="true"></span><span class="sr-only">{m.cai_connected_label()}</span>{/if}
            {assistant.name}
            {#if assistant.id === 'claude'}<span class="badge">{m.cai_recommended()}</span>{/if}
          </button>
        {/each}
      </div>

      <div class="panel" aria-live="polite">
        {#if currentConnection}
          <div class="connected-state" class:closed={!currentConnection.hasSite}>
            <CircleCheck size={22} weight="fill" aria-hidden="true" />
            <div>
              {#if currentConnection.hasSite}
                <p class="connected-title">{m.cai_site_open_title({ assistant: current.name })}</p>
                <p class="connected-text">{m.cai_site_open_text({ assistant: current.name })}</p>
              {:else}
                <p class="connected-title">{m.cai_site_closed_title({ assistant: current.name })}</p>
                <p class="connected-text">{m.cai_site_closed_text()}</p>
              {/if}
              {@render siteAccessForm(currentConnection.clientId, currentConnection.hasSite)}
            </div>
          </div>
        {:else}
        <p class="where">{current.where()}</p>
        <ol class="steps">
          {#each current.steps as step, index (index)}
            <li>{step()}</li>
          {/each}
        </ol>

        {#if copyFailed}<p class="copy-error" role="alert">{m.cai_copy_failed()}</p>{/if}
        <div class="actions">
          {#if selected === 'claude'}
            <a class="btn btn-primary" href={claudeLink} target="_blank" rel="noopener">{m.cai_claude_button()} <ExternalLink size={16} /></a>
          {:else if selected === 'cursor'}
            <a class="btn btn-primary" href={cursorLink}>{m.cai_cursor_button()} <ExternalLink size={16} /></a>
          {:else if selected === 'chatgpt'}
            <a class="btn btn-primary" href="https://chatgpt.com/#settings/Connectors" target="_blank" rel="noopener">{m.cai_chatgpt_button()} <ExternalLink size={16} /></a>
            {@render copyButton('url', data.serverUrl, m.cai_copy_address())}
          {:else if selected === 'other'}
            {@render copyButton('url', data.serverUrl, m.cai_copy_address())}
            {@render copyButton('ask', m.cai_other_prompt({ url: data.serverUrl }), m.cai_other_copy_prompt())}
          {:else}
            {@render copyButton('command', claudeCodeCommand, m.cai_copy_command())}
          {/if}
        </div>

        {#if selected === 'claude-code'}
          <p class="code mono">{claudeCodeCommand}</p>
        {:else if selected === 'chatgpt' || selected === 'other'}
          <p class="code mono">{data.serverUrl}</p>
        {/if}
        {/if}
      </div>
    </section>

    <section class="card" aria-labelledby="cai-rights-title">
      <h2 id="cai-rights-title" class="card-title">{m.cai_rights_title()}</h2>
      <ul class="rights">
        <li><Eye size={18} aria-hidden="true" /> <span>{m.oauth_can_read()}</span></li>
        <li><PenSquare size={18} aria-hidden="true" /> <span>{m.oauth_can_write()}</span></li>
        <li><ShieldCheck size={18} aria-hidden="true" /> <span>{m.cai_rights_role()}</span></li>
      </ul>
    </section>

    <section class="card" aria-labelledby="aut-title">
      <h2 id="aut-title" class="card-title">{m.aut_title()}</h2>
      <p class="card-text">{m.aut_text()}</p>
      {#if data.autonomy.mode === 'free'}
        <p class="autonomy-state" role="status">
          {data.autonomy.until === null ? m.aut_forever() : m.aut_until({ date: dateTimeFormat.format(new Date(data.autonomy.until)) })}
        </p>
      {/if}
      <form
        method="POST"
        action="?/autonomy"
        use:enhance={() =>
          async ({ update }) => {
            // Le formulaire n'est pas remis à zéro : la position choisie reste cochée.
            await update({ reset: false });
            // Après un échec, le choix reste en attente : rien ne laisse croire qu'il est enregistré.
            if (page.form && 'autonomySaved' in page.form) picked = null;
          }}
      >
        <fieldset class="choices">
          <legend class="sr-only">{m.aut_title()}</legend>
          {#each AUTONOMY_CHOICES as option (option.value)}
            <label class="choice">
              <input type="radio" name="choice" value={option.value} checked={choice === option.value} onchange={() => (picked = option.value)} />
              <span>{option.label()}</span>
            </label>
          {/each}
        </fieldset>
        {#if choice !== null && choice !== 'ask'}<p class="autonomy-warning">{m.aut_warning()}</p>{/if}
        <div class="actions">
          <button type="submit" class="btn btn-primary" disabled={picked === null}>{m.aut_save()}</button>
          {#if form && 'autonomySaved' in form && picked === null}<span class="saved" role="status"><Check size={16} aria-hidden="true" /> {m.aut_saved()}</span>{/if}
          {#if form && 'message' in form}<span class="copy-error" role="alert">{form.message}</span>{/if}
        </div>
      </form>
    </section>

    <section class="card" aria-labelledby="prv-title">
      <h2 id="prv-title" class="card-title">{m.prv_title()}</h2>
      <p class="card-text">{m.prv_text()}</p>
      <p class="card-text" role="status">
        {#if form && 'previewsRevoked' in form}
          <span class="saved"><Check size={16} aria-hidden="true" /> {m.prv_revoked()}</span>
        {:else if data.previewsRevokedAt !== null}
          {m.prv_last({ date: dateTimeFormat.format(new Date(data.previewsRevokedAt)) })}
        {:else}
          {m.prv_never()}
        {/if}
      </p>
      {#if data.canRevokePreviews}
        <form
          method="POST"
          action="?/revokePreviews"
          use:enhance={({ cancel }) => {
            if (!confirm(m.prv_confirm())) cancel();
          }}
        >
          <div class="actions">
            <button type="submit" class="btn btn-ghost">{m.prv_revoke()}</button>
            {#if form && 'previewsError' in form}<span class="copy-error" role="alert">{form.previewsError}</span>{/if}
          </div>
        </form>
      {/if}
    </section>

    <section class="card" aria-labelledby="brf-title">
      <h2 id="brf-title" class="card-title">{m.brf_title()}</h2>
      <p class="card-text">{m.brf_text()}</p>
      {#if data.canEditBrief}
        <form method="POST" action="?/brief" use:enhance={() => async ({ update }) => update({ reset: false })}>
          <label class="sr-only" for="brf-field">{m.brf_label()}</label>
          <textarea id="brf-field" name="brief" class="brief" rows="7" maxlength={data.briefMax} placeholder={m.brf_placeholder()}>{data.brief}</textarea>
          <div class="actions">
            <button type="submit" class="btn btn-primary">{m.common_save()}</button>
            {#if form && 'briefSaved' in form}<span class="saved" role="status"><Check size={16} aria-hidden="true" /> {m.brf_saved()}</span>{/if}
            {#if form && 'briefError' in form}<span class="copy-error" role="alert">{form.briefError}</span>{/if}
          </div>
        </form>
      {:else}
        {#if data.brief}
          <p class="brief-read">{data.brief}</p>
        {:else}
          <p class="card-text">{m.brf_empty()}</p>
        {/if}
        <p class="card-text">{m.brf_readonly()}</p>
      {/if}
    </section>

    <section class="card" aria-labelledby="nbk-title">
      <h2 id="nbk-title" class="card-title">{m.nbk_title()}</h2>
      <p class="card-text">{m.nbk_text()}</p>
      {#if data.notes.length === 0}
        <p class="card-text">{m.nbk_empty()}</p>
      {:else}
        <ul class="notes" aria-label={m.nbk_list_label()}>
          {#each data.notes as note (note.id)}
            <li class={{ closed: note.closedAt !== null }}>
              <div class="note-main">
                <span class="note-meta">
                  <span class="note-kind">{NOTE_KIND_LABELS[note.kind]()}</span>
                  {dateTimeFormat.format(new Date(note.createdAt))}{#if note.closedAt !== null} · {m.nbk_closed()}{/if}
                </span>
                <span class="note-body">{note.body}</span>
              </div>
              {#if data.canEraseNotes}
                <form method="POST" action="?/eraseNotes" use:enhance>
                  <input type="hidden" name="noteId" value={note.id} />
                  <button type="submit" class="btn btn-secondary">{m.common_delete()}</button>
                </form>
              {/if}
            </li>
          {/each}
        </ul>
        {#if data.canEraseNotes}
          <form
            method="POST"
            action="?/eraseNotes"
            class="actions"
            use:enhance={() =>
              async ({ update }) => {
                await update();
                confirmingErase = false;
              }}
          >
            {#if confirmingErase}
              <button type="submit" class="btn btn-primary">{m.nbk_clear_confirm()}</button>
              <button type="button" class="btn btn-secondary" onclick={() => (confirmingErase = false)}>{m.common_cancel()}</button>
            {:else}
              <button type="button" class="btn btn-secondary" onclick={() => (confirmingErase = true)}>{m.nbk_clear()}</button>
            {/if}
          </form>
        {/if}
        {#if form && 'notesError' in form}<p class="copy-error" role="alert">{form.notesError}</p>{/if}
      {/if}
    </section>

    <section class="card" aria-labelledby="cai-list-title">
      <h2 id="cai-list-title" class="card-title">{m.cai_list_title()}</h2>
      <p class="card-text">{m.cai_list_text()}</p>
      {#if data.connections.length === 0}
        <p class="card-text">{m.cai_list_empty()}</p>
      {:else}
        <ul class="connections">
          {#each data.connections as connection (connection.clientId)}
            <li>
              <div class="connection-main">
                <span class="connection-name">{connection.name ?? m.oauth_unknown_client()}</span>
                <span class="connection-meta">
                  {connection.host ? `${connection.host} · ` : ''}{m.cai_connected_on({ date: dateFormat.format(new Date(connection.connectedAt)) })} · {connection.hasSite ? m.cai_site_open_badge() : m.cai_site_closed_badge()}
                </span>
              </div>
              {@render siteAccessForm(connection.clientId, connection.hasSite)}
              <form method="POST" action="?/disconnect" use:enhance>
                <input type="hidden" name="clientId" value={connection.clientId} />
                <button type="submit" class="btn btn-secondary">{m.cai_disconnect()}</button>
              </form>
            </li>
          {/each}
        </ul>
      {/if}
    </section>

    {#if data.siteAccess.some((access) => !access.mine)}
      <section class="card" aria-labelledby="cai-grants-title">
        <h2 id="cai-grants-title" class="card-title">{m.cai_grants_title()}</h2>
        <p class="card-text">{m.cai_grants_text()}</p>
        <ul class="connections">
          {#each data.siteAccess as access (`${access.userId}:${access.clientId}`)}
            <li>
              <div class="connection-main">
                <span class="connection-name">{access.assistantName ?? m.oauth_unknown_client()}</span>
                <span class="connection-meta">
                  {access.email
                    ? m.cai_grant_meta({ email: access.email, date: dateFormat.format(new Date(access.grantedAt)) })
                    : m.cai_connected_on({ date: dateFormat.format(new Date(access.grantedAt)) })}
                </span>
                <span class="connection-meta">{activityText(access.lastUsedAt)}</span>
              </div>
              <form method="POST" action="?/revokeSite" use:enhance>
                <input type="hidden" name="clientId" value={access.clientId} />
                <input type="hidden" name="userId" value={access.userId} />
                <button type="submit" class="btn btn-secondary">{m.cai_site_revoke()}</button>
              </form>
            </li>
          {/each}
        </ul>
      </section>
    {/if}
  {/if}

  <section id="builder-ai" class="card" aria-labelledby="aichat-settings-title">
    <h2 id="aichat-settings-title" class="card-title"><Sparkles size={18} weight="duotone" /> {m.aichat_set_title()}</h2>
    <p class="card-text">{m.aichat_set_intro()}</p>

    <p class="ai-usage-line">
      {m.aichat_set_usage({
        calls: numberFormat.format(data.aiUsage.calls),
        tokens: numberFormat.format(totalMonthlyTokens)
      })}
      {#if data.aiUsage.estimatedCostUsd > 0}
        <span>· ~${data.aiUsage.estimatedCostUsd.toFixed(4)}</span>
      {/if}
    </p>

    <AiConnectionPanel
      {siteId}
      canConfigure={data.canEditAiSettings}
      initialSettings={data.aiSettings}
    />
  </section>
</div>

<style>
  .connect-page {
    display: flex;
    flex-direction: column;
    gap: 24px;
    padding: 32px 24px;
    max-width: 820px;
  }

  .card {
    padding: 24px;
    border-radius: var(--radius-2xl);
    background: var(--glass-bg);
    border: 1px solid var(--glass-border);
    box-shadow: inset 0 1px 0 var(--glass-highlight);
  }

  .card-title {
    display: flex;
    align-items: center;
    gap: 8px;
    margin: 0 0 8px;
    font-size: 17px;
    color: var(--color-text-primary);
  }

  .card-text,
  .where {
    margin: 0 0 16px;
    font-size: 14px;
    line-height: 1.6;
    color: var(--color-text-secondary);
  }

  .notice {
    margin: 0;
    padding: 14px 18px;
    border-radius: 12px;
    border: 1px solid var(--color-border);
    background: var(--color-info-bg);
    font-size: 14px;
    color: var(--color-text-primary);
  }

  .tabs {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin-bottom: 16px;
  }

  .tab {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    min-height: 44px;
    padding: 0 16px;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-full);
    background: transparent;
    font: inherit;
    font-size: 14px;
    font-weight: 600;
    color: var(--color-text-secondary);
    cursor: pointer;
    transition: background var(--transition-fast), color var(--transition-fast);
  }

  .tab:hover {
    background: var(--color-bg-tertiary);
    color: var(--color-text-primary);
  }

  .tab.active {
    border-color: var(--color-text-primary);
    background: var(--color-text-primary);
    color: var(--color-bg-primary);
  }

  .dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--color-success);
  }

  .choices {
    display: flex;
    flex-direction: column;
    gap: 4px;
    margin: 0 0 16px;
    padding: 0;
    border: none;
  }

  .choice {
    display: flex;
    align-items: center;
    gap: 10px;
    min-height: 44px;
    font-size: 14px;
    color: var(--color-text-primary);
    cursor: pointer;
  }

  .choice input {
    width: 18px;
    height: 18px;
    flex-shrink: 0;
    accent-color: var(--color-text-primary);
  }

  .autonomy-state {
    margin: 0 0 16px;
    padding: 12px 16px;
    border-radius: 12px;
    border: 1px solid var(--color-border);
    background: var(--color-bg-tertiary);
    font-size: 14px;
    font-weight: 600;
    color: var(--color-text-primary);
  }

  .autonomy-warning {
    margin: 0 0 16px;
    font-size: 13.5px;
    line-height: 1.6;
    color: var(--color-text-secondary);
  }

  .btn:disabled {
    opacity: 0.5;
    cursor: default;
  }

  .brief {
    width: 100%;
    margin-bottom: 16px;
    padding: 12px 14px;
    border: 1px solid var(--color-border);
    border-radius: 12px;
    background: var(--color-bg-primary);
    color: var(--color-text-primary);
    font: inherit;
    font-size: 14px;
    line-height: 1.6;
    resize: vertical;
    transition: border-color var(--transition-fast);
  }

  .brief:focus-visible {
    outline: none;
    border-color: var(--color-text-secondary);
  }

  .brief-read {
    margin: 0 0 12px;
    padding: 12px 14px;
    border: 1px solid var(--color-border);
    border-radius: 12px;
    font-size: 14px;
    line-height: 1.6;
    white-space: pre-line;
    overflow-wrap: anywhere;
    color: var(--color-text-primary);
  }

  .notes {
    display: flex;
    flex-direction: column;
    gap: 8px;
    margin: 0 0 16px;
    padding: 0;
    list-style: none;
  }

  .notes li {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 12px 14px;
    border: 1px solid var(--color-border);
    border-radius: 12px;
  }

  .notes li.closed {
    opacity: 0.6;
  }

  .note-main {
    display: flex;
    flex-direction: column;
    gap: 4px;
    min-width: 0;
  }

  .note-meta {
    font-size: 12px;
    color: var(--color-text-muted);
  }

  .note-kind {
    margin-right: 6px;
    font-weight: 600;
    color: var(--color-text-secondary);
  }

  .note-body {
    font-size: 14px;
    line-height: 1.5;
    overflow-wrap: anywhere;
    color: var(--color-text-primary);
  }

  .saved {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 14px;
    color: var(--color-text-secondary);
  }

  .connected-state {
    display: flex;
    align-items: flex-start;
    gap: 12px;
    padding: 16px 18px;
    border-radius: var(--radius-lg);
    border: 1px solid var(--color-border);
    background: var(--color-bg-tertiary);
  }

  .connected-state :global(svg) {
    flex-shrink: 0;
    margin-top: 1px;
    color: var(--color-success);
  }

  .connected-state.closed :global(svg) {
    color: var(--color-text-muted);
  }

  .connected-state form {
    margin-top: 12px;
  }

  .connected-title {
    margin: 0 0 2px;
    font-size: 14.5px;
    font-weight: 600;
    color: var(--color-text-primary);
  }

  .connected-text {
    margin: 0;
    font-size: 14px;
    line-height: 1.6;
    color: var(--color-text-secondary);
  }

  .badge {
    padding: 2px 8px;
    border-radius: var(--radius-full);
    background: var(--color-info-bg);
    font-size: 11.5px;
    color: var(--color-text-primary);
  }

  .tab.active .badge {
    background: color-mix(in srgb, var(--color-bg-primary) 22%, transparent);
    color: var(--color-bg-primary);
  }

  .steps {
    display: flex;
    flex-direction: column;
    gap: 8px;
    margin: 0 0 20px;
    padding-left: 22px;
    list-style: decimal;
    font-size: 14px;
    line-height: 1.6;
    color: var(--color-text-primary);
  }

  .copy-error {
    margin: 0 0 12px;
    font-size: 14px;
    color: var(--color-error);
  }

  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
  }

  .btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    min-height: 44px;
    padding: 0 18px;
    border-radius: var(--radius-full);
    font: inherit;
    font-size: 14px;
    font-weight: 600;
    text-decoration: none;
    cursor: pointer;
    transition: opacity var(--transition-fast), background var(--transition-fast);
  }

  .btn-primary {
    border: none;
    background: var(--color-text-primary);
    color: var(--color-bg-primary);
  }

  .btn-primary:hover {
    opacity: 0.88;
  }

  .btn-secondary {
    border: 1px solid var(--color-border);
    background: transparent;
    color: var(--color-text-primary);
  }

  .btn-secondary:hover {
    background: var(--color-bg-tertiary);
  }

  .code {
    margin: 16px 0 0;
    padding: 12px 14px;
    border-radius: var(--radius-md);
    background: var(--color-bg-secondary);
    color: var(--color-text-primary);
    overflow-wrap: anywhere;
  }

  .mono {
    font-family: ui-monospace, monospace;
    font-size: 12.5px;
  }

  .rights {
    display: flex;
    flex-direction: column;
    gap: 12px;
    margin: 8px 0 0;
    padding: 0;
    list-style: none;
  }

  .rights li {
    display: flex;
    align-items: flex-start;
    gap: 12px;
    font-size: 14px;
    line-height: 1.5;
    color: var(--color-text-primary);
  }

  .rights li :global(svg) {
    flex-shrink: 0;
    margin-top: 1px;
    color: var(--color-text-secondary);
  }

  .connections {
    display: flex;
    flex-direction: column;
    margin: 8px 0 0;
    padding: 0;
    list-style: none;
  }

  .connections li {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 14px 0;
    border-bottom: 1px solid var(--color-border);
  }

  .connections li:last-child {
    border-bottom: none;
    padding-bottom: 0;
  }

  .connection-main {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }

  .connection-name {
    font-size: 14px;
    font-weight: 600;
    color: var(--color-text-primary);
  }

  .connection-meta {
    font-size: 12.5px;
    color: var(--color-text-secondary);
    overflow-wrap: anywhere;
  }

  .sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }

  .ai-usage-line {
    margin: 0 0 16px;
    font-size: 13px;
    color: var(--color-text-secondary);
  }

  @media (max-width: 640px) {
    .connect-page {
      padding: 16px;
    }

    .card {
      padding: 20px;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .tab,
    .btn {
      transition: none;
    }
  }
</style>
