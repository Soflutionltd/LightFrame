<!--
  LIGHTFRAME — Onboarding 2FA (obligatoire)
  Étape 1 : confirmer le mot de passe → activer le TOTP
  Étape 2 : scanner le QR code + vérifier un code à 6 chiffres
  Étape 3 : sauvegarder les codes de secours
-->
<script lang="ts">
  import { goto } from '$app/navigation';
  import QRCode from 'qrcode';
  import { Lock, Loader2, ShieldCheck, Copy, Check } from '#lib/components/icons.js';
  import { twoFactor } from '#lib/auth-client.js';
  import { m } from '#lib/paraglide/messages.js';
  import { authErrorText } from '#lib/utils/auth-errors.js';

  type Step = 'password' | 'verify' | 'backup';

  let step = $state<Step>('password');
  let password = $state('');
  let code = $state('');
  let loading = $state(false);
  let errorMessage = $state('');

  let qrDataUrl = $state('');
  let totpURI = $state('');
  let backupCodes = $state<string[]>([]);
  let copied = $state(false);

  async function enable(event: SubmitEvent) {
    event.preventDefault();
    errorMessage = '';
    loading = true;
    try {
      const { data, error } = await twoFactor.enable({ password, method: 'totp' });
      if (error || !data) {
        errorMessage = error?.status === 429 ? m.auth_err_rate_limited() : m.auth_enable_failed();
        return;
      }
      // Cette page configure une application d'authentification (QR code), pas le code par email.
      if (data.method !== 'totp') {
        errorMessage = m.auth_totp_unavailable();
        return;
      }
      totpURI = data.totpURI;
      backupCodes = data.backupCodes ?? [];
      qrDataUrl = await QRCode.toDataURL(data.totpURI, { margin: 1, width: 220 });
      step = 'verify';
    } catch (err) {
      errorMessage = m.auth_err_generic();
    } finally {
      loading = false;
    }
  }

  async function verify(event: SubmitEvent) {
    event.preventDefault();
    errorMessage = '';
    loading = true;
    try {
      const { error } = await twoFactor.verifyTotp({ code: code.trim() });
      if (error) {
        errorMessage = authErrorText(error);
        return;
      }
      step = 'backup';
    } catch (err) {
      errorMessage = m.auth_err_generic();
    } finally {
      loading = false;
    }
  }

  async function copyBackup() {
    try {
      await navigator.clipboard.writeText(backupCodes.join('\n'));
      copied = true;
      setTimeout(() => (copied = false), 2000);
    } catch {
      errorMessage = m.auth_copy_failed();
    }
  }

  async function finish() {
      await goto('/app');
  }
</script>

<svelte:head>
  <title>{m.auth_secure_title()} | Lightframe</title>
</svelte:head>

<div class="lead-mark"><ShieldCheck size={22} /></div>
<h1 class="auth-title">{m.auth_secure_title()}</h1>

{#if step === 'password'}
  <p class="auth-subtitle">{m.auth_secure_password_step()}</p>

  {#if errorMessage}<p class="auth-error" role="alert">{errorMessage}</p>{/if}

  <form class="auth-form" onsubmit={enable}>
    <div class="field">
      <label class="label" for="pw">{m.auth_password()}</label>
      <div class="input-wrap">
        <Lock class="input-icon" size={18} aria-hidden="true" />
        <input id="pw" type="password" autocomplete="current-password" class="input" placeholder="••••••••" bind:value={password} required disabled={loading} />
      </div>
    </div>
    <button type="submit" class="btn-primary" disabled={loading || !password}>
      {#if loading}<Loader2 class="spin" size={20} /> {m.auth_generating()}{:else}{m.auth_continue()}{/if}
    </button>
  </form>
{:else if step === 'verify'}
  <p class="auth-subtitle">{m.auth_scan_qr()}</p>

  {#if qrDataUrl}
    <div class="qr-wrap">
      <img src={qrDataUrl} alt={m.auth_qr_alt()} width="220" height="220" />
    </div>
  {/if}

  <details class="manual">
    <summary>{m.auth_cant_scan()}</summary>
    <p class="manual-uri">{totpURI}</p>
  </details>

  {#if errorMessage}<p class="auth-error" role="alert">{errorMessage}</p>{/if}

  <form class="auth-form" onsubmit={verify}>
    <div class="field">
      <label class="label" for="code">{m.auth_six_digit_code()}</label>
      <input id="code" class="input code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="000000" bind:value={code} required disabled={loading} />
    </div>
    <button type="submit" class="btn-primary" disabled={loading || code.trim().length < 6}>
      {#if loading}<Loader2 class="spin" size={20} /> {m.auth_verifying()}{:else}{m.auth_enable_2fa()}{/if}
    </button>
  </form>
{:else}
  <p class="auth-subtitle">{m.auth_backup_intro()}</p>

  <div class="backup-grid">
    {#each backupCodes as bc (bc)}
      <span class="backup-code">{bc}</span>
    {/each}
  </div>

  <button type="button" class="btn-ghost" onclick={copyBackup}>
    {#if copied}<Check size={16} /> {m.auth_copied()}{:else}<Copy size={16} /> {m.auth_copy_codes()}{/if}
  </button>

  {#if errorMessage}<p class="auth-error" role="alert">{errorMessage}</p>{/if}

  <button type="button" class="btn-primary" onclick={finish}>{m.auth_codes_saved()}</button>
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
  :global(.input-icon) {
    position: absolute;
    left: 14px;
    color: var(--color-text-muted);
    pointer-events: none;
  }
  .input {
    width: 100%;
    padding: 12px 14px 12px 44px;
    font-size: 0.9375rem;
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
    padding-left: 14px;
    text-align: center;
    font-size: 1.5rem;
    font-weight: 700;
    letter-spacing: 0.4em;
  }
  .qr-wrap {
    display: flex;
    justify-content: center;
    margin-bottom: 16px;
  }
  .qr-wrap img {
    border-radius: var(--radius-md);
    border: 1px solid var(--color-border);
    background: #fff;
    padding: 8px;
  }
  .manual {
    margin-bottom: 20px;
    font-size: 0.8125rem;
    color: var(--color-text-secondary);
  }
  .manual summary {
    cursor: pointer;
    text-align: center;
  }
  .manual-uri {
    margin: 12px 0 0;
    padding: 10px 12px;
    font-family: ui-monospace, monospace;
    font-size: 0.75rem;
    word-break: break-all;
    background: var(--color-bg-secondary);
    border-radius: var(--radius-md);
    color: var(--color-text-primary);
  }
  .backup-grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 8px;
    margin-bottom: 16px;
  }
  .backup-code {
    padding: 10px 12px;
    font-family: ui-monospace, monospace;
    font-size: 0.875rem;
    text-align: center;
    letter-spacing: 0.05em;
    color: var(--color-text-primary);
    background: var(--color-bg-secondary);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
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
  .btn-ghost {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    width: 100%;
    margin-bottom: 16px;
    padding: 12px 20px;
    font-size: 0.875rem;
    font-weight: 600;
    color: var(--color-text-primary);
    background: var(--color-bg-primary);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    cursor: pointer;
    transition: background var(--transition-fast);
  }
  .btn-ghost:hover {
    background: var(--color-bg-secondary);
  }
  :global(.spin) {
    animation: spin 0.8s linear infinite;
  }
  @keyframes spin {
    to { transform: rotate(360deg); }
  }
</style>
