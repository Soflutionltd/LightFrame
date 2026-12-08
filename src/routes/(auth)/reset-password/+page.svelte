<!--
  LIGHTFRAME — Mot de passe oublié
  Sans jeton : demande d'un lien par e-mail. Avec un jeton valide : nouveau mot de passe.
  Fonctionne sans JavaScript (actions de formulaire), `use:enhance` évite le rechargement.
-->
<script lang="ts">
  import { enhance } from '$app/forms';
  import { page } from '$app/state';
  import type { Attachment } from 'svelte/attachments';
  import { Mail, Lock, Loader2, Eye, EyeOff } from '#lib/components/icons.js';
  import { loadTurnstile } from '#lib/utils/turnstile-client.js';
  import PasswordRules from '#lib/components/PasswordRules.svelte';
  import { m } from '#lib/paraglide/messages.js';
  import { MAX_PASSWORD, MIN_PASSWORD } from '#lib/utils/password-limits.js';
  import type { ActionData, PageData, SubmitFunction } from './$types';

  let { data, form }: { data: PageData; form: ActionData } = $props();

  /** Repère remplacé par l'adresse en gras, quelle que soit sa place dans la phrase traduite. */
  const EMAIL_SLOT = '\u0000';

  let submitting = $state(false);
  let showPassword = $state(false);
  let password = $state('');
  let confirm = $state('');
  let turnstileFailed = $state(false);
  let widgetId: string | undefined;

  let siteKey = $derived((page.data as { turnstileSiteKey?: string | null }).turnstileSiteKey ?? null);
  let sent = $derived(Boolean(form && 'sent' in form && form.sent));
  let invalidToken = $derived(
    Boolean(data.token) && (!data.accountEmail || Boolean(form && 'invalidToken' in form && form.invalidToken))
  );
  let message = $derived(form && 'message' in form ? form.message : '');
  let emailValue = $derived(form && 'email' in form ? form.email : '');

  function turnstileWidget(key: string): Attachment<HTMLDivElement> {
    return (el) => {
      let cancelled = false;
      loadTurnstile()
        .then((turnstile) => {
          if (cancelled) return;
          widgetId = turnstile.render(el, {
            sitekey: key,
            action: 'password_reset',
            theme: 'auto',
            size: 'flexible',
            appearance: 'interaction-only'
          });
        })
        .catch(() => (turnstileFailed = true));

      return () => {
        cancelled = true;
        if (widgetId) window.turnstile?.remove(widgetId);
        widgetId = undefined;
      };
    };
  }

  const submit: SubmitFunction = () => {
    submitting = true;
    return async ({ update }) => {
      await update({ reset: false });
      submitting = false;
      if (widgetId) window.turnstile?.reset(widgetId);
    };
  };
</script>

<svelte:head>
  <title>{m.auth_reset_page()} | Lightframe</title>
  <meta name="robots" content="noindex" />
  <meta name="referrer" content="no-referrer" />
</svelte:head>

{#if !data.available}
  <h1 class="auth-title">{m.auth_reset_page()}</h1>
  <p class="auth-subtitle">{m.auth_reset_unavailable_body()}</p>
{:else if data.token && !invalidToken}
  <h1 class="auth-title">{m.auth_new_password_title()}</h1>
  <p class="auth-subtitle">{m.auth_new_password_hint({ min: 8 })}</p>

  {#if message}
    <p class="auth-error" role="alert">{message}</p>
  {/if}

  <form
    class="auth-form"
    method="POST"
    action={`?token=${encodeURIComponent(data.token)}&/reset`}
    use:enhance={submit}
  >
    <input type="hidden" name="token" value={data.token} />
    <input type="email" name="username" autocomplete="username" value={data.accountEmail} readonly hidden />
    <div class="field">
      <label class="label" for="reset-password">{m.auth_new_password()}</label>
      <div class="input-wrap">
        <Lock class="input-icon" size={18} aria-hidden="true" />
        <input
          id="reset-password"
          name="password"
          type={showPassword ? 'text' : 'password'}
          autocomplete="new-password"
          class="input"
          minlength={MIN_PASSWORD}
          maxlength={MAX_PASSWORD}
          aria-describedby="reset-rules"
          bind:value={password}
          required
          disabled={submitting}
        />
        <button
          type="button"
          class="toggle-pw"
          onclick={() => (showPassword = !showPassword)}
          aria-controls="reset-password reset-confirm"
          aria-pressed={showPassword}
          aria-label={showPassword ? m.auth_hide_password() : m.auth_show_password()}
        >
          {#if showPassword}<EyeOff size={18} />{:else}<Eye size={18} />{/if}
        </button>
      </div>
    </div>

    <div class="field">
      <label class="label" for="reset-confirm">{m.auth_confirm_password()}</label>
      <div class="input-wrap">
        <Lock class="input-icon" size={18} aria-hidden="true" />
        <input
          id="reset-confirm"
          name="confirm"
          type={showPassword ? 'text' : 'password'}
          autocomplete="new-password"
          class="input"
          minlength={MIN_PASSWORD}
          maxlength={MAX_PASSWORD}
          aria-describedby="reset-rules"
          bind:value={confirm}
          required
          disabled={submitting}
        />
      </div>
    </div>

    <PasswordRules id="reset-rules" {password} {confirm} />

    <button type="submit" class="btn-primary" disabled={submitting}>
      {#if submitting}
        <Loader2 class="spin" size={20} aria-hidden="true" />
        {m.auth_saving()}
      {:else}
        {m.auth_save_password()}
      {/if}
    </button>
  </form>
{:else if invalidToken}
  <h1 class="auth-title">{m.auth_link_expired_title()}</h1>
  <p class="auth-subtitle">{m.auth_link_expired_body({ minutes: 30 })}</p>
  <a class="btn-primary btn-block" href="/reset-password">{m.auth_send_new_link()}</a>
{:else if sent}
  <h1 class="auth-title">{m.auth_check_inbox()}</h1>
  {@const [beforeEmail, afterEmail] = m.auth_reset_sent({ email: EMAIL_SLOT, minutes: 30 }).split(EMAIL_SLOT)}
  <p class="auth-subtitle">{beforeEmail}<strong>{emailValue}</strong>{afterEmail}</p>
  <p class="auth-note">{m.auth_spam_note()}</p>
{:else}
  <h1 class="auth-title">{m.auth_reset_page()}</h1>
  <p class="auth-subtitle">{m.auth_reset_intro()}</p>

  {#if message}
    <p class="auth-error" role="alert">{message}</p>
  {/if}

  <form class="auth-form" method="POST" action="?/request" use:enhance={submit}>
    <div class="field">
      <label class="label" for="reset-email">{m.profile_email()}</label>
      <div class="input-wrap">
        <Mail class="input-icon" size={18} aria-hidden="true" />
        <input
          id="reset-email"
          name="email"
          type="email"
          autocomplete="email"
          class="input"
          placeholder={m.auth_email_placeholder()}
          value={emailValue}
          required
          disabled={submitting}
        />
      </div>
    </div>

    {#if siteKey}
      <div class="turnstile" {@attach turnstileWidget(siteKey)}></div>
      {#if turnstileFailed}
        <p class="auth-note" role="status">{m.auth_turnstile_failed()}</p>
      {/if}
    {/if}

    <button type="submit" class="btn-primary" disabled={submitting}>
      {#if submitting}
        <Loader2 class="spin" size={20} aria-hidden="true" />
        {m.auth_sending()}
      {:else}
        {m.auth_send_reset_link()}
      {/if}
    </button>
  </form>
{/if}

<nav class="auth-links" aria-label={m.auth_links_aria()}>
  <a href="/admin/login">{m.auth_back_to_sign_in()}</a>
</nav>

<style>
  .auth-title {
    margin: 0 0 8px;
    font-size: 1.5rem;
    font-weight: 700;
    letter-spacing: -0.025em;
    color: var(--color-text-primary);
    text-align: center;
  }

  .auth-subtitle {
    margin: 0 auto 28px;
    font-size: 0.9375rem;
    line-height: 1.6;
    color: var(--color-text-secondary);
    text-align: center;
    max-width: 38ch;
    text-wrap: balance;
  }

  .auth-subtitle strong {
    color: var(--color-text-primary);
    font-weight: 600;
    word-break: break-all;
  }

  .auth-note {
    margin: 0;
    font-size: 0.8125rem;
    line-height: 1.6;
    color: var(--color-text-muted);
    text-align: center;
  }

  .auth-error {
    margin: 0 0 20px;
    padding: 12px 14px;
    font-size: 0.875rem;
    color: var(--color-error);
    background: var(--color-error-bg);
    border: 1px solid rgba(239, 68, 68, 0.25);
    border-radius: var(--radius-md);
  }

  .auth-form {
    display: flex;
    flex-direction: column;
    gap: 20px;
  }

  .field {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .label {
    font-size: 0.8125rem;
    font-weight: 600;
    color: var(--color-text-primary);
  }

  .input-wrap {
    position: relative;
    display: flex;
    align-items: center;
  }

  .toggle-pw {
    position: absolute;
    right: 12px;
    top: 50%;
    transform: translateY(-50%);
    background: none;
    border: none;
    color: var(--color-text-muted);
    cursor: pointer;
    padding: 2px;
    display: flex;
    align-items: center;
    transition: color 0.15s;
  }

  .toggle-pw:hover {
    color: var(--color-text-secondary);
  }

  :global(.input-icon) {
    position: absolute;
    left: 14px;
    color: var(--color-text-muted);
    pointer-events: none;
  }

  .input {
    width: 100%;
    padding: 12px 44px 12px 44px;
    font-size: 0.9375rem;
    color: var(--color-text-primary);
    background: var(--color-bg-primary);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    outline: none;
    transition: border-color var(--transition-fast), box-shadow var(--transition-fast);
  }

  .input::placeholder {
    color: var(--color-text-muted);
  }

  .input:hover:not(:disabled) {
    border-color: var(--color-border-hover);
  }

  .input:focus {
    border-color: var(--color-primary);
    box-shadow: 0 0 0 3px var(--color-border-focus);
  }

  .input:disabled {
    opacity: 0.65;
    cursor: not-allowed;
  }

  .turnstile:empty {
    display: none;
  }

  .btn-primary {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 10px;
    margin-top: 4px;
    padding: 14px 20px;
    font-size: 0.9375rem;
    font-weight: 600;
    color: var(--color-on-primary);
    border: none;
    border-radius: var(--radius-md);
    cursor: pointer;
    text-decoration: none;
    background: linear-gradient(135deg, var(--color-primary) 0%, var(--color-primary-dark) 100%);
    box-shadow: var(--shadow-sm);
    transition: transform var(--transition-fast), box-shadow var(--transition-fast), opacity var(--transition-fast);
  }

  .btn-block {
    display: flex;
  }

  .btn-primary:hover:not(:disabled) {
    transform: translateY(-1px);
    box-shadow: var(--shadow-md);
  }

  .btn-primary:disabled {
    opacity: 0.7;
    cursor: not-allowed;
    transform: none;
  }

  :global(.spin) {
    animation: spin 0.8s linear infinite;
  }

  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }

  .auth-links {
    margin-top: 28px;
    display: flex;
    justify-content: center;
    font-size: 0.875rem;
  }

  .auth-links a {
    color: var(--color-primary);
    font-weight: 600;
    text-decoration: none;
  }

  .auth-links a:hover {
    text-decoration: underline;
  }
</style>
