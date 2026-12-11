<!--
  LIGHTFRAME — Admin sign in
-->
<script lang="ts">
  import { goto } from '$app/navigation';
  import { afterSignInPath } from '#lib/utils/after-sign-in.js';
  import { page } from '$app/state';
  import { User, Mail, Lock, Loader2, Eye, EyeOff } from '#lib/components/icons.js';
  import { emailOtp, oauthPending, signIn } from '#lib/auth-client.js';
  import { m } from '#lib/paraglide/messages.js';
  import { authErrorText } from '#lib/utils/auth-errors.js';
  import { rememberPending2faPassword } from '#lib/utils/pending-2fa-password.js';
  import { recordBrowserActivity, SESSION_IDLE_TIMEOUT_HOURS } from '#lib/utils/session-timeout.js';
  import { isEmailIdentifier } from '#lib/utils/user-identity.js';

  const CODE_PATTERN = '[0-9 ]{6,7}';

  let passwordReset = $derived(page.url.searchParams.get('reset') === '1');
  let invited = $derived(page.url.searchParams.get('invited') === '1');
  let signedOutForIdle = $derived(page.url.searchParams.get('reason') === 'idle');

  let identifier = $state(page.url.searchParams.get('username') ?? page.url.searchParams.get('email') ?? '');
  let password = $state('');
  let showPassword = $state(false);
  let loading = $state(false);
  let resending = $state(false);
  let errorMessage = $state('');
  let infoMessage = $state('');
  let needsEmailVerification = $state(false);
  let verifyEmailAddress = $state('');
  let verifyCode = $state('');
  let lastAutoSubmittedCode = $state('');

  async function completeSignIn() {
    const trimmed = identifier.trim();
    const { error } = isEmailIdentifier(trimmed)
      ? await signIn.email({ email: trimmed, password })
      : await signIn.username({ username: trimmed, password });
    if (error) {
      if (error.code === 'EMAIL_NOT_VERIFIED') {
        needsEmailVerification = true;
        verifyEmailAddress = isEmailIdentifier(trimmed) ? trimmed : '';
        verifyCode = '';
        lastAutoSubmittedCode = '';
        errorMessage = '';
        infoMessage = '';
        return;
      }
      errorMessage = authErrorText(error);
      return;
    }
    recordBrowserActivity();
    // Un assistant IA attend : Better Auth mène lui-même à la page d'autorisation.
    if (oauthPending(page.url.searchParams)) return;
    rememberPending2faPassword(password);
    await goto(afterSignInPath(page.url.searchParams));
  }

  async function handleSubmit(event: SubmitEvent) {
    event.preventDefault();
    errorMessage = '';
    infoMessage = '';
    loading = true;
    try {
      await completeSignIn();
    } catch {
      errorMessage = m.auth_err_generic();
    } finally {
      loading = false;
    }
  }

  async function verifyEmailOtpCode() {
    errorMessage = '';
    infoMessage = '';
    const cleaned = verifyCode.replace(/\s+/g, '');
    if (!/^\d{6}$/.test(cleaned)) {
      errorMessage = m.auth_err_code_invalid();
      return;
    }
    const targetEmail = verifyEmailAddress.trim();
    if (!targetEmail) {
      errorMessage = m.auth_email_invalid();
      return;
    }
    loading = true;
    try {
      const { error } = await emailOtp.verifyEmail({ email: targetEmail, otp: cleaned });
      if (error) {
        errorMessage = authErrorText(error);
        return;
      }
      needsEmailVerification = false;
      await completeSignIn();
    } catch {
      errorMessage = m.auth_err_generic();
    } finally {
      loading = false;
    }
  }

  async function handleVerifyEmail(event: SubmitEvent) {
    event.preventDefault();
    await verifyEmailOtpCode();
  }

  function handleVerifyCodeInput() {
    const cleaned = verifyCode.replace(/\s+/g, '');
    if (cleaned.length < 6) {
      lastAutoSubmittedCode = '';
      return;
    }
    if (/^\d{6}$/.test(cleaned) && verifyEmailAddress.trim() && !loading && cleaned !== lastAutoSubmittedCode) {
      lastAutoSubmittedCode = cleaned;
      void verifyEmailOtpCode();
    }
  }

  function backToSignIn() {
    needsEmailVerification = false;
    verifyCode = '';
    lastAutoSubmittedCode = '';
    errorMessage = '';
    infoMessage = '';
  }

  async function handleResendCode() {
    errorMessage = '';
    infoMessage = '';
    const targetEmail = verifyEmailAddress.trim();
    if (!targetEmail) {
      errorMessage = m.auth_email_invalid();
      return;
    }
    resending = true;
    try {
      const { error } = await emailOtp.sendVerificationOtp({
        email: targetEmail,
        type: 'email-verification'
      });
      if (error) {
        errorMessage = authErrorText(error);
        return;
      }
      infoMessage = m.auth_verify_email_resent({ email: targetEmail });
    } catch {
      errorMessage = m.auth_err_generic();
    } finally {
      resending = false;
    }
  }
</script>

<svelte:head>
  <title>{m.auth_sign_in()} | Lightframe</title>
</svelte:head>

{#if needsEmailVerification}
  <h1 class="auth-title">{m.auth_verify_email_title()}</h1>
  <p class="auth-subtitle">
    {#if isEmailIdentifier(identifier) && verifyEmailAddress}
      {m.auth_verify_email_subtitle({ email: verifyEmailAddress })}
    {:else}
      {m.auth_verify_email_required_hint()}
    {/if}
  </p>

  {#if errorMessage}
    <p class="auth-error" role="alert">{errorMessage}</p>
  {:else if infoMessage}
    <p class="auth-success" role="status">{infoMessage}</p>
  {/if}

  <form class="auth-form" onsubmit={handleVerifyEmail}>
    {#if !isEmailIdentifier(identifier)}
      <div class="field">
        <label class="label" for="login-verify-email">{m.auth_verify_email_email_label()}</label>
        <div class="input-wrap">
          <Mail class="input-icon" size={18} aria-hidden="true" />
          <input
            id="login-verify-email"
            name="email"
            type="email"
            autocomplete="email"
            class="input"
            placeholder={m.auth_email_placeholder()}
            bind:value={verifyEmailAddress}
            required
            disabled={loading}
          />
        </div>
      </div>
    {/if}

    <div class="field">
      <label class="label" for="login-verify-code">{m.auth_verify_email_code_label()}</label>
      <div class="input-wrap">
        <Mail class="input-icon" size={18} aria-hidden="true" />
        <input
          id="login-verify-code"
          name="code"
          type="text"
          inputmode="numeric"
          autocomplete="one-time-code"
          pattern={CODE_PATTERN}
          maxlength="7"
          class="input code"
          placeholder="000000"
          bind:value={verifyCode}
          oninput={handleVerifyCodeInput}
          required
          disabled={loading}
        />
      </div>
    </div>

    <button type="submit" class="btn-primary" disabled={loading}>
      {#if loading}
        <Loader2 class="spin" size={20} aria-hidden="true" />
        {m.auth_verifying()}
      {:else}
        {m.auth_verify_email_submit()}
      {/if}
    </button>
  </form>

  <div class="resend">
    <button type="button" class="btn-secondary" onclick={handleResendCode} disabled={loading || resending}>
      {m.auth_verify_email_resend()}
    </button>
    <button type="button" class="btn-link" onclick={backToSignIn} disabled={loading}>
      {m.auth_back_to_sign_in()}
    </button>
  </div>
{:else}
<h1 class="auth-title">{m.auth_sign_in()}</h1>
<p class="auth-subtitle">{m.auth_sign_in_subtitle()}</p>

{#if errorMessage}
  <p class="auth-error" role="alert">{errorMessage}</p>
{:else if signedOutForIdle}
  <p class="auth-info" role="status">{m.auth_idle_signed_out({ hours: SESSION_IDLE_TIMEOUT_HOURS })}</p>
{:else if passwordReset}
  <p class="auth-success" role="status">{m.auth_password_changed()}</p>
{:else if invited}
  <p class="auth-success" role="status">{m.auth_account_created()}</p>
{/if}

<form class="auth-form" onsubmit={handleSubmit}>
  <div class="field">
    <label class="label" for="login-identifier">{m.auth_login_identifier()}</label>
    <div class="input-wrap">
      <User class="input-icon" size={18} aria-hidden="true" />
      <input
        id="login-identifier"
        name="identifier"
        type="text"
        autocomplete="username"
        autocapitalize="none"
        spellcheck="false"
        class="input"
        placeholder={m.auth_login_identifier_placeholder()}
        bind:value={identifier}
        required
        disabled={loading}
      />
    </div>
  </div>

  <div class="field">
    <label class="label" for="login-password">{m.auth_password()}</label>
    <div class="input-wrap">
      <Lock class="input-icon" size={18} aria-hidden="true" />
      <input
        id="login-password"
        name="password"
        type={showPassword ? 'text' : 'password'}
        autocomplete="current-password"
        class="input"
        placeholder="••••••••"
        bind:value={password}
        required
        disabled={loading}
      />
      <button type="button" class="toggle-pw" onclick={() => showPassword = !showPassword} tabindex="-1" aria-label={showPassword ? m.auth_hide_password() : m.auth_show_password()}>
        {#if showPassword}
          <EyeOff size={18} />
        {:else}
          <Eye size={18} />
        {/if}
      </button>
    </div>
  </div>

  <button type="submit" class="btn-primary" disabled={loading}>
    {#if loading}
      <Loader2 class="spin" size={20} aria-hidden="true" />
      {m.auth_signing_in()}
    {:else}
      {m.auth_sign_in()}
    {/if}
  </button>
</form>

<nav class="auth-links" aria-label={m.auth_links_aria()}>
  <a href="/reset-password">{m.auth_forgot_password()}</a>
</nav>
{/if}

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
    margin: 0 0 28px;
    font-size: 0.9375rem;
    line-height: 1.6;
    color: var(--color-text-secondary);
    text-align: center;
    max-width: 36ch;
    margin-left: auto;
    margin-right: auto;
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

  .auth-success {
    margin: 0 0 20px;
    padding: 12px 14px;
    font-size: 0.875rem;
    color: var(--color-success);
    background: var(--color-success-bg);
    border: 1px solid rgba(34, 197, 94, 0.25);
    border-radius: var(--radius-md);
  }

  .auth-info {
    margin: 0 0 20px;
    padding: 12px 14px;
    font-size: 0.875rem;
    color: var(--color-text-secondary);
    background: var(--color-bg-tertiary);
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
    padding: 12px 14px 12px 44px;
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
    flex-wrap: wrap;
    align-items: center;
    justify-content: center;
    gap: 8px;
    font-size: 0.875rem;
  }

  .auth-links a {
    color: var(--color-primary);
    font-weight: 500;
    text-decoration: none;
  }

  .auth-links a:hover {
    text-decoration: underline;
  }

  .input.code {
    font-variant-numeric: tabular-nums;
    letter-spacing: 0.2em;
  }

  .resend {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 10px;
    margin-top: 12px;
  }

  .btn-link {
    background: none;
    border: none;
    padding: 4px 8px;
    font-size: 0.875rem;
    font-weight: 500;
    color: var(--color-primary);
    cursor: pointer;
  }

  .btn-link:hover:not(:disabled) {
    text-decoration: underline;
  }

  .btn-link:disabled {
    opacity: 0.65;
    cursor: not-allowed;
  }

  .btn-secondary {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    padding: 12px 20px;
    font-size: 0.9375rem;
    font-weight: 600;
    color: var(--color-text-primary);
    background: transparent;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    cursor: pointer;
  }

  .btn-secondary:disabled {
    opacity: 0.7;
    cursor: not-allowed;
  }
</style>
