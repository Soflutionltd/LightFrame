<!--
  LIGHTFRAME - Comments Panel
  Remarques laissées sur la page ou sur un de ses blocs, par les personnes du site et par
  l'assistant IA connecté. Un fil se règle d'un coup ; y répondre le rouvre.
-->
<script lang="ts">
  import { tick, untrack } from 'svelte';
  import type { Block } from '#lib/types/index.js';
  import { MessageSquare, Check, RotateCcw, Trash2, Loader2 } from '#lib/components/icons.js';
  import { getLocale } from '#lib/i18n.js';
  import { widgetName } from '#lib/utils/widget-labels.js';
  import {
    activeMentionAt,
    filterMentionableMembers,
    insertMention,
    splitCommentMentions,
    type ActiveMention,
    type MentionableMember
  } from '#lib/utils/comment-mentions.js';
  import { m } from '#lib/paraglide/messages.js';

  interface Comment {
    id: string;
    authorName: string;
    authorKind: 'member' | 'assistant' | 'reviewer';
    body: string;
    createdAt: string;
  }

  interface Thread extends Comment {
    blockId: string | null;
    resolvedAt: string | null;
    replies: Comment[];
  }

  let {
    pageId,
    blocks,
    selectedBlockId,
    canDelete,
    version,
    focusThreadId = null,
    onselectBlock
  }: {
    pageId: string;
    blocks: Block[];
    selectedBlockId: string | null;
    /** Effacer un fil est réservé aux éditeurs et au-dessus. */
    canDelete: boolean;
    /** Avance quand la salle annonce un changement : la liste est relue. */
    version: number;
    /** Fil à mettre en avant (par ex. depuis un lien e-mail `?thread=...`). */
    focusThreadId?: string | null;
    onselectBlock: (id: string) => void;
  } = $props();

  const MAX_LENGTH = 2000;
  const dateFormat = new Intl.DateTimeFormat(getLocale(), { dateStyle: 'medium', timeStyle: 'short' });

  let threads = $state<Thread[]>([]);
  let members = $state<MentionableMember[]>([]);
  let loaded = $state(false);
  let loadError = $state('');
  let actionError = $state('');
  let draft = $state('');
  let replies = $state<Record<string, string>>({});
  let busy = $state<string | null>(null);

  /** Autocomplétion `@` : champ ciblé (`new` ou `reply:<threadId>`), position et index sélectionné. */
  let mentionTarget = $state<string | null>(null);
  let activeMention = $state<ActiveMention | null>(null);
  let mentionIndex = $state(0);
  let mentionSuggestions = $derived(
    activeMention && members.length > 0 ? filterMentionableMembers(members, activeMention.query) : []
  );

  function updateMention(target: string, element: HTMLTextAreaElement) {
    const cursor = element.selectionStart ?? element.value.length;
    const found = activeMentionAt(element.value, cursor);
    if (found && members.length > 0) {
      mentionTarget = target;
      activeMention = found;
      mentionIndex = 0;
    } else if (mentionTarget === target) {
      closeMention();
    }
  }

  function closeMention() {
    mentionTarget = null;
    activeMention = null;
    mentionIndex = 0;
  }

  async function applyMention(target: string, member: MentionableMember, element: HTMLTextAreaElement | null) {
    if (!activeMention) return;
    const current = target === 'new' ? draft : (replies[target.slice(6)] ?? '');
    const next = insertMention(current, activeMention, member.handle);
    if (target === 'new') draft = next.value;
    else replies[target.slice(6)] = next.value;
    closeMention();
    await tick();
    if (element) {
      element.focus();
      element.setSelectionRange(next.cursor, next.cursor);
    }
  }

  function onMentionKeydown(event: KeyboardEvent, target: string) {
    if (mentionTarget !== target || mentionSuggestions.length === 0) return;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      mentionIndex = (mentionIndex + 1) % mentionSuggestions.length;
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      mentionIndex = (mentionIndex - 1 + mentionSuggestions.length) % mentionSuggestions.length;
    } else if (event.key === 'Enter' || event.key === 'Tab') {
      event.preventDefault();
      const chosen = mentionSuggestions[mentionIndex] ?? mentionSuggestions[0];
      if (chosen) void applyMention(target, chosen, event.currentTarget as HTMLTextAreaElement);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      closeMention();
    }
  }

  function componentOf(list: Block[], id: string): string | null {
    for (const block of list) {
      if (block.id === id) return block.component;
      const inside = block.children?.length ? componentOf(block.children, id) : null;
      if (inside) return inside;
    }
    return null;
  }

  let selectedComponent = $derived(selectedBlockId ? componentOf(blocks, selectedBlockId) : null);
  let openThreads = $derived(threads.filter((thread) => thread.resolvedAt === null));
  let settledThreads = $derived(threads.filter((thread) => thread.resolvedAt !== null));
  let focusedInSettled = $derived(
    Boolean(focusThreadId && settledThreads.some((thread) => thread.id === focusThreadId))
  );

  async function messageOf(response: Response, fallback: string): Promise<string> {
    const body = (await response.json().catch(() => null)) as { message?: string } | null;
    return body?.message ?? fallback;
  }

  async function load(id: string) {
    try {
      const response = await fetch(`/api/pages/${id}/comments`);
      if (!response.ok) throw new Error(await messageOf(response, m.cmt_unavailable()));
      const body = (await response.json()) as { threads: Thread[]; members?: MentionableMember[] };
      if (id !== pageId) return;
      threads = body.threads;
      if (Array.isArray(body.members)) members = body.members;
      loadError = '';
    } catch (err) {
      if (id !== pageId) return;
      loadError = err instanceof Error ? err.message : m.cmt_unavailable();
    } finally {
      if (id === pageId) loaded = true;
    }
  }

  $effect(() => {
    void version;
    const id = pageId;
    untrack(() => void load(id));
  });

  $effect(() => {
    if (!loaded || !focusThreadId) return;
    const targetId = focusThreadId;
    void tick().then(() => {
      document.getElementById(`cmt-thread-${targetId}`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    });
  });

  /** Envoie une écriture puis relit la liste : sans salle, rien d'autre ne l'annoncerait. */
  async function act(key: string, path: string, init: RequestInit): Promise<boolean> {
    if (busy) return false;
    busy = key;
    actionError = '';
    try {
      const response = await fetch(`/api/pages/${pageId}/comments${path}`, {
        ...init,
        headers: { 'content-type': 'application/json' }
      });
      if (!response.ok) {
        actionError = await messageOf(response, m.cmt_err_failed());
        return false;
      }
      await load(pageId);
      return true;
    } catch {
      actionError = m.cmt_err_failed();
      return false;
    } finally {
      busy = null;
    }
  }

  async function sendNew(event: SubmitEvent) {
    event.preventDefault();
    if (!draft.trim()) return;
    const sent = await act('new', '', { method: 'POST', body: JSON.stringify({ body: draft, block_id: selectedBlockId }) });
    if (sent) draft = '';
  }

  async function sendReply(event: SubmitEvent, threadId: string) {
    event.preventDefault();
    const text = replies[threadId] ?? '';
    if (!text.trim()) return;
    const sent = await act(`reply:${threadId}`, '', { method: 'POST', body: JSON.stringify({ body: text, thread_id: threadId }) });
    if (sent) replies[threadId] = '';
  }

  const setResolved = (threadId: string, resolved: boolean) =>
    act(`state:${threadId}`, `/${threadId}`, { method: 'PATCH', body: JSON.stringify({ resolved }) });

  const remove = (threadId: string) => act(`delete:${threadId}`, `/${threadId}`, { method: 'DELETE' });
</script>

{#snippet mentionMenu(target: string, fieldId: string)}
  {#if mentionTarget === target && mentionSuggestions.length > 0}
    <ul class="mention-menu" role="listbox" aria-label={m.cmt_mention_suggestions()}>
      {#each mentionSuggestions as member, index (member.id)}
        <li>
          <button
            type="button"
            class="mention-option"
            class:selected={index === mentionIndex}
            role="option"
            aria-selected={index === mentionIndex}
            onmousedown={(event) => {
              event.preventDefault();
              void applyMention(target, member, document.getElementById(fieldId) as HTMLTextAreaElement | null);
            }}
          >
            <span class="mention-name">{member.name}</span>
            <span class="mention-handle">@{member.handle}</span>
          </button>
        </li>
      {/each}
    </ul>
  {/if}
{/snippet}

{#snippet message(comment: Comment)}
  <div class="message">
    <div class="meta">
      <span class="author">{comment.authorName}</span>
      {#if comment.authorKind === 'assistant'}<span class="badge">{m.cmt_assistant()}</span>{/if}
      {#if comment.authorKind === 'reviewer'}<span class="badge badge-reviewer">{m.cmt_reviewer()}</span>{/if}
      <time datetime={comment.createdAt}>{dateFormat.format(new Date(comment.createdAt))}</time>
    </div>
    <p class="body">
      {#each splitCommentMentions(comment.body) as segment, idx (idx)}
        {#if segment.isMention}<span class="mention">{segment.text}</span>{:else}{segment.text}{/if}
      {/each}
    </p>
  </div>
{/snippet}

{#snippet threadCard(thread: Thread)}
  {@const component = thread.blockId ? componentOf(blocks, thread.blockId) : null}
  <li
    id="cmt-thread-{thread.id}"
    class="thread"
    class:settled={thread.resolvedAt !== null}
    class:current={thread.blockId !== null && thread.blockId === selectedBlockId}
    class:focused={focusThreadId === thread.id}
  >
    <div class="thread-head">
      {#if thread.blockId === null}
        <span class="target">{m.cmt_on_page()}</span>
      {:else if component}
        <button type="button" class="target target-link" title={m.cmt_show_block()} onclick={() => thread.blockId && onselectBlock(thread.blockId)}>
          {widgetName(component)}
        </button>
      {:else}
        <span class="target target-gone">{m.cmt_block_gone()}</span>
      {/if}
      <div class="thread-actions">
        {#if thread.resolvedAt === null}
          <button type="button" class="icon-button" title={m.cmt_resolve()} aria-label={m.cmt_resolve()} disabled={busy !== null} onclick={() => setResolved(thread.id, true)}>
            {#if busy === `state:${thread.id}`}<Loader2 size={14} class="spin" />{:else}<Check size={14} />{/if}
          </button>
        {:else}
          <button type="button" class="icon-button" title={m.cmt_reopen()} aria-label={m.cmt_reopen()} disabled={busy !== null} onclick={() => setResolved(thread.id, false)}>
            {#if busy === `state:${thread.id}`}<Loader2 size={14} class="spin" />{:else}<RotateCcw size={14} />{/if}
          </button>
        {/if}
        {#if canDelete}
          <button type="button" class="icon-button danger" title={m.cmt_delete()} aria-label={m.cmt_delete()} disabled={busy !== null} onclick={() => remove(thread.id)}>
            {#if busy === `delete:${thread.id}`}<Loader2 size={14} class="spin" />{:else}<Trash2 size={14} />{/if}
          </button>
        {/if}
      </div>
    </div>

    {@render message(thread)}
    {#each thread.replies as reply (reply.id)}
      <div class="reply">{@render message(reply)}</div>
    {/each}

    <form class="reply-form" onsubmit={(event) => sendReply(event, thread.id)}>
      <label class="sr-only" for="reply-{thread.id}">{m.cmt_reply()}</label>
      <div class="mention-field">
        <textarea
          id="reply-{thread.id}"
          rows="1"
          maxlength={MAX_LENGTH}
          placeholder={m.cmt_reply_placeholder()}
          bind:value={replies[thread.id]}
          oninput={(event) => updateMention(`reply:${thread.id}`, event.currentTarget)}
          onclick={(event) => updateMention(`reply:${thread.id}`, event.currentTarget)}
          onkeydown={(event) => onMentionKeydown(event, `reply:${thread.id}`)}
          onblur={() => { if (mentionTarget === `reply:${thread.id}`) closeMention(); }}
        ></textarea>
        {@render mentionMenu(`reply:${thread.id}`, `reply-${thread.id}`)}
      </div>
      <button type="submit" class="send" disabled={busy !== null || !(replies[thread.id] ?? '').trim()}>
        {#if busy === `reply:${thread.id}`}<Loader2 size={13} class="spin" />{/if}
        {m.cmt_reply()}
      </button>
    </form>
  </li>
{/snippet}

<div class="comments">
  <p class="intro">{m.cmt_intro()}</p>

  <form class="new" onsubmit={sendNew}>
    <label for="comment-new">
      {selectedComponent ? m.cmt_new_on_block({ name: widgetName(selectedComponent) }) : m.cmt_new_on_page()}
    </label>
    <div class="mention-field">
      <textarea
        id="comment-new"
        rows="3"
        maxlength={MAX_LENGTH}
        placeholder={m.cmt_placeholder()}
        bind:value={draft}
        oninput={(event) => updateMention('new', event.currentTarget)}
        onclick={(event) => updateMention('new', event.currentTarget)}
        onkeydown={(event) => onMentionKeydown(event, 'new')}
        onblur={() => { if (mentionTarget === 'new') closeMention(); }}
      ></textarea>
      {@render mentionMenu('new', 'comment-new')}
    </div>
    <button type="submit" class="send primary" disabled={busy !== null || !draft.trim()}>
      {#if busy === 'new'}<Loader2 size={13} class="spin" />{/if}
      {m.cmt_send()}
    </button>
  </form>

  {#if actionError}
    <p class="state state-error" role="alert">{actionError}</p>
  {/if}

  {#if !loaded}
    <div class="state"><Loader2 size={18} class="spin" /> {m.cmt_loading()}</div>
  {:else if loadError}
    <p class="state state-error" role="alert">{loadError}</p>
  {:else if threads.length === 0}
    <div class="state state-empty">
      <MessageSquare size={22} />
      <p>{m.cmt_empty()}</p>
    </div>
  {:else}
    {#if openThreads.length > 0}
      <ul class="threads">
        {#each openThreads as thread (thread.id)}
          {@render threadCard(thread)}
        {/each}
      </ul>
    {/if}
    {#if settledThreads.length > 0}
      <details class="settled-group" open={focusedInSettled}>
        <summary>{m.cmt_settled_count({ count: settledThreads.length })}</summary>
        <ul class="threads">
          {#each settledThreads as thread (thread.id)}
            {@render threadCard(thread)}
          {/each}
        </ul>
      </details>
    {/if}
  {/if}
</div>

<style>
  .comments {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: 16px;
    display: flex;
    flex-direction: column;
    gap: 14px;
  }

  .intro {
    margin: 0;
    font-size: 12px;
    line-height: 1.5;
    color: var(--color-text-muted);
  }

  .new {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .new label {
    font-size: 12px;
    font-weight: 600;
    color: var(--color-text-primary);
  }

  textarea {
    width: 100%;
    padding: 8px 10px;
    border: 1px solid var(--color-border);
    border-radius: 10px;
    background: var(--color-bg-primary);
    color: var(--color-text-primary);
    font: inherit;
    font-size: 13px;
    line-height: 1.5;
    resize: vertical;
    transition: all var(--transition-fast);
  }

  textarea:focus-visible {
    outline: 2px solid var(--color-border-focus);
    outline-offset: 1px;
  }

  .send {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    align-self: flex-end;
    min-height: 32px;
    padding: 6px 12px;
    border: 1px solid var(--color-border);
    border-radius: 9px;
    background: var(--color-bg-primary);
    color: var(--color-text-primary);
    font-size: 12px;
    font-weight: 600;
    cursor: pointer;
    transition: all var(--transition-fast);
  }

  .send.primary {
    border-color: var(--color-text-primary);
    background: var(--color-text-primary);
    color: var(--color-bg-primary);
  }

  .send:hover:not(:disabled) {
    border-color: var(--color-text-secondary);
  }

  .send:disabled {
    opacity: 0.5;
    cursor: not-allowed;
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

  .threads {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .thread {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 12px;
    border: 1px solid var(--color-border);
    border-radius: 12px;
    background: var(--color-bg-primary);
  }

  .thread.focused {
    border-color: var(--color-accent, #6366f1);
    box-shadow: 0 0 0 2px color-mix(in srgb, var(--color-accent, #6366f1) 18%, transparent);
  }

  .mention {
    display: inline;
    padding: 0 4px;
    border-radius: 4px;
    background: color-mix(in srgb, var(--color-accent, #6366f1) 14%, transparent);
    color: var(--color-accent, #4f46e5);
    font-weight: 600;
  }

  .mention-field {
    position: relative;
    width: 100%;
  }

  .mention-menu {
    position: absolute;
    left: 0;
    right: 0;
    top: calc(100% + 4px);
    z-index: 20;
    list-style: none;
    margin: 0;
    padding: 4px;
    border: 1px solid var(--color-border);
    border-radius: 10px;
    background: var(--color-bg-primary);
    box-shadow: 0 10px 26px rgba(0, 0, 0, 0.14);
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .mention-option {
    width: 100%;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 6px 8px;
    border: 0;
    border-radius: 7px;
    background: transparent;
    color: var(--color-text-primary);
    font: inherit;
    font-size: 12px;
    text-align: left;
    cursor: pointer;
  }

  .mention-option:hover,
  .mention-option.selected {
    background: var(--color-bg-secondary);
  }

  .mention-name {
    font-weight: 600;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .mention-handle {
    font-size: 11px;
    color: var(--color-text-muted);
    flex-shrink: 0;
  }

  .badge-reviewer {
    background: color-mix(in srgb, var(--color-accent, #6366f1) 14%, transparent);
    color: var(--color-accent, #4f46e5);
  }

  .thread.current {
    border-color: var(--color-text-secondary);
  }

  .thread.settled {
    background: var(--color-bg-secondary);
  }

  .thread-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  .target {
    min-width: 0;
    padding: 2px 8px;
    border: none;
    border-radius: 999px;
    background: var(--color-bg-secondary);
    color: var(--color-text-secondary);
    font-size: 11px;
    font-weight: 600;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .target-link {
    cursor: pointer;
    transition: all var(--transition-fast);
  }

  .target-link:hover {
    color: var(--color-text-primary);
  }

  .target-gone {
    color: var(--color-text-muted);
    font-style: italic;
  }

  .thread-actions {
    display: flex;
    flex-shrink: 0;
    gap: 4px;
  }

  .icon-button {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 28px;
    height: 28px;
    border: 1px solid var(--color-border);
    border-radius: 8px;
    background: var(--color-bg-primary);
    color: var(--color-text-secondary);
    cursor: pointer;
    transition: all var(--transition-fast);
  }

  .icon-button:hover:not(:disabled) {
    color: var(--color-text-primary);
    border-color: var(--color-text-secondary);
  }

  .icon-button.danger:hover:not(:disabled) {
    color: var(--color-error);
    border-color: var(--color-error);
  }

  .icon-button:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  .meta {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 4px 8px;
    font-size: 11px;
    color: var(--color-text-muted);
  }

  .author {
    font-size: 12px;
    font-weight: 600;
    color: var(--color-text-primary);
  }

  .badge {
    padding: 1px 7px;
    border-radius: 999px;
    background: var(--color-info-bg);
    color: #1d4ed8;
    font-weight: 600;
  }

  .body {
    margin: 4px 0 0;
    font-size: 13px;
    line-height: 1.5;
    color: var(--color-text-primary);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }

  .reply {
    padding-left: 10px;
    border-left: 2px solid var(--color-border);
  }

  .reply-form {
    display: flex;
    align-items: flex-end;
    gap: 8px;
  }

  .reply-form .send {
    flex-shrink: 0;
    align-self: auto;
  }

  .settled-group summary {
    font-size: 12px;
    font-weight: 600;
    color: var(--color-text-secondary);
    cursor: pointer;
  }

  .settled-group .threads {
    margin-top: 12px;
  }

  .sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }

  .comments :global(.spin) {
    animation: comments-spin 0.9s linear infinite;
  }

  @keyframes comments-spin {
    to {
      transform: rotate(360deg);
    }
  }
</style>
