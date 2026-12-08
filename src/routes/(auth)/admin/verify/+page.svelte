<!--
  LIGHTFRAME — Vérification du 2e facteur (au login)
  TOTP par défaut, bascule possible vers code email (OTP) ou code de secours.
-->
<script lang="ts">
  import { goto } from '$app/navigation';
  import { afterSignInPath } from '#lib/utils/after-sign-in.js';
  import { page } from '$app/state';
  import { Loader2, ShieldCheck, Mail, KeyRound } from '#lib/components/icons.js';
  import { oauthPending, twoFactor } from '#lib/auth-client.js';
  import { m } from '#lib/paraglide/messages.js';
  import { authErrorText } from '#lib/utils/auth-errors.js';
  import { TRUST_DEVICE_DAYS } from '#lib/utils/session-timeout.js';
  import type { PageData } from './$types';

  let { data }: { data: PageData } = $props();

  type Mode = 'totp' | 'otp' | 'backup';

  let mode = $state<Mode>('totp');
  let code = $state('');
  let trustDevice = $state(false);
  let loading = $state(false);
  let sending = $state(false);
  let otpSent = $state(false);
  let errorMessage = $state('');
  let infoMessage = $state('');

  function switchMode(next: Mode) {
    if (next === 'otp' && !data.emailConfigured) return;
    mode = next;
    code = '';
    errorMessage = '';
    infoMessage = '';
    otpSent = false;
  }

  async function sendEmailCode() {
    errorMessage = '';
    infoMessage = '';
    sending = true;
    try {
      const { error } = await twoFactor.sendOtp();
      if (error) {
        errorMessage = error.status === 429 ? m.auth_err_rate_limited() : authErrorText(error);
        return;
      }
      otpSent = true;
      infoMessage = m.auth_code_sent();
    } catch {
      errorMessage = m.auth_code_send_failed();
    } finally {
      sending = false;
    }
  }

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    errorMessage = '';
    loading = true;
    const value = code.trim();
    try {
      const res =
        mode === 'totp'
          ? await twoFactor.verifyTotp({ code: value, trustDevice })
          : mode === 'otp'
            ? await twoFactor.verifyOtp({ code: value, trustDevice })
            : await twoFactor.verifyBackupCode({ code: value });
      if (res.error) {
        errorMessage = authErrorText(res.error);
        return;
      }
      // Un assistant IA attend : Better Auth mène lui-même à la page d'autorisation.
      if (oauthPending(page.url.searchParams)) return;
      await goto(afterSignInPath(page.url.searchParams));
    } catch (err) {
      errorMessage = m.auth_err_generic();
    } finally {
      loading = false;
    }
  }
</script>

<svelte:head>
  <title>{m.auth_verify_page()} | Lightframe</title>
</svelte:head>

<div class="lead-mark"><ShieldCheck size={22} /></div>
<h1 class="auth-title">{m.auth_verify_title()}</h1>

{#if mode === 'totp'}
  <p class="auth-subtitle">{m.auth_verify_totp()}</p>
{:else if mode === 'otp'}
  <p class="auth-subtitle">{m.auth_verify_otp()}</p>
{:else}
  <p class="auth-subtitle">{m.auth_verify_backup()}</p>
{/if}

{#if errorMessage}<p class="auth-error" role="alert">{errorMessage}</p>{/if}
{#if infoMessage}<p class="auth-info" role="status">{infoMessage}</p>{/if}

{#if mode === 'otp' && !otpSent}
  <button type="button" class="btn-primary" onclick={sendEmailCode} disabled={sending}>
    {#if sending}<Loader2 class="spin" size={20} /> {m.auth_sending()}{:else}<Mail size={18} /> {m.auth_send_email_code()}{/if}
  </button>
{:else}
  <form class="auth-form" onsubmit={submit}>
    <div class="field">
      <label class="label" for="code">{mode === 'backup' ? m.auth_backup_code() : m.auth_six_digit_code()}</label>
      <input
        id="code"
        class="input code"
        class:backup={mode === 'backup'}
        inputmode={mode === 'backup' ? 'text' : 'numeric'}
        autocomplete="one-time-code"
        placeholder={mode === 'backup' ? 'xxxx-xxxx' : '000000'}
        bind:value={code}
        required
        disabled={loading}
      />
    </div>
    {#if mode !== 'backup'}
      <label class="remember">
        <input type="checkbox" bind:checked={trustDevice} disabled={loading} />
        <span>{m.auth_verify_trust_device({ days: TRUST_DEVICE_DAYS })}</span>
      </label>
    {/if}
    <button type="submit" class="btn-primary" disabled={loading || !code.trim()}>
      {#if loading}<Loader2 class="spin" size={20} /> {m.auth_verifying()}{:else}{m.auth_verify()}{/if}
    </button>
  </form>
{/if}

<nav class="auth-links" aria-label={m.auth_methods_aria()}>
  {#if mode !== 'totp'}<button type="button" class="link" onclick={() => switchMode('totp')}><KeyRound size={14} /> {m.auth_method_app()}</button>{/if}
  {#if mode !== 'otp' && data.emailConfigured}<button type="button" class="link" onclick={() => switchMode('otp')}><Mail size={14} /> {m.auth_method_email()}</button>{/if}
  {#if mode !== 'backup'}<button type="button" class="link" onclick={() => switchMode('backup')}>{m.auth_backup_code()}</button>{/if}
</nav>
{#if !data.emailConfigured}
  <p class="auth-footnote">{m.auth_verify_email_unavailable()}</p>
{/if}

<style>
  .lead-mark {
    display: flex;
    justify-content: center;
    color: var(--color-primary);
    margin-bottom: 10px;
  }
  .auth-title {
    margin: 0 0 8px;
    font-size: 1.5rem;
    font-weight: 700;
    letter-spacing: -0.025em;
    color: var(--color-text-primary);
    text-align: center;
  }
  .auth-subtitle {
    margin: 0 0 24px;
    font-size: 0.9375rem;
    line-height: 1.6;
    color: var(--color-text-secondary);
    text-align: center;
  }
  .auth-error {
    margin: 0 0 16px;
    padding: 12px 14px;
    font-size: 0.875rem;
    color: var(--color-error);
    background: var(--color-error-bg);
    border: 1px solid rgba(239, 68, 68, 0.25);
    border-radius: var(--radius-md);
  }
  .auth-info {
    margin: 0 0 16px;
    padding: 12px 14px;
    font-size: 0.875rem;
    color: var(--color-text-secondary);
    background: var(--color-bg-secondary);
    border: 1px solid var(--color-border);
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
  .input {
    width: 100%;
    padding: 12px 14px;
    color: var(--color-text-primary);
    background: var(--color-bg-primary);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    outline: none;
    transition: border-color var(--transition-fast), box-shadow var(--transition-fast);
  }
  .input:focus {
    border-color: var(--color-primary);
    box-shadow: 0 0 0 3px var(--color-border-focus);
  }
  .input.code {
    text-align: center;
    font-size: 1.5rem;
    font-weight: 700;
    letter-spacing: 0.4em;
  }
  .input.code.backup {
    font-size: 1.1rem;
    letter-spacing: 0.15em;
    font-family: ui-monospace, monospace;
  }
  .remember {
    display: flex;
    align-items: center;
    gap: 10px;
    font-size: 0.875rem;
    color: var(--color-text-secondary);
    cursor: pointer;
    user-select: none;
  }
  .remember input[type='checkbox'] {
    width: 16px;
    height: 16px;
    margin: 0;
    accent-color: var(--color-primary);
    cursor: pointer;
    flex-shrink: 0;
  }
  .remember input[type='checkbox']:disabled {
    cursor: not-allowed;
  }
  .btn-primary {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 10px;
    width: 100%;
    margin-top: 4px;
    padding: 14px 20px;
    font-size: 0.9375rem;
    font-weight: 600;
    color: var(--color-on-primary);
    border: none;
    border-radius: var(--radius-md);
    cursor: pointer;
    background: linear-gradient(135deg, var(--color-primary) 0%, var(--color-primary-dark) 100%);
    box-shadow: var(--shadow-sm);
    transition: transform var(--transition-fast), box-shadow var(--transition-fast), opacity var(--transition-fast);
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
  .auth-links {
    margin-top: 28px;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: center;
    gap: 16px;
    font-size: 0.875rem;
  }
  .link {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    background: none;
    border: none;
    color: var(--color-primary);
    font-weight: 500;
    font-size: 0.875rem;
    cursor: pointer;
    padding: 0;
  }
  .link:hover {
    text-decoration: underline;
  }
  .auth-footnote {
    margin: 14px 0 0;
    font-size: 0.78rem;
    line-height: 1.5;
    color: var(--color-text-muted);
    text-align: center;
  }
  :global(.spin) {
    animation: spin 0.8s linear infinite;
  }
  @keyframes spin {
    to { transform: rotate(360deg); }
  }
</style>
