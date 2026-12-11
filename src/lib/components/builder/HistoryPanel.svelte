<!--
  LIGHTFRAME - History Panel
  Versions d'une page : chaque entrée se compare au brouillon ouvert, et montre
  ce que changerait sa restauration, bloc par bloc et mot à mot.
-->
<script lang="ts">
  import type { Block, PageContent } from '#lib/types/index.js';
  import type { PageEditor, PageVersion } from '#lib/types/page.js';
  import { diffBlocks, withContext, type BlockChange } from '#lib/utils/revision-diff/index.js';
  import { Globe, History, RotateCcw, Loader2 } from '#lib/components/icons.js';
  import { getLocale } from '#lib/i18n.js';
  import { widgetName } from '#lib/utils/widget-labels.js';
  import { avatarHexFor, formatNames, initials } from '#lib/collab/presence.js';
  import { m } from '#lib/paraglide/messages.js';
  import JournalPanel from './JournalPanel.svelte';

  interface HistoryEntry {
    id: string;
    /** null : version en ligne, qui n'a pas d'identifiant de version. */
    versionId: string | null;
    title: string;
    date: string | null;
    content: PageContent;
    /** Comptes à l'origine de ce contenu (id + nom, même couleur que la présence temps réel). */
    editors: PageEditor[];
  }

  let {
    pageId,
    currentBlocks,
    publishedContent,
    canRestore,
    onrestoreVersion,
    onrestoreLive
  }: {
    pageId: string;
    currentBlocks: Block[];
    publishedContent: PageContent | null;
    canRestore: boolean;
    onrestoreVersion: (versionId: string) => Promise<void>;
    onrestoreLive: (content: PageContent) => void;
  } = $props();

  let view = $state<'versions' | 'journal'>('versions');
  let selectedId = $state<string | null>(null);
  let isRestoring = $state(false);

  const dateFormat = new Intl.DateTimeFormat(getLocale(), { dateStyle: 'medium', timeStyle: 'short' });

  function titleOf(version: PageVersion): string {
    if (version.kind === 'save') return m.hist_kind_save();
    if (version.kind === 'initial') return m.hist_kind_initial();
    if (version.kind === 'recovery') return m.hist_kind_recovery();
    const name = version.version_name ?? '';
    if (name.startsWith('pre-restore-')) return m.hist_kind_replaced();
    if (name.startsWith('pre-revert-')) return m.hist_kind_pre_revert();
    if (name.startsWith('publish-') || !name) return m.hist_kind_old_live();
    return name;
  }

  function entriesOf(versions: PageVersion[]): HistoryEntry[] {
    const list: HistoryEntry[] = versions.map((version) => ({
      id: version.id,
      versionId: version.id,
      title: titleOf(version),
      date: version.created_at,
      content: version.content,
      editors: version.editors ?? []
    }));
    if (publishedContent) {
      list.unshift({
        id: 'live',
        versionId: null,
        title: m.hist_live(),
        date: null,
        content: publishedContent,
        editors: []
      });
    }
    return list;
  }

  async function fetchVersions(id: string): Promise<PageVersion[]> {
    const res = await fetch(`/api/pages/${id}/versions`);
    const body = (await res.json().catch(() => null)) as { versions?: PageVersion[]; message?: string } | null;
    if (!res.ok) throw new Error(body?.message ?? m.hist_unavailable());
    return body?.versions ?? [];
  }

  let versionsRequest = $derived(fetchVersions(pageId));

  const KIND_LABELS: Record<BlockChange['kind'], () => string> = {
    added: m.hist_change_added,
    removed: m.hist_change_removed,
    modified: m.hist_change_modified,
    moved: m.hist_change_moved
  };

  const SUMMARY_ORDER: Array<[BlockChange['kind'], (inputs: { count: number }) => string]> = [
    ['modified', m.hist_sum_modified],
    ['added', m.hist_sum_added],
    ['removed', m.hist_sum_removed],
    ['moved', m.hist_sum_moved]
  ];

  function summary(counts: Record<BlockChange['kind'], number>): string {
    return SUMMARY_ORDER.filter(([kind]) => counts[kind] > 0)
      .map(([kind, label]) => label({ count: counts[kind] }))
      .join(' · ');
  }

  async function restore(entry: HistoryEntry) {
    if (!canRestore) return;
    if (entry.versionId === null) {
      onrestoreLive(entry.content);
      return;
    }
    isRestoring = true;
    try {
      await onrestoreVersion(entry.versionId);
    } finally {
      isRestoring = false;
    }
  }
</script>

<div class="views" role="group" aria-label={m.hist_views_label()}>
  <button type="button" class:active={view === 'versions'} aria-pressed={view === 'versions'} onclick={() => (view = 'versions')}>
    {m.hist_view_versions()}
  </button>
  <button type="button" class:active={view === 'journal'} aria-pressed={view === 'journal'} onclick={() => (view = 'journal')}>
    {m.hist_view_journal()}
  </button>
</div>

{#if view === 'journal'}
  <JournalPanel {pageId} {canRestore} {onrestoreVersion} />
{:else}
<div class="history">
  <p class="intro">
    {m.hist_intro()}
  </p>

  {#await versionsRequest}
    <div class="state"><Loader2 size={18} class="spin" /> {m.hist_loading()}</div>
  {:then versions}
    {@const entries = entriesOf(versions)}
    {@const selected = entries.find((entry) => entry.id === selectedId) ?? null}
    {@const diff = selected ? diffBlocks(currentBlocks, selected.content.blocks ?? []) : null}
    {#if entries.length === 0}
      <div class="state state-empty">
        <History size={22} />
        <p>{m.hist_empty()}</p>
      </div>
    {:else}
      <ul class="entries" aria-label={m.hist_list_label()}>
        {#each entries as entry (entry.id)}
          <li>
            <button
              type="button"
              class={['entry', { active: entry.id === selectedId }]}
              aria-pressed={entry.id === selectedId}
              onclick={() => (selectedId = entry.id === selectedId ? null : entry.id)}
            >
              <span class="entry-icon">
                {#if entry.versionId === null}
                  <Globe size={14} />
                {:else}
                  <History size={14} />
                {/if}
              </span>
              <span class="entry-text">
                <span class="entry-title">{entry.title}</span>
                {#if entry.date}
                  <span class="entry-date">{dateFormat.format(new Date(entry.date))}</span>
                {/if}
                {#if entry.editors.length > 0}
                  <span class="entry-editors">
                    <span class="avatar-stack" aria-hidden="true">
                      {#each entry.editors.slice(0, 3) as editor (editor.id)}
                        <span class="mini-avatar" style="--avatar-color: {avatarHexFor(editor.id)};" title={editor.name}>
                          {initials(editor.name)}
                        </span>
                      {/each}
                    </span>
                    <span class="entry-date">{m.hist_edited_by({ names: formatNames(entry.editors.map((e) => e.name)) })}</span>
                  </span>
                {/if}
              </span>
            </button>
          </li>
        {/each}
      </ul>

      {#if selected && diff}
        <section class="compare" aria-live="polite">
          {#if diff.identical}
            <p class="compare-head">{m.hist_identical()}</p>
          {:else}
            <p class="compare-head">
              {m.hist_compare_head()} <strong>{summary(diff.counts)}</strong>
            </p>
            <ul class="changes">
              {#each diff.changes as change (change.id + change.kind)}
                <li class="change">
                  <div class="change-head">
                    <span class="kind kind-{change.kind}">{KIND_LABELS[change.kind]()}</span>
                    <span class="component">{widgetName(change.component)}</span>
                    {#if change.moved && change.kind === 'modified'}
                      <span class="kind kind-moved">{m.hist_change_moved()}</span>
                    {/if}
                  </div>
                  {#if change.excerpt}
                    <p class="excerpt">{change.excerpt}</p>
                  {/if}
                  {#each change.fields as field (field.key)}
                    <div class="field">
                      <span class="field-label">{field.label}</span>
                      {#if field.formatOnly}
                        <span class="field-note">{m.hist_format_changed()}</span>
                      {:else if field.text && !field.text.whole}
                        <p class="words">
                          {#each withContext(field.text.segments) as segment, index (index)}
                            {#if segment.change === 'removed'}
                              <del>{segment.text}</del>
                            {:else if segment.change === 'added'}
                              <ins>{segment.text}</ins>
                            {:else}
                              <span>{segment.text}</span>
                            {/if}
                          {/each}
                        </p>
                      {:else}
                        <p class="values">
                          {#if field.before}<del>{field.before}</del>{/if}
                          {#if field.after}<ins>{field.after}</ins>{/if}
                        </p>
                      {/if}
                    </div>
                  {/each}
                </li>
              {/each}
            </ul>
          {/if}

          <button
            type="button"
            class="restore"
            onclick={() => restore(selected)}
            disabled={!canRestore || diff.identical || isRestoring}
          >
            {#if isRestoring}
              <Loader2 size={14} class="spin" />
            {:else}
              <RotateCcw size={14} />
            {/if}
            {m.hist_restore_action()}
          </button>
          {#if !canRestore}
            <p class="hint">{m.hist_restore_denied()}</p>
          {/if}
        </section>
      {/if}
    {/if}
  {:catch loadError}
    <p class="state state-error" role="alert">
      {loadError instanceof Error ? loadError.message : m.hist_unavailable()}
    </p>
  {/await}
</div>
{/if}

<style>
  .views {
    display: flex;
    gap: 2px;
    margin: 12px 16px 0;
    padding: 3px;
    background: var(--color-bg-tertiary);
    border-radius: 12px;
  }

  .views button {
    flex: 1;
    padding: 7px 10px;
    background: transparent;
    border: none;
    border-radius: 9px;
    color: var(--color-text-muted);
    font-size: 12px;
    font-weight: 600;
    cursor: pointer;
    transition: all var(--transition-fast);
  }

  .views button:hover {
    color: var(--color-text-secondary);
  }

  .views button.active {
    background: var(--color-bg-primary);
    color: var(--color-text-primary);
    box-shadow:
      0 1px 2px rgba(0, 0, 0, 0.06),
      0 2px 8px rgba(0, 0, 0, 0.05);
  }

  .history {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: 16px;
    display: flex;
    flex-direction: column;
    gap: 14px;
  }

  .intro,
  .hint {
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

  .entries {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .entry {
    width: 100%;
    display: flex;
    align-items: flex-start;
    gap: 10px;
    padding: 10px 12px;
    background: transparent;
    border: 1px solid transparent;
    border-radius: 12px;
    text-align: left;
    cursor: pointer;
    transition: all var(--transition-fast);
  }

  .entry:hover {
    background: var(--color-bg-tertiary);
  }

  .entry.active {
    background: var(--color-bg-primary);
    border-color: var(--color-border-focus);
    box-shadow: 0 2px 10px color-mix(in srgb, var(--color-primary) 8%, transparent);
  }

  .entry-icon {
    display: inline-flex;
    padding-top: 2px;
    color: var(--color-text-muted);
  }

  .entry.active .entry-icon {
    color: var(--color-primary);
  }

  .entry-text {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }

  .entry-title {
    font-size: 13px;
    font-weight: 600;
    color: var(--color-text-primary);
  }

  .entry-date {
    font-size: 12px;
    color: var(--color-text-muted);
  }

  .entry-editors {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    margin-top: 2px;
  }

  .avatar-stack {
    display: inline-flex;
    align-items: center;
  }

  .mini-avatar {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 18px;
    height: 18px;
    border-radius: 50%;
    background: var(--avatar-color);
    color: #ffffff;
    font-size: 9px;
    font-weight: 700;
    letter-spacing: -0.02em;
    border: 1.5px solid var(--color-bg-primary);
    flex-shrink: 0;
  }

  .mini-avatar + .mini-avatar {
    margin-left: -5px;
  }

  .compare {
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding-top: 14px;
    border-top: 1px solid var(--color-border);
  }

  .compare-head {
    margin: 0;
    font-size: 13px;
    line-height: 1.5;
    color: var(--color-text-secondary);
  }

  .changes {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .change {
    padding: 12px;
    background: var(--color-bg-secondary);
    border: 1px solid var(--color-border);
    border-radius: 12px;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .change-head {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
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
    margin: 0;
    font-size: 12px;
    color: var(--color-text-muted);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .field {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .field-label {
    font-size: 11px;
    font-weight: 600;
    letter-spacing: 0.02em;
    color: var(--color-text-muted);
  }

  .field-note {
    font-size: 12px;
    color: var(--color-text-secondary);
  }

  .words,
  .values {
    margin: 0;
    font-size: 13px;
    line-height: 1.6;
    color: var(--color-text-primary);
    overflow-wrap: anywhere;
  }

  .values {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }

  del {
    background: rgba(239, 68, 68, 0.12);
    color: #b91c1c;
    text-decoration: line-through;
    text-decoration-color: rgba(185, 28, 28, 0.5);
    border-radius: 4px;
  }

  ins {
    background: rgba(16, 185, 129, 0.14);
    color: #047857;
    text-decoration: none;
    border-radius: 4px;
  }

  del + ins {
    margin-left: 2px;
  }

  .values del,
  .values ins {
    padding: 1px 6px;
  }

  .restore {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    padding: 10px 14px;
    background: var(--color-primary);
    color: var(--color-on-primary);
    border: none;
    border-radius: 12px;
    font-size: 13px;
    font-weight: 600;
    cursor: pointer;
    transition: all var(--transition-fast);
  }

  .restore:hover:not(:disabled) {
    background: var(--color-primary-dark);
    transform: translateY(-1px);
  }

  .restore:disabled {
    opacity: 0.5;
    cursor: default;
  }

  .history :global(.spin) {
    animation: history-spin 0.9s linear infinite;
  }

  @keyframes history-spin {
    to {
      transform: rotate(360deg);
    }
  }
</style>
