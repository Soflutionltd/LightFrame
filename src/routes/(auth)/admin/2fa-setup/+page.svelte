<!--
  LIGHTFRAME — Activation obligatoire de la double authentification (TOTP)
  Étape 1 : confirmer le mot de passe → activer le jeton TOTP (1Password, Google Authenticator…)
  Étape 2 : scanner le QR code ou copier la clé manuelle + vérifier un code à 6 chiffres
  Étape 3 : sauvegarder les codes de secours (copie ou .txt) + rappel du secours par e-mail
-->
<script lang="ts">
  import { onMount } from 'svelte';
  import { goto } from '$app/navigation';
  import { afterSignInPath } from '#lib/utils/after-sign-in.js';
  import { page } from '$app/state';
  import QRCode from 'qrcode';
  import { Lock, Loader2, ShieldCheck, Copy, Check, Download, Mail, TriangleAlert } from '#lib/components/icons.js';
  import { twoFactor } from '#lib/auth-client.js';
  import { m } from '#lib/paraglide/messages.js';
  import { authErrorText } from '#lib/utils/auth-errors.js';
  import { consumePending2faPassword } from '#lib/utils/pending-2fa-password.js';
  import type { PageData } from './$types';

  let { data }: { data: PageData } = $props();

  type Step = 'auto' | 'password' | 'verify' | 'backup';

  let suggestedApps = $derived(['1Password', 'Google Authenticator', m.auth_totp_app_apple_passwords(), 'Authy']);

  let step = $state<Step>('password');
  let appName = $state('');
  let password = $state('');
  let code = $state('');
  let lastAutoSubmittedCode = $state('');
  let loading = $state(false);
  let errorMessage = $state('');

  let qrDataUrl = $state('');
  let totpURI = $state('');
  let manualSecret = $state('');
  let backupCodes = $state<string[]>([]);
  let copied = $state(false);
  let secretCopied = $state(false);
  let codesConfirmed = $state(false);

  function extractSecret(uri: string): string {
    try {
      return new URL(uri).searchParams.get('secret') ?? '';
    } catch {
      return '';
    }
  }

  async function enableWithPassword(rawPassword: string) {
    errorMessage = '';
    loading = true;
    try {
      const { data: res, error } = await twoFactor.enable({ password: rawPassword, method: 'totp' });
      if (error || !res) {
        errorMessage = error?.status === 429 ? m.auth_err_rate_limited() : m.auth_enable_failed();
        step = 'password';
        return;
      }
      if (res.method !== 'totp') {
        errorMessage = m.auth_totp_unavailable();
        step = 'password';
        return;
      }
      totpURI = res.totpURI;
      manualSecret = extractSecret(res.totpURI);
      backupCodes = res.backupCodes ?? [];
      qrDataUrl = await QRCode.toDataURL(res.totpURI, { margin: 1, width: 220 });
      code = '';
      lastAutoSubmittedCode = '';
      step = 'verify';
    } catch {
      errorMessage = m.auth_err_generic();
      step = 'password';
    } finally {
      loading = false;
    }
  }

  onMount(() => {
    const rememberedPassword = consumePending2faPassword();
    if (rememberedPassword) {
      step = 'auto';
      void enableWithPassword(rememberedPassword);
    }
  });

  async function enable(event: SubmitEvent) {
    event.preventDefault();
    await enableWithPassword(password);
  }

  async function verifyTotpCode() {
    errorMessage = '';
    const cleaned = code.replace(/\s+/g, '');
    if (!/^\d{6}$/.test(cleaned)) {
      errorMessage = m.auth_err_code_invalid();
      return;
    }
    loading = true;
    try {
      const { error } = await twoFactor.verifyTotp({ code: cleaned });
      if (error) {
        errorMessage = authErrorText(error);
        return;
      }
      // Enregistre le nom choisi (ex. 1Password) ou un nom par défaut sur l'entrée multi-TOTP fraîchement créée.
      const resolvedAppName = appName.trim() || m.profile_2fa_app_default_name();
      await fetch('/api/account/two-factor/authenticators', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'name-initial', name: resolvedAppName })
      }).catch(() => {});
      step = 'backup';
    } catch {
      errorMessage = m.auth_err_generic();
    } finally {
      loading = false;
    }
  }

  async function verify(event: SubmitEvent) {
    event.preventDefault();
    await verifyTotpCode();
  }

  function handleCodeInput() {
    const cleaned = code.replace(/\s+/g, '');
    if (cleaned.length < 6) {
      lastAutoSubmittedCode = '';
      return;
    }
    if (/^\d{6}$/.test(cleaned) && !loading && cleaned !== lastAutoSubmittedCode) {
      lastAutoSubmittedCode = cleaned;
      void verifyTotpCode();
    }
  }

  async function copySecret() {
    if (!manualSecret) return;
    try {
      await navigator.clipboard.writeText(manualSecret);
      secretCopied = true;
      setTimeout(() => (secretCopied = false), 2000);
    } catch {
      errorMessage = m.auth_copy_failed();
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

  function downloadBackup() {
    if (!backupCodes.length) return;
    const lines = [
      `LightFrame - ${m.profile_2fa_title()}`,
      data.email ? `${m.profile_email()}: ${data.email}` : '',
      '',
      ...backupCodes
    ].filter((line, idx) => idx !== 1 || line.length > 0);
    const blob = new Blob([`${lines.join('\n')}\n`], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'lightframe-backup-codes.txt';
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  async function finish() {
    await goto(afterSignInPath(page.url.searchParams));
  }
</script>

<svelte:head>
  <title>{m.auth_secure_title()} | Lightframe</title>
</svelte:head>

<div class="lead-mark"><ShieldCheck size={24} /></div>
<h1 class="auth-title">{m.auth_secure_title()}</h1>

{#if step === 'auto'}
  <p class="auth-subtitle">{m.auth_generating()}</p>
  <div class="auto-loading" role="status" aria-live="polite">
    <Loader2 class="spin" size={24} aria-hidden="true" />
  </div>
{:else if step === 'password'}
  <p class="auth-subtitle">{m.auth_secure_password_step()}</p>

  <div class="apps-note">
    <p>{m.auth_totp_apps_hint()}</p>
  </div>

  {#if errorMessage}<p class="auth-error" role="alert">{errorMessage}</p>{/if}

  <form class="auth-form" onsubmit={enable}>
    <div class="field">
      <label class="label" for="app-name">{m.auth_totp_app_name_label()}</label>
      <input
        id="app-name"
        type="text"
        class="input input-plain"
        maxlength="60"
        placeholder={m.auth_totp_app_name_placeholder()}
        bind:value={appName}
        disabled={loading}
      />
      <div class="app-chips">
        {#each suggestedApps as suggestion (suggestion)}
          <button
            type="button"
            class="chip"
            class:selected={appName.trim() === suggestion}
            onclick={() => (appName = suggestion)}
            disabled={loading}
          >
            {suggestion}
          </button>
        {/each}
      </div>
    </div>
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
  <p class="auth-subtitle">{m.auth_scan_qr_apps()}</p>

  {#if qrDataUrl}
    <div class="qr-wrap">
      <img src={qrDataUrl} alt={m.auth_qr_alt()} width="220" height="220" />
    </div>
  {/if}

  {#if manualSecret}
    <div class="manual-box">
      <span class="manual-label">{m.auth_manual_key_label()}</span>
      <div class="manual-row">
        <code>{manualSecret}</code>
        <button type="button" class="btn-inline" onclick={copySecret}>
          {#if secretCopied}<Check size={14} /> {m.common_copied()}{:else}<Copy size={14} /> {m.common_copy()}{/if}
        </button>
      </div>
    </div>
  {/if}

  <details class="manual">
    <summary>{m.auth_cant_scan()}</summary>
    <p class="manual-uri">{totpURI}</p>
  </details>

  {#if errorMessage}<p class="auth-error" role="alert">{errorMessage}</p>{/if}

  <form class="auth-form" onsubmit={verify}>
    <div class="field">
      <label class="label" for="verify-app-name">{m.auth_totp_app_name_label()}</label>
      <input
        id="verify-app-name"
        type="text"
        class="input input-plain"
        maxlength="60"
        placeholder={m.auth_totp_app_name_placeholder()}
        bind:value={appName}
        disabled={loading}
      />
      <div class="app-chips">
        {#each suggestedApps as suggestion (suggestion)}
          <button
            type="button"
            class="chip"
            class:selected={appName.trim() === suggestion}
            onclick={() => (appName = suggestion)}
            disabled={loading}
          >
            {suggestion}
          </button>
        {/each}
      </div>
    </div>
    <div class="field">
      <label class="label" for="code">{m.auth_six_digit_code()}</label>
      <input
        id="code"
        type="text"
        class="input code"
        inputmode="numeric"
        autocomplete="one-time-code"
        maxlength="7"
        placeholder="000000"
        bind:value={code}
        oninput={handleCodeInput}
        required
        disabled={loading}
      />
    </div>
    <button type="submit" class="btn-primary" disabled={loading || code.replace(/\s+/g, '').length < 6}>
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

  <div class="backup-actions">
    <button type="button" class="btn-ghost" onclick={copyBackup}>
      {#if copied}<Check size={16} /> {m.auth_copied()}{:else}<Copy size={16} /> {m.auth_copy_codes()}{/if}
    </button>
    <button type="button" class="btn-ghost" onclick={downloadBackup}>
      <Download size={16} aria-hidden="true" />
      {m.auth_download_codes()}
    </button>
  </div>

  <div class="fallback-box" class:warn={!data.emailConfigured}>
    {#if data.emailConfigured}
      <Mail size={16} aria-hidden="true" />
      <span>{m.auth_email_fallback_ok({ email: data.email })}</span>
    {:else}
      <TriangleAlert size={16} aria-hidden="true" />
      <span>{m.auth_email_fallback_missing()}</span>
    {/if}
  </div>

  <label class="confirm-check">
    <input type="checkbox" bind:checked={codesConfirmed} />
    <span>{m.auth_backup_confirm_saved()}</span>
  </label>

  {#if errorMessage}<p class="auth-error" role="alert">{errorMessage}</p>{/if}

  <button type="button" class="btn-primary" disabled={!codesConfirmed} onclick={finish}>{m.auth_codes_saved()}</button>
{/if}

<style>
  .lead-mark {
    display: flex;
    justify-content: center;
    color: var(--color-primary);
    margin-bottom: 10px;
  }
  .auto-loading {
    display: flex;
    justify-content: center;
    padding: 20px 0 12px;
    color: var(--color-primary);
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
    margin: 0 0 20px;
    font-size: 0.9375rem;
    line-height: 1.6;
    color: var(--color-text-secondary);
    text-align: center;
  }
  .apps-note {
    margin: 0 0 20px;
    padding: 12px 14px;
    border-radius: var(--radius-md);
    border: 1px solid var(--color-border);
    background: var(--color-bg-secondary);
    font-size: 0.8125rem;
    line-height: 1.55;
    color: var(--color-text-secondary);
    text-align: center;
  }
  .apps-note p {
    margin: 0;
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
  .input-plain {
    padding-left: 14px;
  }
  .app-chips {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin-top: 2px;
  }
  .chip {
    padding: 5px 10px;
    border-radius: 999px;
    border: 1px solid var(--color-border);
    background: var(--color-bg-secondary);
    color: var(--color-text-secondary);
    font-size: 0.75rem;
    font-weight: 500;
    cursor: pointer;
    transition: border-color var(--transition-fast), color var(--transition-fast), background var(--transition-fast);
  }
  .chip:hover:not(:disabled) {
    border-color: var(--color-primary);
    color: var(--color-text-primary);
  }
  .chip.selected {
    border-color: var(--color-primary);
    background: color-mix(in srgb, var(--color-primary) 12%, transparent);
    color: var(--color-primary);
    font-weight: 600;
  }
  .qr-wrap {
    display: flex;
    justify-content: center;
    margin-bottom: 14px;
  }
  .qr-wrap img {
    border-radius: var(--radius-md);
    border: 1px solid var(--color-border);
    background: #fff;
    padding: 8px;
  }
  .manual-box {
    display: flex;
    flex-direction: column;
    gap: 6px;
    margin-bottom: 12px;
    padding: 10px 12px;
    border-radius: var(--radius-md);
    border: 1px solid var(--color-border);
    background: var(--color-bg-secondary);
  }
  .manual-label {
    font-size: 0.75rem;
    font-weight: 600;
    color: var(--color-text-secondary);
  }
  .manual-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }
  .manual-row code {
    font-family: ui-monospace, monospace;
    font-size: 0.8125rem;
    color: var(--color-text-primary);
    word-break: break-all;
  }
  .btn-inline {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    flex-shrink: 0;
    padding: 6px 10px;
    border-radius: var(--radius-md);
    border: 1px solid var(--color-border);
    background: var(--color-bg-primary);
    color: var(--color-text-primary);
    font-size: 0.75rem;
    font-weight: 600;
    cursor: pointer;
  }
  .manual {
    margin-bottom: 16px;
    font-size: 0.8125rem;
    color: var(--color-text-secondary);
  }
  .manual summary {
    cursor: pointer;
    text-align: center;
  }
  .manual-uri {
    margin: 10px 0 0;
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
    margin-bottom: 14px;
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
  .backup-actions {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 8px;
    margin-bottom: 14px;
  }
  .fallback-box {
    display: flex;
    align-items: flex-start;
    gap: 10px;
    margin-bottom: 14px;
    padding: 10px 12px;
    border-radius: var(--radius-md);
    border: 1px solid color-mix(in srgb, var(--color-success) 35%, transparent);
    background: color-mix(in srgb, var(--color-success) 8%, transparent);
    font-size: 0.8125rem;
    line-height: 1.5;
    color: var(--color-text-primary);
  }
  .fallback-box.warn {
    border-color: color-mix(in srgb, var(--color-warning) 35%, transparent);
    background: color-mix(in srgb, var(--color-warning) 10%, transparent);
  }
  .confirm-check {
    display: flex;
    align-items: flex-start;
    gap: 10px;
    margin-bottom: 16px;
    font-size: 0.8125rem;
    line-height: 1.45;
    color: var(--color-text-primary);
    cursor: pointer;
  }
  .confirm-check input {
    margin-top: 2px;
    width: 16px;
    height: 16px;
    accent-color: var(--color-primary);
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
    opacity: 0.55;
    cursor: not-allowed;
    transform: none;
  }
  .btn-ghost {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    width: 100%;
    padding: 11px 14px;
    font-size: 0.8125rem;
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
