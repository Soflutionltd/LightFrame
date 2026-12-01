<!--
  LIGHTFRAME — Autoriser un assistant IA à agir sur le site.
-->
<script lang="ts">
  import { Eye, PenSquare, ShieldCheck, Loader2 } from '#lib/components/icons.js';
  import { untrack } from 'svelte';
  import { page } from '$app/state';
  import { authClient } from '#lib/auth-client.js';
  import { m } from '#lib/paraglide/messages.js';
  import type { PageData } from './$types';

  let { data }: { data: PageData } = $props();

  let submitting = $state<'accept' | 'deny' | null>(null);
  let failed = $state(false);
  /** Réponse remise à l'assistant : son adresse de retour, gardée pour pouvoir la renvoyer. */
  let sent = $state<{ accepted: boolean; url: string } | null>(null);
  let clientName = $derived(data.clientName ?? m.oauth_unknown_client());
  // Aucun site coché d'office, sauf ceux déjà ouverts à cet assistant (nouvel accord du même assistant).
  // Point de départ seulement : ensuite, la personne coche et décoche.
  let chosen = $state<string[]>(untrack(() => [...data.granted]));
  let canAccept = $derived(data.canGrant && chosen.length > 0);

  /** Enregistre les sites cochés : sans eux, l'accord ne donnerait accès à rien. */
  async function saveSites(): Promise<boolean> {
    const response = await fetch(`${page.url.pathname.replace(/\/$/, '')}/sites`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ clientId: data.clientId, siteIds: chosen })
    });
    return response.ok;
  }

  async function answer(accept: boolean) {
    submitting = accept ? 'accept' : 'deny';
    failed = false;
    if (accept && !(await saveSites())) {
      failed = true;
      submitting = null;
      return;
    }
    const { data: outcome, error } = await authClient.oauth2.consent({ accept });
    if (error || !outcome?.url) {
      failed = true;
      submitting = null;
      return;
    }
    // Retour chez l'assistant, avec l'accord ou le refus. Quand ce retour ouvre une application
    // (adresse `claude://…`), le navigateur reste sur cette page : elle dit que c'est fait.
    sent = { accepted: accept, url: outcome.url };
    submitting = null;
    window.location.href = outcome.url;
  }
</script>

<svelte:head>
  <title>{m.oauth_title({ client: clientName })} | Lightframe</title>
</svelte:head>

<h1 class="auth-title">{m.oauth_title({ client: clientName })}</h1>
<p class="auth-subtitle">{m.oauth_subtitle({ client: clientName, site: data.siteHost, email: data.userEmail })}</p>
{#if data.clientHost}
  <p class="origin">{m.oauth_origin({ host: data.clientHost })}</p>
{:else}
  <p class="origin">{m.oauth_unverified()}</p>
{/if}
<p class="origin">{m.oauth_return({ host: data.returnTo })}</p>

<ul class="rights">
  <li><Eye size={18} aria-hidden="true" /> <span>{m.oauth_can_read()}</span></li>
  <li><PenSquare size={18} aria-hidden="true" /> <span>{m.oauth_can_write()}</span></li>
  <li><ShieldCheck size={18} aria-hidden="true" /> <span>{m.oauth_cannot()}</span></li>
</ul>

<fieldset class="sites">
  <legend class="sites-title">{m.oauth_sites_title({ client: clientName })}</legend>
  {#if data.sites.length === 0}
    <p class="sites-hint">{m.oauth_sites_none()}</p>
  {:else}
    <p class="sites-hint">{m.oauth_sites_hint()}</p>
    {#each data.sites as site (site.id)}
      <label class="site">
        <input type="checkbox" value={site.id} bind:group={chosen} disabled={submitting !== null || sent !== null} />
        <span>{site.name}</span>
      </label>
    {/each}
  {/if}
</fieldset>

{#if failed}
  <p class="auth-error" role="alert">{m.oauth_error()}</p>
{/if}

{#if sent}
  <p class="sent" role="status">
    {sent.accepted ? m.oauth_sent_accept({ client: clientName }) : m.oauth_sent_deny({ client: clientName })}
  </p>
  <p class="origin"><a href={sent.url}>{m.oauth_sent_retry()}</a></p>
{:else}
  <div class="actions">
    <button type="button" class="btn-secondary" onclick={() => answer(false)} disabled={submitting !== null}>
      {#if submitting === 'deny'}<Loader2 class="spin" size={18} aria-hidden="true" />{/if}
      {m.oauth_deny()}
    </button>
    <button type="button" class="btn-primary" onclick={() => answer(true)} disabled={submitting !== null || !canAccept}>
      {#if submitting === 'accept'}<Loader2 class="spin" size={18} aria-hidden="true" />{/if}
      {m.oauth_allow()}
    </button>
  </div>
{/if}

<style>
  .sent {
    margin: 0;
    font-size: 14px;
    line-height: 1.6;
    font-weight: 600;
    color: var(--color-text-primary);
  }

  .auth-title {
    margin: 0 0 8px;
    font-size: 22px;
    color: var(--color-text-primary);
  }

  .auth-subtitle {
    margin: 0;
    font-size: 14px;
    line-height: 1.6;
    color: var(--color-text-secondary);
  }

  .origin {
    margin: 6px 0 0;
    font-size: 12.5px;
    color: var(--color-text-muted);
    overflow-wrap: anywhere;
  }

  .rights {
    display: flex;
    flex-direction: column;
    gap: 12px;
    margin: 24px 0;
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

  .sites {
    display: flex;
    flex-direction: column;
    gap: 8px;
    margin: 0 0 24px;
    padding: 0;
    border: none;
  }

  .sites-title {
    margin-bottom: 4px;
    padding: 0;
    font-size: 14px;
    font-weight: 600;
    color: var(--color-text-primary);
  }

  .sites-hint {
    margin: 0 0 4px;
    font-size: 13px;
    line-height: 1.5;
    color: var(--color-text-secondary);
  }

  .site {
    display: flex;
    align-items: center;
    gap: 10px;
    min-height: 44px;
    padding: 0 14px;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    font-size: 14px;
    color: var(--color-text-primary);
    cursor: pointer;
  }

  .site input {
    width: 18px;
    height: 18px;
    margin: 0;
    accent-color: var(--color-text-primary);
  }

  .auth-error {
    margin: 0 0 16px;
    padding: 12px 14px;
    border-radius: var(--radius-md);
    border: 1px solid rgba(180, 35, 24, 0.25);
    background: rgba(180, 35, 24, 0.06);
    font-size: 14px;
    color: var(--color-error);
  }

  .actions {
    display: flex;
    gap: 12px;
  }

  .btn-primary,
  .btn-secondary {
    flex: 1;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    min-height: 46px;
    padding: 0 16px;
    border-radius: var(--radius-full);
    font: inherit;
    font-size: 15px;
    font-weight: 600;
    cursor: pointer;
    transition: opacity var(--transition-fast), background var(--transition-fast);
  }

  .btn-primary {
    border: none;
    background: var(--color-text-primary);
    color: var(--color-bg-primary);
  }

  .btn-secondary {
    border: 1px solid var(--color-border);
    background: transparent;
    color: var(--color-text-primary);
  }

  .btn-primary:hover:not(:disabled) {
    opacity: 0.88;
  }

  .btn-secondary:hover:not(:disabled) {
    background: var(--color-bg-tertiary);
  }

  .btn-primary:disabled,
  .btn-secondary:disabled {
    opacity: 0.6;
    cursor: default;
  }

  :global(.spin) {
    animation: consent-spin 0.9s linear infinite;
  }

  @keyframes consent-spin {
    to {
      transform: rotate(360deg);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    :global(.spin) {
      animation: none;
    }
  }
</style>
