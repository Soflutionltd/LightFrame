<!--
  LIGHTFRAME - Tableau de bord du site.
  Un accueil : raccourcis, ce qu'il y a à faire, nouveautés de Lightframe, étapes utiles pas encore
  faites, puis les chiffres. Le même pour tous les sites ; les écrans d'une extension restent dans son menu.
-->
<script lang="ts">
  import { getContext } from 'svelte';
  import { page } from '$app/state';
  import { AppTopbar } from '#lib/components/app/index.js';
  import { ui } from '#lib/stores/ui.svelte.js';
  import {
    Archive, ArrowRight, CircleCheck, Clock, FileText, Globe, Image, Languages, Layout, Mail, Palette, Plus, Sparkles
  } from '#lib/components/icons.js';
  import type { Inquiry } from '#lib/types/inquiry.js';
  import { getLocale } from '#lib/i18n.js';
  import { m } from '#lib/paraglide/messages.js';
  import type { PageData } from './$types';

  let { data }: { data: PageData } = $props();

  type AppAuthContext = { user: { name?: string | null } | null };
  const auth = getContext<AppAuthContext | undefined>('lightframe-app-auth');
  /** Prénom du compte connecté, pour le saluer. */
  let firstName = $derived((auth?.user?.name ?? '').trim().split(/\s+/)[0] ?? '');

  let siteId = $derived(page.params.siteId ?? '');
  let siteSlug = $derived(data.siteSlug || 'my-site');
  let basePath = $derived(data.monoSite ? '/admin' : `/app/sites/${siteId}`);

  const locale = getLocale();
  const dateFormat = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short' });
  const installedDateFormat = new Intl.DateTimeFormat(locale, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
  const weekdayFormat = new Intl.DateTimeFormat(locale, { weekday: 'short', timeZone: 'UTC' });
  const numberFormat = new Intl.NumberFormat(locale);
  const percentFormat = new Intl.NumberFormat(locale, { style: 'percent', signDisplay: 'always' });

  function formatDate(iso: string): string {
    const date = new Date(iso);
    return Number.isNaN(date.getTime()) ? '' : dateFormat.format(date);
  }

  let installedDateLabel = $derived.by(() => {
    if (!data.installedAt) return null;
    const date = new Date(data.installedAt);
    return Number.isNaN(date.getTime()) ? null : installedDateFormat.format(date);
  });

  const inquiryStatusLabels: Record<Inquiry['status'], () => string> = {
    new: m.inquiry_status_new,
    read: m.inquiry_status_read,
    answered: m.inquiry_status_answered,
    archived: m.inquiry_status_archived
  };

  const stepInfo: Record<PageData['steps'][number], { icon: typeof Globe; title: () => string; text: () => string; path: string }> = {
    domain: { icon: Globe, title: m.dash_step_domain, text: m.dash_step_domain_text, path: '/domain' },
    backups: { icon: Archive, title: m.dash_step_backups, text: m.dash_step_backups_text, path: '/backups' },
    languages: { icon: Languages, title: m.dash_step_languages, text: m.dash_step_languages_text, path: '/translations' }
  };

  let visits = $derived(data.visits);
  let peak = $derived(Math.max(0, ...(visits?.series.map((point) => point.visitors) ?? [])));
  let trend = $derived.by(() => {
    if (!visits) return null;
    if (visits.previousVisitors === 0) return visits.visitors > 0 ? m.dash_first_week() : null;
    const change = Math.round(((visits.visitors - visits.previousVisitors) / visits.previousVisitors) * 100);
    if (change === 0) return m.dash_trend_stable();
    return m.dash_trend_change({ change: percentFormat.format(change / 100) });
  });

  /** Dernière version installée : ses trois premières nouveautés tiennent sur la carte. */
  let latestNotes = $derived(data.releaseNotes[0] ?? null);

  let stats = $derived([
    { label: m.dash_pages_live(), value: data.counts?.pagesLive ?? 0, path: '/pages' },
    { label: m.dash_posts_live(), value: data.counts?.postsLive ?? 0, path: '/blog' },
    { label: m.dash_drafts(), value: data.counts?.drafts ?? 0, path: '/pages' },
    { label: m.dash_new_inquiries(), value: data.counts?.newInquiries ?? 0, path: '/inquiries' },
    { label: m.dash_stat_visitors(), value: visits?.visitors ?? 0, path: '/statistics' }
  ]);

  function weekday(day: string): string {
    return weekdayFormat.format(new Date(`${day}T12:00:00Z`));
  }

  function activityHref(item: PageData['activity'][number]): string {
    return item.kind === 'page' ? `${basePath}/editor?page=${item.id}` : `${basePath}/blog/${item.id}`;
  }
</script>

<svelte:head>
  <title>{m.nav_dashboard()} | Lightframe</title>
</svelte:head>

<AppTopbar
  title={m.nav_dashboard()}
  description={m.dash_description()}
  siteId={siteId}
  siteSlug={siteSlug}
  monoSite={data.monoSite}
/>

<div class="dashboard">
  <header class="welcome lf-glass">
    <div class="welcome-text">
      <h2 class="welcome-title">{firstName ? m.dash_hello({ name: firstName }) : m.dash_hello_plain()}</h2>
      <p class="welcome-sub">{m.dash_welcome({ site: data.siteName })}</p>
    </div>
    <nav class="quick" aria-label={m.dash_actions_title()}>
      <a href="{basePath}/editor" class="quick-link is-primary"><Palette size={17} weight="duotone" /> {m.nav_open_builder()}</a>
      <a href="{basePath}/pages" class="quick-link"><Layout size={17} weight="duotone" /> {m.nav_pages()}</a>
      <a href="{basePath}/blog" class="quick-link"><Plus size={17} weight="bold" /> {m.dash_action_new_post()}</a>
      <a href="{basePath}/media" class="quick-link"><Image size={17} weight="duotone" /> {m.dash_action_media()}</a>
    </nav>
  </header>

  <ul class="stats" aria-label={m.dash_stats_label()}>
    {#each stats as stat (stat.label)}
      <li>
        <a href="{basePath}{stat.path}" class="stat lf-glass">
          <span class="stat-value lf-numeral">{numberFormat.format(stat.value)}</span>
          <span class="stat-label">{stat.label}</span>
        </a>
      </li>
    {/each}
  </ul>

  <div class="grid">
    <section class="panel lf-glass" class:wide={data.steps.length === 0} aria-labelledby="todo-title">
      <h2 id="todo-title" class="panel-title">{m.dash_todo_title()}</h2>
      {#if data.todos.length}
        <div class="rows-list">
          {#each data.todos as todo (todo.id)}
            <a href="{basePath}{todo.path}" class="data-row">
              <span class="todo-dot" aria-hidden="true"></span>
              <div class="row-main">
                <span class="row-name">{todo.label}</span>
                <span class="row-sub wrap">{todo.detail}</span>
              </div>
              <ArrowRight size={16} class="row-arrow" />
            </a>
          {/each}
        </div>
      {:else}
        <p class="all-clear"><CircleCheck size={20} weight="duotone" /> {m.dash_todo_none()}</p>
      {/if}
    </section>

    <section class="panel lf-glass" aria-labelledby="news-title">
      <div class="panel-header">
        <h2 id="news-title" class="panel-title">{m.wn_title()}</h2>
        <span class="news-meta">
          <span class="news-version">{m.wn_version({ version: latestNotes?.version ?? data.installedVersion })}</span>
          {#if installedDateLabel}
            <span class="news-installed">{m.wn_installed_on({ date: installedDateLabel })}</span>
          {/if}
        </span>
      </div>
      {#if latestNotes}
        <ul class="news">
          {#each latestNotes.items.slice(0, 3) as item (item.title)}
            <li>
              <Sparkles size={16} weight="duotone" />
              <span><strong>{item.title}</strong> {item.text}</span>
            </li>
          {/each}
        </ul>
        <button type="button" class="panel-link news-open" aria-haspopup="dialog" onclick={() => ui.openWhatsNew()}>{m.wn_open()}</button>
      {:else}
        <div class="empty-mini">{m.wn_empty()}</div>
      {/if}
    </section>

    {#if data.steps.length}
      <section class="panel lf-glass" aria-labelledby="steps-title">
        <h2 id="steps-title" class="panel-title">{m.dash_steps_title()}</h2>
        <div class="rows-list">
          {#each data.steps as step (step)}
            {@const info = stepInfo[step]}
            <a href="{basePath}{info.path}" class="data-row">
              <span class="row-thumb"><info.icon size={16} /></span>
              <div class="row-main">
                <span class="row-name">{info.title()}</span>
                <span class="row-sub wrap">{info.text()}</span>
              </div>
              <ArrowRight size={16} class="row-arrow" />
            </a>
          {/each}
        </div>
      </section>
    {/if}

    <section class="panel lf-glass" aria-labelledby="visits-title">
      <div class="panel-header">
        <h2 id="visits-title" class="panel-title">{m.dash_visits_title()}</h2>
        <a href="{basePath}/statistics" class="panel-link">{m.nav_statistics()}</a>
      </div>
      {#if visits && peak > 0}
        <div class="visits-summary">
          <span class="visits-value lf-numeral">{numberFormat.format(visits.visitors)}</span>
          <span class="visits-meta">
            {m.dash_n_pageviews({ count: visits.pageviews, formatted: numberFormat.format(visits.pageviews) })}{#if trend}<br />{trend}{/if}
          </span>
        </div>
        <ol class="visits-chart" aria-label={m.dash_visits_chart()}>
          {#each visits.series as point (point.day)}
            <li class="visits-day">
              <span class="visits-bar-track">
                <span class="visits-bar" style="height: {Math.max(4, (point.visitors / peak) * 100)}%"></span>
              </span>
              <span class="visits-label">{weekday(point.day)}</span>
              <span class="visually-hidden">{m.dash_n_visitors({ count: point.visitors, formatted: numberFormat.format(point.visitors) })}</span>
            </li>
          {/each}
        </ol>
        {#if visits.topPages.length}
          <h3 class="sub-title">{m.dash_top_pages()}</h3>
          <ul class="top-pages">
            {#each visits.topPages as row (row.key)}
              <li>
                <span class="top-path">{row.key}</span>
                <span class="top-count">{m.dash_n_views({ count: row.pageviews, formatted: numberFormat.format(row.pageviews) })}</span>
              </li>
            {/each}
          </ul>
        {/if}
      {:else}
        <div class="empty-mini">{m.dash_no_visits()}</div>
      {/if}
    </section>

    <section class="panel lf-glass" aria-labelledby="activity-title">
      <h2 id="activity-title" class="panel-title">{m.dash_activity_title()}</h2>
      <div class="rows-list">
        {#each data.activity as item (item.kind + item.id)}
          <a href={activityHref(item)} class="data-row">
            <span class="row-thumb">
              {#if item.kind === 'page'}<Layout size={16} />{:else}<FileText size={16} />{/if}
            </span>
            <div class="row-main">
              <span class="row-name">{item.title || m.common_untitled()}</span>
              <span class="row-sub">{item.kind === 'page' ? m.dash_kind_page() : m.dash_kind_post()}</span>
            </div>
            <span class="row-badge status-{item.status}">{item.status === 'published' ? m.dash_status_live() : m.common_draft()}</span>
            <span class="row-date"><Clock size={13} /> {formatDate(item.updatedAt)}</span>
          </a>
        {:else}
          <div class="empty-mini">{m.dash_no_content()}</div>
        {/each}
      </div>
    </section>

    <section class="panel lf-glass" aria-labelledby="inquiries-title">
      <div class="panel-header">
        <h2 id="inquiries-title" class="panel-title">{m.dash_inquiries_title()}</h2>
        <a href="{basePath}/inquiries" class="panel-link">{m.dash_view_all()}</a>
      </div>
      <div class="rows-list">
        {#each data.recentInquiries as inquiry (inquiry.id)}
          <a href="{basePath}/inquiries" class="data-row">
            <span class="row-thumb"><Mail size={16} /></span>
            <div class="row-main">
              <span class="row-name">{inquiry.name}</span>
              <span class="row-sub">{inquiry.subject_label || m.dash_inquiry_contact()}</span>
            </div>
            <span class="row-badge status-{inquiry.status}">{inquiryStatusLabels[inquiry.status]()}</span>
            <span class="row-date"><Clock size={13} /> {formatDate(inquiry.created_at)}</span>
          </a>
        {:else}
          <div class="empty-mini">{m.dash_no_inquiries()}</div>
        {/each}
      </div>
    </section>
  </div>
</div>

<style>
  /* Pleine largeur, alignée sur la barre du haut ; plafonnée et centrée sur les très grands écrans. */
  .dashboard {
    width: 100%;
    max-width: 1680px;
    margin: 0 auto;
    padding: 24px;
  }

  .welcome {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 16px 24px;
    margin-bottom: 16px;
    padding: 22px 24px;
    border-radius: var(--radius-2xl);
  }

  .welcome-title {
    margin: 0;
    font-size: 24px;
    color: var(--color-text-primary);
  }

  .welcome-sub {
    margin: 4px 0 0;
    font-size: 14px;
    color: var(--color-text-secondary);
  }

  .quick {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }

  .quick-link {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    min-height: 44px;
    padding: 0 16px;
    border-radius: var(--radius-full);
    background: var(--color-bg-tertiary);
    font-size: 14px;
    font-weight: 600;
    color: var(--color-text-primary);
    text-decoration: none;
    transition: background var(--transition-fast);
  }

  .quick-link:hover {
    background: var(--glass-bg-hover);
  }

  .quick-link.is-primary {
    background: var(--color-text-primary);
    color: var(--color-bg-primary);
  }

  .quick-link.is-primary:hover {
    opacity: 0.88;
  }

  .stats {
    display: grid;
    grid-template-columns: repeat(5, minmax(0, 1fr));
    gap: 12px;
    margin: 0 0 16px;
    padding: 0;
    list-style: none;
  }

  .stat {
    display: flex;
    align-items: baseline;
    gap: 10px;
    padding: 14px 18px;
    border-radius: var(--radius-xl);
    color: inherit;
    text-decoration: none;
    transition: background var(--transition-fast);
  }

  .stat:hover {
    background: var(--glass-bg-hover);
  }

  .stat-value {
    font-size: 26px;
    color: var(--color-text-primary);
    white-space: nowrap;
  }

  .stat-label {
    min-width: 0;
    font-size: 13px;
    font-weight: 600;
    color: var(--color-text-secondary);
  }

  .grid {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 16px;
  }

  .panel.wide {
    grid-column: span 2;
  }

  .panel {
    border-radius: var(--radius-2xl);
    padding: 22px;
  }

  .panel-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 16px;
  }

  .panel-title {
    font-size: 17px;
    color: var(--color-text-primary);
    margin: 0 0 16px 0;
  }

  .panel-header .panel-title {
    margin: 0;
  }

  .panel-link {
    padding: 6px 14px;
    border-radius: var(--radius-full);
    background: var(--color-bg-tertiary);
    font-size: 13px;
    font-weight: 600;
    color: var(--color-text-primary);
    text-decoration: none;
    transition: background var(--transition-fast);
  }

  .panel-link:hover {
    background: color-mix(in srgb, var(--color-text-primary) 10%, transparent);
  }

  button.panel-link {
    border: none;
    font-family: inherit;
    cursor: pointer;
  }

  .rows-list {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .data-row {
    display: flex;
    align-items: center;
    gap: 14px;
    padding: 8px 10px;
    border-radius: var(--radius-xl);
    transition: background var(--transition-fast);
    text-decoration: none;
  }

  .data-row:hover {
    background: var(--glass-bg-hover);
  }

  .row-thumb {
    width: 40px;
    height: 40px;
    flex-shrink: 0;
    border-radius: var(--radius-md);
    overflow: hidden;
    display: flex;
    align-items: center;
    justify-content: center;
    background: var(--color-bg-tertiary);
    color: var(--color-text-muted);
  }

  .row-main {
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 1px;
    min-width: 0;
  }

  .row-name {
    font-size: 14px;
    font-weight: 600;
    color: var(--color-text-primary);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .row-sub {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    font-size: 12px;
    color: var(--color-text-muted);
  }

  .row-badge {
    padding: 4px 10px;
    font-size: 12px;
    font-weight: 600;
    border-radius: var(--radius-full);
  }

  .status-new { background: var(--color-warning-bg); color: var(--color-warning); }
  .status-read { background: var(--color-bg-tertiary); color: var(--color-text-muted); }
  .status-answered { background: var(--color-success-bg); color: var(--color-success); }
  .status-archived { background: var(--color-bg-tertiary); color: var(--color-text-muted); }

  .row-date {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    font-size: 12px;
    color: var(--color-text-muted);
    white-space: nowrap;
    font-variant-numeric: tabular-nums;
  }

  .empty-mini {
    padding: 24px;
    text-align: center;
    font-size: 14px;
    color: var(--color-text-muted);
  }

  .row-sub.wrap {
    display: block;
    line-height: 1.45;
  }

  .status-published { background: var(--color-success-bg); color: var(--color-success); }
  .status-draft { background: var(--color-bg-tertiary); color: var(--color-text-muted); }

  .visits-summary {
    display: flex;
    align-items: flex-end;
    gap: 14px;
    margin-bottom: 18px;
  }

  .visits-value {
    font-size: 40px;
    line-height: 1;
    color: var(--color-text-primary);
  }

  .visits-meta {
    font-size: 12.5px;
    line-height: 1.5;
    color: var(--color-text-secondary);
  }

  .visits-chart {
    display: grid;
    grid-template-columns: repeat(7, minmax(0, 1fr));
    gap: 8px;
    height: 120px;
    margin: 0 0 18px;
    padding: 0;
    list-style: none;
  }

  .visits-day {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 6px;
    min-width: 0;
  }

  .visits-bar-track {
    flex: 1;
    width: 100%;
    display: flex;
    align-items: flex-end;
  }

  .visits-bar {
    width: 100%;
    border-radius: 8px 8px 4px 4px;
    background: var(--color-primary);
    opacity: 0.85;
    transition: opacity var(--transition-fast);
  }

  .visits-day:hover .visits-bar {
    opacity: 1;
  }

  .visits-label {
    font-size: 11.5px;
    color: var(--color-text-muted);
  }

  .sub-title {
    margin: 0 0 6px;
    font-size: 13px;
    font-weight: 600;
    color: var(--color-text-secondary);
  }

  .top-pages {
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .top-pages li {
    display: flex;
    justify-content: space-between;
    gap: 12px;
    padding: 7px 0;
    border-bottom: 1px solid var(--color-border);
    font-size: 13px;
  }

  .top-pages li:last-child {
    border-bottom: none;
  }

  .top-path {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--color-text-primary);
  }

  .top-count {
    flex-shrink: 0;
    font-variant-numeric: tabular-nums;
    color: var(--color-text-secondary);
  }

  .todo-dot {
    width: 10px;
    height: 10px;
    flex-shrink: 0;
    margin: 0 4px;
    border-radius: 50%;
    background: var(--color-warning);
  }

  :global(.row-arrow) {
    flex-shrink: 0;
    color: var(--color-text-muted);
  }

  .all-clear {
    display: flex;
    align-items: center;
    gap: 10px;
    margin: 0;
    padding: 14px 4px;
    font-size: 14px;
    font-weight: 600;
    color: var(--color-success);
  }

  .news-meta {
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    gap: 2px;
    text-align: right;
  }

  .news-version {
    font-size: 12.5px;
    font-weight: 600;
    color: var(--color-text-secondary);
  }

  .news-installed {
    font-size: 11.5px;
    color: var(--color-text-muted);
  }

  .news {
    display: flex;
    flex-direction: column;
    gap: 12px;
    margin: 0 0 16px;
    padding: 0;
    list-style: none;
  }

  .news li {
    display: flex;
    align-items: flex-start;
    gap: 10px;
    font-size: 13.5px;
    line-height: 1.55;
    color: var(--color-text-secondary);
  }

  .news li :global(svg) {
    flex-shrink: 0;
    margin-top: 3px;
    color: var(--color-text-primary);
  }

  .news strong {
    font-weight: 600;
    color: var(--color-text-primary);
  }

  .news-open {
    min-height: 36px;
  }

  .visually-hidden {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip: rect(0 0 0 0);
    white-space: nowrap;
  }

  @media (max-width: 1280px) {
    .grid {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }

    .stats {
      grid-template-columns: repeat(3, minmax(0, 1fr));
    }
  }

  @media (max-width: 768px) {
    .dashboard {
      padding: 16px;
    }

    .grid {
      grid-template-columns: minmax(0, 1fr);
    }

    .panel.wide {
      grid-column: auto;
    }

    .stats {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }

    .welcome {
      padding: 18px;
    }

    .quick-link {
      flex: 1 1 auto;
      justify-content: center;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .quick-link,
    .stat {
      transition: none;
    }
  }
</style>
