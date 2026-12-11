<!--
  LIGHTFRAME - Accord donné à un assistant IA : ce qu'il demande à mettre en ligne, accepter ou refuser.
-->
<script lang="ts">
  import { enhance } from '$app/forms';
  import { page } from '$app/state';
  import { AppTopbar } from '#lib/components/app/index.js';
  import { ArrowLeft, CircleCheck, ExternalLink, ShieldCheck } from '#lib/components/icons.js';
  import { approvalHeadline, type ApprovalMenu } from '#lib/utils/mcp-approval.js';
  import { m } from '#lib/paraglide/messages.js';
  import type { ActionData, PageData } from './$types';

  let { data, form }: { data: PageData; form: ActionData } = $props();

  let siteId = $derived(page.params.siteId ?? '');
  let details = $derived(data.details);
  /** Écran « Connecter une IA », dans l'adresse en cours (installation à un ou plusieurs sites). */
  let connectPath = $derived(page.url.pathname.replace(/\/approve\/[^/]+\/?$/, ''));
  /** Racine de l'administration du site, pour ouvrir le brouillon dont la demande parle. */
  let adminPath = $derived(connectPath.replace(/\/connect$/, ''));
  let menus = $derived<ApprovalMenu[]>(details.kind === 'menu_create' || details.kind === 'settings_publish' ? details.menus : []);
  let styles = $derived(details.kind === 'settings_publish' ? details.styles : null);
  /** Libellés de l'écran Apparence ; une couleur sans libellé garde son nom. */
  const COLOR_LABELS: Record<string, () => string> = {
    primary: m.styles_c_primary,
    accent: m.styles_c_accent,
    background: m.styles_c_background,
    text: m.styles_c_text,
    muted: m.styles_c_muted,
    border: m.styles_c_border
  };
  let styleRows = $derived(
    styles
      ? [
          ...Object.entries(styles.colors).flatMap(([name, value]) => (value ? [{ name, label: COLOR_LABELS[name]?.() ?? name, value, color: true }] : [])),
          ...(styles.fonts.heading ? [{ name: 'heading', label: m.styles_headings(), value: styles.fonts.heading, color: false }] : []),
          ...(styles.fonts.body ? [{ name: 'body', label: m.styles_body(), value: styles.fonts.body, color: false }] : []),
          ...(styles.border_radius ? [{ name: 'radius', label: m.styles_radius(), value: styles.border_radius, color: false }] : [])
        ]
      : []
  );
</script>

<svelte:head>
  <title>{m.apv_title()} | Lightframe</title>
</svelte:head>

<AppTopbar title={m.apv_title()} description={m.apv_intro()} {siteId} siteSlug={data.siteSlug} monoSite={data.monoSite} />

<div class="approval-page">
  <a class="back" href={connectPath}><ArrowLeft size={16} aria-hidden="true" /> {m.nav_connect_ai()}</a>

  <section class="card" aria-labelledby="apv-headline">
    <h2 id="apv-headline" class="headline"><ShieldCheck size={20} weight="duotone" aria-hidden="true" /> {approvalHeadline(details)}</h2>

    {#if details.kind === 'page_publish'}
      <p class="line">{details.hosts.length ? m.apv_links({ hosts: details.hosts.join(', ') }) : m.apv_no_links()}</p>
      <a class="preview" href={`${adminPath}/editor?page=${encodeURIComponent(details.pageId)}`} target="_blank" rel="noopener">{m.apv_preview_page()} <ExternalLink size={15} aria-hidden="true" /></a>
    {:else if details.kind === 'page_delete'}
      {#if details.online}<p class="line">{m.apv_delete_online()}</p>{/if}
      <p class="line">{m.apv_delete_final()}</p>
    {:else if details.kind === 'redirect_add'}
      <p class="line">{details.temporary ? m.seo_temporary_hint() : m.seo_permanent_hint()}</p>
      {#if details.replaces}<p class="line">{m.seo_check_replaces({ to: details.replaces })}</p>{/if}
    {:else if details.kind === 'post_publish'}
      <a class="preview" href={`${adminPath}/blog/${encodeURIComponent(details.postId)}`} target="_blank" rel="noopener">{m.apv_preview_post()} <ExternalLink size={15} aria-hidden="true" /></a>
    {:else if details.kind === 'page_settings'}
      <ul class="list">
        {#if details.changes.title}<li>{m.apv_new_title({ value: details.changes.title })}</li>{/if}
        {#if details.changes.slug}<li>{m.apv_new_slug({ value: details.changes.slug })}</li>{/if}
        {#if details.changes.seo?.title !== undefined}<li>{m.apv_seo_title({ value: details.changes.seo.title })}</li>{/if}
        {#if details.changes.seo?.description !== undefined}<li>{m.apv_seo_description({ value: details.changes.seo.description })}</li>{/if}
        {#if details.changes.seo?.noindex !== undefined}<li>{details.changes.seo.noindex ? m.apv_noindex_on() : m.apv_noindex_off()}</li>{/if}
      </ul>
    {:else if details.kind === 'extension_action'}
      <p class="line">{details.summary}</p>
    {:else if details.kind === 'extension_code_publish'}
      <p class="line">{details.summary}</p>
      <div class="links-row">
        {#if details.previewUrl}
          <a class="preview" href={details.previewUrl} target="_blank" rel="noopener noreferrer">{m.apv_open_preview()} <ExternalLink size={15} aria-hidden="true" /></a>
        {/if}
        {#if details.prUrl}
          <a class="preview" href={details.prUrl} target="_blank" rel="noopener noreferrer">{m.apv_open_pr()} <ExternalLink size={15} aria-hidden="true" /></a>
        {/if}
      </div>
    {:else if details.kind === 'extension_code_rollback'}
      <p class="line">{details.summary}</p>
    {:else if details.kind === 'site_settings_update' || details.kind === 'connector_call'}
      <p class="line">{details.summary}</p>
    {:else if details.kind === 'post_delete'}
      {#if details.online}<p class="line">{m.apv_delete_online()}</p>{/if}
      <p class="line">{m.apv_delete_final()}</p>
    {:else if details.kind === 'media_delete' || details.kind === 'menu_delete' || details.kind === 'redirect_delete'}
      <p class="line">{m.apv_delete_final()}</p>
    {/if}

    {#if styleRows.length}
      <h3 class="subhead">{m.apv_styles()}</h3>
      <ul class="list styles">
        {#each styleRows as row (row.name)}
          <li>
            {#if row.color}<span class="swatch" style:background-color={row.value} aria-hidden="true"></span>{/if}
            <span>{row.label}</span>
            <span class="mono muted">{row.value}</span>
          </li>
        {/each}
      </ul>
    {/if}

    {#each menus as menu (menu.slug)}
      <h3 class="subhead">{m.apv_menu({ slug: menu.slug })}</h3>
      <ul class="list">
        {#each menu.items as item, index (index)}
          <li style:padding-left={`${item.depth * 20}px`}><span>{item.label}</span> <span class="mono muted">{item.url}</span></li>
        {/each}
      </ul>
    {/each}

    {#if details.kind === 'menu_create' || details.kind === 'settings_publish'}
      <p class="line">{m.apv_everywhere()}</p>
    {/if}

    {#if form?.message}
      <p class="notice" role="alert">{form.message}</p>
    {:else if data.status === 'pending'}
      <div class="actions">
        <form method="POST" action="?/refuse" use:enhance>
          <button type="submit" class="btn btn-secondary">{m.apv_refuse()}</button>
        </form>
        <form method="POST" action="?/accept" use:enhance>
          <button type="submit" class="btn btn-primary">{m.apv_accept()}</button>
        </form>
      </div>
    {:else if data.status === 'approved' || data.status === 'used'}
      <p class="notice done" role="status"><CircleCheck size={18} weight="fill" aria-hidden="true" /> {m.apv_accepted()}</p>
    {:else if data.status === 'denied'}
      <p class="notice" role="status">{m.apv_refused()}</p>
    {:else}
      <p class="notice" role="status">{m.apv_expired()}</p>
    {/if}
  </section>
</div>

<style>
  .approval-page {
    display: flex;
    flex-direction: column;
    gap: 16px;
    padding: 32px 24px;
    max-width: 820px;
  }

  .back {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    align-self: flex-start;
    min-height: 44px;
    font-size: 14px;
    color: var(--color-text-secondary);
    text-decoration: none;
  }

  .back:hover {
    color: var(--color-text-primary);
  }

  .card {
    padding: 24px;
    border-radius: var(--radius-2xl);
    background: var(--glass-bg);
    border: 1px solid var(--glass-border);
    box-shadow: inset 0 1px 0 var(--glass-highlight);
  }

  .headline {
    display: flex;
    align-items: flex-start;
    gap: 10px;
    margin: 0 0 12px;
    font-size: 18px;
    line-height: 1.4;
    color: var(--color-text-primary);
    overflow-wrap: anywhere;
  }

  .headline :global(svg) {
    flex-shrink: 0;
    margin-top: 3px;
  }

  .preview {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-height: 44px;
    font-size: 14px;
    font-weight: 600;
    color: var(--color-text-primary);
    text-decoration: underline;
    text-underline-offset: 3px;
  }

  .links-row {
    display: flex;
    flex-wrap: wrap;
    gap: 16px;
  }

  .subhead {
    margin: 20px 0 8px;
    font-size: 14px;
    font-weight: 600;
    color: var(--color-text-primary);
  }

  .line {
    margin: 0 0 8px;
    font-size: 14px;
    line-height: 1.6;
    color: var(--color-text-secondary);
    overflow-wrap: anywhere;
  }

  .list {
    display: flex;
    flex-direction: column;
    gap: 6px;
    margin: 0 0 8px;
    padding: 0;
    list-style: none;
    font-size: 14px;
    line-height: 1.5;
    color: var(--color-text-primary);
  }

  .list li {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    overflow-wrap: anywhere;
  }

  .swatch {
    width: 16px;
    height: 16px;
    border-radius: 50%;
    border: 1px solid var(--color-border);
  }

  .mono {
    font-family: var(--font-mono, ui-monospace, monospace);
    font-size: 13px;
  }

  .muted {
    color: var(--color-text-secondary);
  }

  .actions {
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: 10px;
    margin-top: 24px;
  }

  .btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-height: 44px;
    padding: 0 20px;
    border-radius: var(--radius-full);
    font: inherit;
    font-size: 14px;
    font-weight: 600;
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

  .notice {
    display: flex;
    align-items: center;
    gap: 8px;
    margin: 24px 0 0;
    padding: 14px 18px;
    border-radius: 12px;
    border: 1px solid var(--color-border);
    background: var(--color-bg-tertiary);
    font-size: 14px;
    color: var(--color-text-primary);
  }

  .notice.done :global(svg) {
    flex-shrink: 0;
    color: var(--color-success);
  }
</style>
