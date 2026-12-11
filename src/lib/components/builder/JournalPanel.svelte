<!--
  LIGHTFRAME - Journal Panel
  Chaque écriture du brouillon, de la plus récente à la plus ancienne : qui, quand, quels blocs.
  Les écritures sont regroupées sous le brouillon gardé juste avant elles, auquel on peut revenir.
-->
<script lang="ts">
  import type { PageChange, PageChangeItem, PageEditor } from '#lib/types/page.js';
  import { History, RotateCcw, Loader2 } from '#lib/components/icons.js';
  import { getLocale } from '#lib/i18n.js';
  import { widgetName } from '#lib/utils/widget-labels.js';
  import { avatarHexFor, formatNames, initials } from '#lib/collab/presence.js';
  import { m } from '#lib/paraglide/messages.js';

  interface Group {
    /** Version qui garde le brouillon d'avant la plus ancienne écriture du groupe ; null s'il n'y en a pas. */
    versionId: string | null;
    /** De la plus récente à la plus ancienne. */
    changes: PageChange[];
  }

  let {
    pageId,
    canRestore,
    onrestoreVersion
  }: {
    pageId: string;
    canRestore: boolean;
    onrestoreVersion: (versionId: string) => Promise<void>;
  } = $props();

  let restoringId = $state<string | null>(null);

  const dayFormat = new Intl.DateTimeFormat(getLocale(), { dateStyle: 'medium', timeStyle: 'short' });
  const timeFormat = new Intl.DateTimeFormat(getLocale(), { timeStyle: 'medium' });

  const KIND_LABELS: Record<PageChangeItem['kind'], () => string> = {
    added: m.hist_change_added,
    removed: m.hist_change_removed,
    modified: m.hist_change_modified,
    moved: m.hist_change_moved
  };

  async function fetchJournal(id: string): Promise<Group[]> {
    const res = await fetch(`/api/pages/${id}/changes`);
    const body = (await res.json().catch(() => null)) as { changes?: PageChange[]; message?: string } | null;
    if (!res.ok) throw new Error(body?.message ?? m.jrn_unavailable());
    return groupsOf(body?.changes ?? []);
  }

  /**
   * Les écritures arrivent de la plus récente à la plus ancienne. Un groupe se ferme sur une
   * écriture dont le brouillon d'avant est gardé : y revenir défait ce groupe et les suivants,
   * rien de plus.
   */
  function groupsOf(changes: PageChange[]): Group[] {
    const groups: Group[] = [];
    let open: PageChange[] = [];
    for (const change of changes) {
      open.push(change);
      if (change.before_version_id) {
        groups.push({ versionId: change.before_version_id, changes: open });
        open = [];
      }
    }
    if (open.length > 0) groups.push({ versionId: null, changes: open });
    return groups;
  }

  function fieldLabel(key: string): string {
    const name = key.slice(key.lastIndexOf('.') + 1);
    if (key.startsWith('bindings.')) return m.hist_field_binding({ key: name });
    if (key.includes('styles.')) return m.hist_field_style({ key: name });
    return name;
  }

  function authorsOf(changes: PageChange[]): PageEditor[] {
    const byId = new Map<string, PageEditor>();
    for (const change of changes) {
      for (const editor of change.editors ?? []) {
        if (!byId.has(editor.id)) byId.set(editor.id, editor);
      }
    }
    return [...byId.values()];
  }

  async function restore(versionId: string) {
    if (!canRestore) return;
    restoringId = versionId;
    try {
      await onrestoreVersion(versionId);
    } finally {
      restoringId = null;
    }
  }

  let journalRequest = $derived(fetchJournal(pageId));
</script>

<div class="journal">
  <p class="intro">{m.jrn_intro()}</p>

  {#await journalRequest}
    <div class="state"><Loader2 size={18} class="spin" /> {m.jrn_loading()}</div>
  {:then groups}
    {#if groups.length === 0}
      <div class="state state-empty">
        <History size={22} />
        <p>{m.jrn_empty()}</p>
      </div>
    {:else}
      <ol class="groups" aria-label={m.jrn_list_label()}>
        {#each groups as group (group.changes[0].id)}
          {@const authors = authorsOf(group.changes)}
          <li class="group">
            <div class="group-head">
              <div class="group-text">
                <span class="group-date">{dayFormat.format(new Date(group.changes[0].created_at))}</span>
                <span class="group-meta">
                  {m.jrn_group_count({ count: group.changes.length })}{#if authors.length > 0}
                    <span class="jrn-authors">
                      <span class="avatar-stack" aria-hidden="true">
                        {#each authors.slice(0, 3) as author (author.id)}
                          <span class="mini-avatar" style="--avatar-color: {avatarHexFor(author.id)};" title={author.name}>
                            {initials(author.name)}
                          </span>
                        {/each}
                      </span>
                      <span>{m.hist_edited_by({ names: formatNames(authors.map((a) => a.name)) })}</span>
                    </span>{/if}
                </span>
              </div>
              {#if group.versionId}
                <button
                  type="button"
                  class="restore"
                  onclick={() => group.versionId && restore(group.versionId)}
                  disabled={!canRestore || restoringId !== null}
                  title={m.jrn_restore_hint()}
                >
                  {#if restoringId === group.versionId}
                    <Loader2 size={13} class="spin" />
                  {:else}
                    <RotateCcw size={13} />
                  {/if}
                  {m.jrn_restore_before()}
                </button>
              {/if}
            </div>

            <ul class="changes">
              {#each group.changes as change (change.id)}
                <li>
                  <details class="change">
                    <summary>
                      <span class="time">{timeFormat.format(new Date(change.created_at))}</span>
                      <span class="what">
                        {#each change.items.slice(0, 3) as item (item.id + item.kind)}
                          <span class="item">
                            <span class="kind kind-{item.kind}">{KIND_LABELS[item.kind]()}</span>
                            {widgetName(item.component)}
                          </span>
                        {/each}
                        {#if change.items.length > 3}
                          <span class="more">{m.jrn_more({ count: change.items.length - 3 })}</span>
                        {/if}
                      </span>
                    </summary>
                    <ul class="items">
                      {#each change.items as item (item.id + item.kind)}
                        <li class="detail">
                          <div class="detail-head">
                            <span class="kind kind-{item.kind}">{KIND_LABELS[item.kind]()}</span>
                            <span class="component">{widgetName(item.component)}</span>
                            {#if item.moved && item.kind === 'modified'}
                              <span class="kind kind-moved">{m.hist_change_moved()}</span>
                            {/if}
                          </div>
                          {#if item.excerpt}
                            <p class="excerpt">{item.excerpt}</p>
                          {/if}
                          {#each item.fields as field (field.key)}
                            <div class="field">
                              <span class="field-label">{fieldLabel(field.key)}</span>
                              <p class="values">
                                {#if field.before}<del>{field.before}</del>{/if}
                                {#if field.after}<ins>{field.after}</ins>{/if}
                              </p>
                            </div>
                          {/each}
                        </li>
                      {/each}
                    </ul>
                  </details>
                </li>
              {/each}
            </ul>
          </li>
        {/each}
      </ol>
      {#if !canRestore}
        <p class="intro">{m.hist_restore_denied()}</p>
      {/if}
    {/if}
  {:catch loadError}
    <p class="state state-error" role="alert">
      {loadError instanceof Error ? loadError.message : m.jrn_unavailable()}
    </p>
  {/await}
</div>

<style>
  .journal {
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

  .state {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 13px;
    color: var(--color-text-secondary);
  }

  .state-error {
    margin: 0;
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

  .groups,
  .changes,
  .items {
    list-style: none;
    margin: 0;
    padding: 0;
  }

  .groups {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .group {
    border: 1px solid var(--color-border);
    border-radius: 12px;
    background: var(--color-bg-primary);
    overflow: hidden;
  }

  .group-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 10px 12px;
    background: var(--color-bg-secondary);
    border-bottom: 1px solid var(--color-border);
  }

  .group-text {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }

  .group-date {
    font-size: 13px;
    font-weight: 600;
    color: var(--color-text-primary);
  }

  .group-meta {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px 6px;
    font-size: 11px;
    color: var(--color-text-muted);
  }

  .jrn-authors {
    display: inline-flex;
    align-items: center;
    gap: 5px;
  }

  .avatar-stack {
    display: inline-flex;
    align-items: center;
  }

  .mini-avatar {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 17px;
    height: 17px;
    border-radius: 50%;
    background: var(--avatar-color);
    color: #ffffff;
    font-size: 8.5px;
    font-weight: 700;
    letter-spacing: -0.02em;
    border: 1.5px solid var(--color-bg-primary);
    flex-shrink: 0;
  }

  .mini-avatar + .mini-avatar {
    margin-left: -4px;
  }

  .restore {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    flex-shrink: 0;
    padding: 6px 10px;
    border: 1px solid var(--color-border);
    border-radius: 9px;
    background: var(--color-bg-primary);
    color: var(--color-text-primary);
    font-size: 12px;
    font-weight: 600;
    cursor: pointer;
    transition: all var(--transition-fast);
  }

  .restore:hover:not(:disabled) {
    border-color: var(--color-text-secondary);
  }

  .restore:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  .change {
    border-bottom: 1px solid var(--color-border);
  }

  .changes li:last-child .change {
    border-bottom: none;
  }

  summary {
    display: flex;
    align-items: baseline;
    gap: 10px;
    padding: 8px 12px;
    cursor: pointer;
    font-size: 12px;
    color: var(--color-text-secondary);
    transition: all var(--transition-fast);
  }

  summary:hover {
    background: var(--color-bg-secondary);
  }

  .time {
    flex-shrink: 0;
    font-variant-numeric: tabular-nums;
    color: var(--color-text-muted);
  }

  .what {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 10px;
    min-width: 0;
  }

  .item {
    display: inline-flex;
    align-items: center;
    gap: 5px;
  }

  .more {
    color: var(--color-text-muted);
  }

  .items {
    padding: 4px 12px 12px;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .detail-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
  }

  .component {
    font-size: 12px;
    font-weight: 600;
    color: var(--color-text-primary);
  }

  .kind {
    padding: 2px 8px;
    border-radius: 999px;
    font-size: 11px;
    font-weight: 600;
  }

  .kind-added {
    background: var(--color-success-bg);
    color: #047857;
  }

  .kind-removed {
    background: var(--color-error-bg);
    color: #b91c1c;
  }

  .kind-modified {
    background: var(--color-info-bg);
    color: #1d4ed8;
  }

  .kind-moved {
    background: var(--color-warning-bg);
    color: #b45309;
  }

  .excerpt {
    margin: 4px 0 0;
    font-size: 12px;
    color: var(--color-text-muted);
  }

  .field {
    margin-top: 6px;
  }

  .field-label {
    font-size: 11px;
    font-weight: 600;
    color: var(--color-text-muted);
  }

  .values {
    margin: 2px 0 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
    font-size: 12px;
    line-height: 1.5;
    overflow-wrap: anywhere;
  }

  del {
    color: #b91c1c;
    text-decoration: line-through;
  }

  ins {
    color: #047857;
    text-decoration: none;
  }

  .journal :global(.spin) {
    animation: journal-spin 0.9s linear infinite;
  }

  @keyframes journal-spin {
    to {
      transform: rotate(360deg);
    }
  }
</style>
