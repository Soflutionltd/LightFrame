<!--
  LIGHTFRAME - Ensemble : qui a l'administration du site ouverte, sur quel écran, quels assistants IA
  viennent d'agir, et les messages courts entre membres. Un bouton en bas de l'écran, un panneau.
-->
<script lang="ts">
  import { afterNavigate, goto } from '$app/navigation';
  import { page } from '$app/state';
  import { tick } from 'svelte';
  import { initials, peerHex } from '#lib/collab/presence.js';
  import { SitePresence, visibleAssistants } from '#lib/collab/site-presence.svelte.js';
  import type { AssistantPresence, PresencePerson } from '#lib/collab/site-protocol.js';
  import { MAX_MESSAGE_BODY, isJoinablePath, needsFullNavigation, sharedPath } from '#lib/collab/site-protocol.js';
  import { Ban, MessageSquare, Sparkles, Users, X } from '#lib/components/icons.js';
  import { getLocale } from '#lib/i18n.js';
  import { m } from '#lib/paraglide/messages.js';
  import { ui } from '#lib/stores/ui.svelte.js';
  import { roleAtLeast, type SiteRole } from '#lib/utils/site-roles.js';

  let {
    siteId,
    basePath,
    siteRole,
    linkedPaths = [],
    placement = 'floating'
  }: {
    siteId: string;
    /** Adresse de l'administration du site (`/app/sites/<id>`, ou `/admin` sur une instance à un site). */
    basePath: string;
    siteRole: SiteRole | null;
    /** Préfixes d'écrans reliés servis par un autre Worker : rejoints par chargement complet. */
    linkedPaths?: string[];
    /** `floating` en bas à droite hors éditeur, `toolbar` intégré à la barre du haut dans le constructeur. */
    placement?: 'floating' | 'toolbar';
  } = $props();

  const SHOWN = 3;

  let presence = $state<SitePresence | null>(null);
  let open = $state(false);
  let draft = $state('');
  let now = $state(Date.now());
  let input = $state<HTMLTextAreaElement | null>(null);
  let list = $state<HTMLOListElement | null>(null);
  let cutting = $state<string | null>(null);

  $effect(() => {
    const current = new SitePresence(siteId);
    presence = current;
    void current.start();
    const clock = setInterval(() => (now = Date.now()), 15_000);
    return () => {
      clearInterval(clock);
      current.stop();
      presence = null;
    };
  });

  function reportScreen() {
    const path = sharedPath(page.url);
    // Le titre de l'onglet est posé après le rendu de l'écran ; le nom du produit qui le suit n'apprend rien.
    void tick().then(() => presence?.where(path, document.title.replace(/\s+\|[^|]*$/, '')));
  }

  afterNavigate(reportScreen);
  $effect(() => {
    if (presence?.mode === 'live' || presence?.mode === 'delayed') reportScreen();
  });

  $effect(() => {
    presence?.setPanelOpen(open);
  });

  // Une mention reçue s'annonce, panneau fermé comme ouvert.
  $effect(() => {
    const mention = presence?.mention;
    if (mention) ui.showToast('info', m.presence_mentioned({ name: mention.name, body: mention.body }), 8000);
  });

  $effect(() => {
    const error = presence?.sendError;
    if (error) {
      const text = { rate: m.presence_err_rate, invalid: m.presence_err_invalid, unavailable: m.presence_err_unavailable }[error];
      ui.showToast('error', text());
    }
  });

  // Le dernier message reste visible.
  $effect(() => {
    void presence?.messages.length;
    if (open && list) void tick().then(() => list?.lastElementChild?.scrollIntoView({ block: 'end' }));
  });

  /** Les autres personnes, une ligne par compte : l'onglet actif de préférence. */
  let others = $derived.by(() => {
    if (!presence) return [];
    const byUser = new Map<string, PresencePerson[]>();
    for (const person of presence.people) {
      if (person.userId === presence.you) continue;
      byUser.set(person.userId, [...(byUser.get(person.userId) ?? []), person]);
    }
    return [...byUser.values()].map((tabs) => {
      const active = tabs.find((tab) => !tab.idle) ?? tabs[0];
      return { ...active, idle: tabs.every((tab) => tab.idle), tabs: tabs.length };
    });
  });

  let assistants = $derived(presence ? visibleAssistants(presence.assistants, now) : []);
  let unread = $derived(presence?.unread ?? 0);
  let mode = $derived(presence?.mode ?? 'loading');

  /** Membres proposés quand le message se termine par `@début`. */
  let suggestions = $derived.by(() => {
    const match = /(?:^|\s)@([^@\s]*)$/.exec(draft);
    if (!match || !presence) return [];
    const start = match[1].toLocaleLowerCase();
    return presence.members.filter((member) => member.userId !== presence?.you && member.name.toLocaleLowerCase().startsWith(start)).slice(0, 5);
  });

  function mention(name: string) {
    draft = draft.replace(/@([^@\s]*)$/, `@${name} `);
    input?.focus();
  }

  function screenLabel(person: Pick<PresencePerson, 'label'>): string {
    return person.label || m.presence_screen_unknown();
  }

  function actionLabel(assistant: AssistantPresence): string {
    if (assistant.pageTitle) {
      const page = assistant.pageTitle;
      if (assistant.action === 'read') return m.presence_action_read_page({ page });
      if (assistant.action === 'publish') return m.presence_action_publish_page({ page });
      return m.presence_action_edit_page({ page });
    }
    if (assistant.action === 'read') return m.presence_action_read();
    if (assistant.action === 'publish') return m.presence_action_publish();
    return m.presence_action_edit();
  }

  function ago(at: string): string {
    // Une horloge en avance sur celle du serveur ne fait pas parler au futur.
    const seconds = Math.min(0, Math.round((new Date(at).getTime() - now) / 1000));
    const format = new Intl.RelativeTimeFormat(getLocale(), { numeric: 'auto' });
    return Math.abs(seconds) < 60 ? format.format(seconds, 'second') : format.format(Math.round(seconds / 60), 'minute');
  }

  function canCut(assistant: AssistantPresence): boolean {
    return assistant.ownerId === presence?.you || (siteRole !== null && roleAtLeast(siteRole, 'admin'));
  }

  async function cut(assistant: AssistantPresence) {
    const name = m.presence_assistant_of({ name: assistant.name, owner: assistant.ownerName });
    if (!confirm(m.presence_cut_confirm({ name }))) return;
    cutting = `${assistant.ownerId}:${assistant.clientId}`;
    const form = new FormData();
    form.set('clientId', assistant.clientId);
    form.set('userId', assistant.ownerId);
    const response = await fetch(`${basePath}/connect?/revokeSite`, {
      method: 'POST',
      headers: { 'x-sveltekit-action': 'true' },
      body: form
    });
    cutting = null;
    const outcome = response.ok ? ((await response.json()) as { type?: string }).type : 'error';
    if (outcome !== 'success') {
      ui.showToast('error', m.presence_cut_failed());
      return;
    }
    if (presence) presence.assistants = presence.assistants.filter((known) => known !== assistant);
    ui.showToast('success', m.presence_cut_done());
  }

  function send(event: SubmitEvent) {
    event.preventDefault();
    if (presence?.say(draft)) draft = '';
  }

  function onDraftKey(event: KeyboardEvent) {
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      if (presence?.say(draft)) draft = '';
    }
  }

  function join(person: PresencePerson) {
    if (!isJoinablePath(person.path, siteId)) return;
    open = false;
    if (needsFullNavigation(person.path, siteId, linkedPaths)) {
      window.location.assign(person.path);
      return;
    }
    void goto(person.path);
  }
</script>

<svelte:window onkeydown={(event) => event.key === 'Escape' && open && (open = false)} />

{#if mode !== 'off'}
  <div class="dock" class:in-toolbar={placement === 'toolbar'}>
    {#if open}
      <section class="panel" id="presence-panel" aria-label={m.presence_title()}>
        <header class="panel-head">
          <h2>{m.presence_title()}</h2>
          <button type="button" class="icon-btn" aria-label={m.presence_close()} onclick={() => (open = false)}>
            <X size={18} aria-hidden="true" />
          </button>
        </header>

        {#if mode === 'delayed'}
          <p class="mode">{m.presence_mode_delayed()}</p>
        {/if}

        <h3>{m.presence_people()}</h3>
        {#if others.length === 0}
          <p class="empty">{m.presence_alone()}</p>
        {:else}
          <ul class="rows">
            {#each others as person (person.userId)}
              <li class="row">
                <span class="avatar" style="--peer-color: {peerHex(person)};" aria-hidden="true">{initials(person.name)}</span>
                <span class="who">
                  <span class="name">{person.name}</span>
                  <span class="where">
                    {screenLabel(person)}{#if person.idle}<span class="idle"> · {m.presence_idle()}</span>{/if}
                  </span>
                </span>
                {#if isJoinablePath(person.path, siteId)}
                  <button type="button" class="small-btn" aria-label={m.presence_join_label({ name: person.name })} onclick={() => join(person)}>
                    {m.presence_join()}
                  </button>
                {/if}
              </li>
            {/each}
          </ul>
        {/if}

        <h3>{m.presence_assistants()}</h3>
        {#if assistants.length === 0}
          <p class="empty">{m.presence_no_assistants()}</p>
        {:else}
          <ul class="rows">
            {#each assistants as assistant (`${assistant.ownerId}:${assistant.clientId}`)}
              {@const name = m.presence_assistant_of({ name: assistant.name, owner: assistant.ownerName })}
              <li class="row">
                <span class="avatar assistant" aria-hidden="true"><Sparkles size={14} /></span>
                <span class="who">
                  <span class="name">{name}</span>
                  <span class="where">{actionLabel(assistant)} · {ago(assistant.at)}</span>
                </span>
                {#if canCut(assistant)}
                  <button
                    type="button"
                    class="small-btn danger"
                    aria-label={m.presence_cut_label({ name })}
                    disabled={cutting === `${assistant.ownerId}:${assistant.clientId}`}
                    onclick={() => cut(assistant)}
                  >
                    <Ban size={14} aria-hidden="true" />
                    {m.presence_cut()}
                  </button>
                {/if}
              </li>
            {/each}
          </ul>
        {/if}

        <h3>{m.presence_messages()}</h3>
        {#if (presence?.messages.length ?? 0) === 0}
          <p class="empty">{m.presence_no_messages()}</p>
        {:else}
          <ol class="messages" bind:this={list}>
            {#each presence?.messages ?? [] as message (message.id)}
              <li class:mine={message.userId === presence?.you} class:for-me={message.mentions.includes(presence?.you ?? '')}>
                <span class="meta"><strong>{message.name}</strong> · {ago(message.at)}</span>
                <span class="body">{message.body}</span>
              </li>
            {/each}
          </ol>
        {/if}

        <form class="say" onsubmit={send}>
          {#if suggestions.length > 0}
            <ul class="suggestions" aria-label={m.presence_mention_list()}>
              {#each suggestions as member (member.userId)}
                <li><button type="button" onclick={() => mention(member.name)}>@{member.name}</button></li>
              {/each}
            </ul>
          {/if}
          <label class="sr-only" for="presence-draft">{m.presence_message_label()}</label>
          <textarea
            id="presence-draft"
            rows="2"
            maxlength={MAX_MESSAGE_BODY}
            placeholder={m.presence_placeholder()}
            bind:value={draft}
            bind:this={input}
            onkeydown={onDraftKey}
          ></textarea>
          <button type="submit" class="send-btn" disabled={!draft.trim()}>{m.presence_send()}</button>
        </form>
      </section>
    {/if}

    <button
      type="button"
      class="toggle"
      aria-expanded={open}
      aria-controls="presence-panel"
      aria-label={unread > 0 ? m.presence_open_unread({ count: unread }) : m.presence_open()}
      title={m.presence_title()}
      onclick={() => (open = !open)}
    >
      {#if others.length === 0 && assistants.length === 0}
        <Users size={18} aria-hidden="true" />
      {:else}
        <span class="stack" aria-hidden="true">
          {#each others.slice(0, SHOWN) as person (person.userId)}
            <span class="avatar" class:faded={person.idle} style="--peer-color: {peerHex(person)};">{initials(person.name)}</span>
          {/each}
          {#if others.length > SHOWN}
            <span class="avatar more">+{others.length - SHOWN}</span>
          {/if}
          {#if assistants.length > 0}
            <span class="avatar assistant"><Sparkles size={14} /></span>
          {/if}
        </span>
      {/if}
      {#if (presence?.messages.length ?? 0) > 0 && others.length === 0}
        <MessageSquare size={16} aria-hidden="true" />
      {/if}
      {#if unread > 0}
        <span class="badge" aria-hidden="true">{unread}</span>
      {/if}
    </button>
  </div>
{/if}

<style>
  .dock {
    position: fixed;
    right: 20px;
    bottom: 20px;
    z-index: 60;
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    gap: 12px;
  }

  .dock.in-toolbar {
    position: relative;
    right: auto;
    bottom: auto;
    z-index: 120;
    align-items: flex-end;
    gap: 0;
  }

  .dock.in-toolbar .toggle {
    min-width: 36px;
    min-height: 36px;
    height: 36px;
    padding: 0 9px;
    border-radius: var(--radius-md);
    background: transparent;
    border: 1px solid var(--color-border);
    box-shadow: none;
  }

  .dock.in-toolbar .toggle:hover {
    background: var(--color-bg-secondary);
    color: var(--color-text-primary);
  }

  .dock.in-toolbar .panel {
    position: absolute;
    top: calc(100% + 10px);
    right: 0;
    z-index: 140;
  }

  .toggle {
    position: relative;
    display: inline-flex;
    align-items: center;
    gap: 8px;
    min-width: 44px;
    min-height: 44px;
    padding: 6px 12px;
    border: 1px solid var(--glass-border);
    border-radius: var(--radius-full);
    background: var(--panel-bg);
    backdrop-filter: blur(var(--glass-blur));
    box-shadow: var(--shadow-md, 0 4px 12px rgba(0, 0, 0, 0.08));
    color: var(--color-text-secondary);
    font: inherit;
    cursor: pointer;
    transition: background var(--transition-fast);
  }

  .toggle:hover {
    background: var(--glass-bg-hover);
  }

  .toggle:focus-visible,
  .small-btn:focus-visible,
  .icon-btn:focus-visible,
  .send-btn:focus-visible,
  .suggestions button:focus-visible {
    outline: 2px solid var(--color-border-focus);
    outline-offset: 2px;
  }

  .stack {
    display: flex;
    align-items: center;
  }

  .stack .avatar + .avatar {
    margin-left: -6px;
  }

  .avatar {
    flex: none;
    width: 28px;
    height: 28px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    border: 2px solid var(--panel-bg);
    border-radius: 50%;
    background: var(--peer-color);
    color: #fff;
    font-size: 11px;
    font-weight: 700;
  }

  .avatar.faded {
    opacity: 0.55;
  }

  .avatar.more {
    background: var(--color-bg-tertiary);
    color: var(--color-text-secondary);
  }

  .avatar.assistant {
    background: var(--color-primary);
  }

  .badge {
    position: absolute;
    top: -6px;
    right: -6px;
    min-width: 20px;
    height: 20px;
    padding: 0 5px;
    border-radius: var(--radius-full);
    background: var(--color-error);
    color: #fff;
    font-size: 11px;
    font-weight: 700;
    line-height: 20px;
    text-align: center;
  }

  .panel {
    width: min(360px, calc(100vw - 40px));
    max-height: min(560px, calc(100vh - 120px));
    overflow-y: auto;
    padding: 16px;
    border: 1px solid var(--color-border-hover);
    border-radius: var(--radius-2xl);
    background: var(--color-bg-solid, #ffffff);
    box-shadow: var(--shadow-lg, 0 12px 32px rgba(0, 0, 0, 0.12));
  }

  .panel-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }

  h2 {
    margin: 0;
    font-size: 16px;
    color: var(--color-text-primary);
  }

  h3 {
    margin: 16px 0 8px;
    font-size: 12px;
    font-weight: 600;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    color: var(--color-text-muted);
  }

  .mode,
  .empty {
    margin: 0;
    font-size: 13px;
    color: var(--color-text-secondary);
  }

  .mode {
    margin-top: 8px;
    padding: 8px 10px;
    border-radius: 10px;
    background: var(--color-info-bg);
  }

  .rows {
    display: flex;
    flex-direction: column;
    gap: 8px;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .row {
    display: flex;
    align-items: center;
    gap: 10px;
  }

  .who {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
  }

  .name {
    font-size: 14px;
    font-weight: 600;
    color: var(--color-text-primary);
    overflow-wrap: anywhere;
  }

  .where {
    font-size: 12px;
    color: var(--color-text-secondary);
    overflow-wrap: anywhere;
  }

  .idle {
    color: var(--color-text-muted);
  }

  .icon-btn,
  .small-btn,
  .send-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 4px;
    min-height: 32px;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-full);
    background: transparent;
    font: inherit;
    font-size: 13px;
    font-weight: 600;
    color: var(--color-text-primary);
    cursor: pointer;
  }

  .icon-btn {
    width: 36px;
    height: 36px;
    border: none;
  }

  .small-btn {
    flex: none;
    padding: 0 12px;
  }

  .small-btn:hover,
  .icon-btn:hover {
    background: var(--color-bg-tertiary);
  }

  .small-btn.danger {
    color: var(--color-error);
  }

  .small-btn:disabled,
  .send-btn:disabled {
    opacity: 0.5;
    cursor: default;
  }

  .messages {
    display: flex;
    flex-direction: column;
    gap: 8px;
    max-height: 200px;
    overflow-y: auto;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .messages li {
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: 8px 10px;
    border-radius: 12px;
    background: var(--color-bg-secondary);
  }

  .messages li.mine {
    background: var(--color-bg-tertiary);
  }

  .messages li.for-me {
    box-shadow: inset 3px 0 0 var(--color-primary);
  }

  .meta {
    font-size: 12px;
    color: var(--color-text-muted);
  }

  .meta strong {
    color: var(--color-text-secondary);
  }

  .body {
    font-size: 14px;
    color: var(--color-text-primary);
    overflow-wrap: anywhere;
    white-space: pre-wrap;
  }

  .say {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: 8px;
    margin-top: 12px;
  }

  textarea {
    width: 100%;
    resize: none;
    padding: 8px 10px;
    border: 1px solid var(--color-border);
    border-radius: 12px;
    background: var(--color-bg-primary);
    font: inherit;
    font-size: 16px;
    color: var(--color-text-primary);
  }

  textarea:focus {
    outline: none;
    border-color: var(--color-border-focus);
  }

  .send-btn {
    align-self: flex-end;
    min-height: 36px;
    padding: 0 16px;
    border: none;
    background: var(--color-primary);
    color: #fff;
  }

  .suggestions {
    position: absolute;
    bottom: 100%;
    left: 0;
    display: flex;
    flex-direction: column;
    margin: 0 0 4px;
    padding: 4px;
    border: 1px solid var(--color-border-hover);
    border-radius: 12px;
    background: var(--color-bg-solid, #ffffff);
    box-shadow: var(--shadow-md, 0 4px 12px rgba(0, 0, 0, 0.08));
    list-style: none;
  }

  .suggestions button {
    width: 100%;
    min-height: 32px;
    padding: 0 10px;
    border: none;
    border-radius: 8px;
    background: transparent;
    font: inherit;
    font-size: 13px;
    text-align: left;
    color: var(--color-text-primary);
    cursor: pointer;
  }

  .suggestions button:hover {
    background: var(--color-bg-tertiary);
  }

  .sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip: rect(0 0 0 0);
    white-space: nowrap;
  }

  @media (prefers-reduced-motion: reduce) {
    .toggle {
      transition: none;
    }
  }
</style>
