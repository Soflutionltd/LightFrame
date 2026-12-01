<!--
  LIGHTFRAME - Comments Panel
  Remarques laissées sur la page ou sur un de ses blocs, par les personnes du site et par
  l'assistant IA connecté. Un fil se règle d'un coup ; y répondre le rouvre.
-->
<script lang="ts">
  import { untrack } from 'svelte';
  import type { Block } from '#lib/types/index.js';
  import { MessageSquare, Check, RotateCcw, Trash2, Loader2 } from '#lib/components/icons.js';
  import { getLocale } from '#lib/i18n.js';
  import { widgetName } from '#lib/utils/widget-labels.js';
  import { m } from '#lib/paraglide/messages.js';

  interface Comment {
    id: string;
    authorName: string;
    authorKind: 'member' | 'assistant';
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
    onselectBlock
  }: {
    pageId: string;
    blocks: Block[];
    selectedBlockId: string | null;
    /** Effacer un fil est réservé aux éditeurs et au-dessus. */
    canDelete: boolean;
    /** Avance quand la salle annonce un changement : la liste est relue. */
    version: number;
    onselectBlock: (id: string) => void;
  } = $props();

  const MAX_LENGTH = 2000;
  const dateFormat = new Intl.DateTimeFormat(getLocale(), { dateStyle: 'medium', timeStyle: 'short' });

  let threads = $state<Thread[]>([]);
  let loaded = $state(false);
  let loadError = $state('');
  let actionError = $state('');
  let draft = $state('');
  let replies = $state<Record<string, string>>({});
  let busy = $state<string | null>(null);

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

  async function messageOf(response: Response, fallback: string): Promise<string> {
    const body = (await response.json().catch(() => null)) as { message?: string } | null;
    return body?.message ?? fallback;
  }

  async function load(id: string) {
    try {
      const response = await fetch(`/api/pages/${id}/comments`);
      if (!response.ok) throw new Error(await messageOf(response, m.cmt_unavailable()));
      const body = (await response.json()) as { threads: Thread[] };
      if (id !== pageId) return;
      threads = body.threads;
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

{#snippet message(comment: Comment)}
  <div class="message">
    <div class="meta">
      <span class="author">{comment.authorName}</span>
      {#if comment.authorKind === 'assistant'}<span class="badge">{m.cmt_assistant()}</span>{/if}
      <time datetime={comment.createdAt}>{dateFormat.format(new Date(comment.createdAt))}</time>
    </div>
    <p class="body">{comment.body}</p>
  </div>
{/snippet}

{#snippet threadCard(thread: Thread)}
  {@const component = thread.blockId ? componentOf(blocks, thread.blockId) : null}
  <li class="thread" class:settled={thread.resolvedAt !== null} class:current={thread.blockId !== null && thread.blockId === selectedBlockId}>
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
      <textarea
        id="reply-{thread.id}"
        rows="1"
        maxlength={MAX_LENGTH}
        placeholder={m.cmt_reply_placeholder()}
        bind:value={replies[thread.id]}
      ></textarea>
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
    <textarea id="comment-new" rows="3" maxlength={MAX_LENGTH} placeholder={m.cmt_placeholder()} bind:value={draft}></textarea>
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
      <details class="settled-group">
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
