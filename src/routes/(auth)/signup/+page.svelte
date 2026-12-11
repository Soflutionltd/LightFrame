<!--
  LIGHTFRAME — Sign up
-->
<script lang="ts">
  import { goto } from '$app/navigation';
  import { AtSign, Mail, Lock, User, Loader2, Eye, EyeOff } from '#lib/components/icons.js';
  import { emailOtp, signIn, signUp } from '#lib/auth-client.js';
  import PasswordRules from '#lib/components/PasswordRules.svelte';
  import { m } from '#lib/paraglide/messages.js';
  import { MAX_PASSWORD, MIN_PASSWORD, newPasswordError } from '#lib/utils/password-limits.js';
  import { authErrorText } from '#lib/utils/auth-errors.js';
  import { rememberPending2faPassword } from '#lib/utils/pending-2fa-password.js';
  import { MAX_NAME_PART, MAX_USERNAME, MIN_USERNAME, validateUserIdentity } from '#lib/utils/user-identity.js';
  import type { PageData } from './$types';

  let { data }: { data: PageData } = $props();

  const CODE_PATTERN = '[0-9 ]{6,7}';

  let username = $state('');
  let firstName = $state('');
  let lastName = $state('');
  let email = $state('');
  let password = $state('');
  let confirm = $state('');
  let showPassword = $state(false);
  let loading = $state(false);
  let resending = $state(false);
  let errorMessage = $state('');
  let infoMessage = $state('');
  let step = $state<'form' | 'verify'>('form');
  let verificationEmail = $state('');
  let code = $state('');
  let lastAutoSubmittedCode = $state('');

  async function handleSubmit(event: SubmitEvent) {
    event.preventDefault();
    errorMessage = '';
    infoMessage = '';

    const identity = validateUserIdentity({ username, firstName, lastName });
    if (!identity.ok) {
      errorMessage = identity.message;
      return;
    }
    const weak = newPasswordError(password);
    if (weak) {
      errorMessage = weak;
      return;
    }
    if (password !== confirm) {
      errorMessage = m.auth_passwords_mismatch();
      return;
    }

    loading = true;
    try {
      const trimmedEmail = email.trim();
      const payload = {
        email: trimmedEmail,
        password,
        name: identity.value.fullName,
        username: identity.value.username,
        displayUsername: identity.value.displayUsername,
        first_name: identity.value.firstName,
        last_name: identity.value.lastName
      };
      const { error } = await signUp.email(payload as Parameters<typeof signUp.email>[0]);
      if (error) {
        errorMessage = authErrorText(error);
        return;
      }
      if (data.emailConfigured) {
        verificationEmail = trimmedEmail;
        code = '';
        lastAutoSubmittedCode = '';
        step = 'verify';
        return;
      }
      rememberPending2faPassword(password);
      await goto('/admin/2fa-setup');
    } catch {
      errorMessage = m.auth_err_generic();
    } finally {
      loading = false;
    }
  }

  async function verifySignupEmailCode() {
    errorMessage = '';
    infoMessage = '';
    const cleaned = code.replace(/\s+/g, '');
    if (!/^\d{6}$/.test(cleaned)) {
      errorMessage = m.auth_err_code_invalid();
      return;
    }
    loading = true;
    try {
      const { error } = await emailOtp.verifyEmail({
        email: verificationEmail,
        otp: cleaned
      });
      if (error) {
        errorMessage = authErrorText(error);
        return;
      }
      const { error: signInError } = await signIn.email({
        email: verificationEmail,
        password
      });
      if (signInError) {
        errorMessage = authErrorText(signInError);
        return;
      }
      rememberPending2faPassword(password);
      await goto('/admin/2fa-setup');
    } catch {
      errorMessage = m.auth_err_generic();
    } finally {
      loading = false;
    }
  }

  async function handleVerify(event: SubmitEvent) {
    event.preventDefault();
    await verifySignupEmailCode();
  }

  function handleCodeInput() {
    const cleaned = code.replace(/\s+/g, '');
    if (cleaned.length < 6) {
      lastAutoSubmittedCode = '';
      return;
    }
    if (/^\d{6}$/.test(cleaned) && !loading && cleaned !== lastAutoSubmittedCode) {
      lastAutoSubmittedCode = cleaned;
      void verifySignupEmailCode();
    }
  }

  async function handleResend() {
    errorMessage = '';
    infoMessage = '';
    resending = true;
    try {
      const { error } = await emailOtp.sendVerificationOtp({
        email: verificationEmail,
        type: 'email-verification'
      });
      if (error) {
        errorMessage = authErrorText(error);
        return;
      }
      infoMessage = m.auth_verify_email_resent({ email: verificationEmail });
    } catch {
      errorMessage = m.auth_err_generic();
    } finally {
      resending = false;
    }
  }
</script>

<svelte:head>
  <title>{m.auth_create_account()} | Lightframe</title>
</svelte:head>

{#if step === 'verify'}
  <h1 class="auth-title">{m.auth_verify_email_title()}</h1>
  <p class="auth-subtitle">{m.auth_verify_email_subtitle({ email: verificationEmail })}</p>

  {#if errorMessage}
    <p class="auth-error" role="alert">{errorMessage}</p>
  {:else if infoMessage}
    <p class="auth-success" role="status">{infoMessage}</p>
  {/if}

  <form class="auth-form" onsubmit={handleVerify}>
    <div class="field">
      <label class="label" for="signup-email-code">{m.auth_verify_email_code_label()}</label>
      <div class="input-wrap">
        <Mail class="input-icon" size={18} aria-hidden="true" />
        <input
          id="signup-email-code"
          name="code"
          type="text"
          inputmode="numeric"
          autocomplete="one-time-code"
          pattern={CODE_PATTERN}
          maxlength="7"
          class="input code"
          placeholder="000000"
          bind:value={code}
          oninput={handleCodeInput}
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
    <button type="button" class="btn-secondary" onclick={handleResend} disabled={loading || resending}>
      {m.auth_verify_email_resend()}
    </button>
  </div>
{:else}
<h1 class="auth-title">{m.auth_create_account()}</h1>
<p class="auth-subtitle">{m.auth_signup_subtitle()}</p>

{#if errorMessage}
  <p class="auth-error" role="alert">{errorMessage}</p>
{/if}

<form class="auth-form" onsubmit={handleSubmit}>
  <div class="field">
    <label class="label" for="signup-username">{m.auth_username()}</label>
    <div class="input-wrap">
      <AtSign class="input-icon" size={18} aria-hidden="true" />
      <input
        id="signup-username"
        name="username"
        type="text"
        autocomplete="username"
        autocapitalize="none"
        spellcheck="false"
        minlength={MIN_USERNAME}
        maxlength={MAX_USERNAME}
        class="input"
        placeholder={m.auth_username_placeholder()}
        bind:value={username}
        required
        disabled={loading}
      />
    </div>
  </div>

  <div class="name-row">
    <div class="field">
      <label class="label" for="signup-first-name">{m.auth_first_name()}</label>
      <div class="input-wrap">
        <User class="input-icon" size={18} aria-hidden="true" />
        <input
          id="signup-first-name"
          name="firstName"
          type="text"
          autocomplete="given-name"
          maxlength={MAX_NAME_PART}
          class="input"
          bind:value={firstName}
          required
          disabled={loading}
        />
      </div>
    </div>

    <div class="field">
      <label class="label" for="signup-last-name">{m.auth_last_name()}</label>
      <div class="input-wrap">
        <User class="input-icon" size={18} aria-hidden="true" />
        <input
          id="signup-last-name"
          name="lastName"
          type="text"
          autocomplete="family-name"
          maxlength={MAX_NAME_PART}
          class="input"
          bind:value={lastName}
          required
          disabled={loading}
        />
      </div>
    </div>
  </div>

  <div class="field">
    <label class="label" for="signup-email">{m.profile_email()}</label>
    <div class="input-wrap">
      <Mail class="input-icon" size={18} aria-hidden="true" />
      <input
        id="signup-email"
        name="email"
        type="email"
        autocomplete="email"
        class="input"
        placeholder={m.auth_email_placeholder()}
        bind:value={email}
        required
        disabled={loading}
      />
    </div>
  </div>

  <div class="field">
    <label class="label" for="signup-password">{m.auth_password()}</label>
    <div class="input-wrap">
      <Lock class="input-icon" size={18} aria-hidden="true" />
      <input
        id="signup-password"
        name="password"
        type={showPassword ? 'text' : 'password'}
        autocomplete="new-password"
        class="input with-toggle"
        placeholder="••••••••"
        bind:value={password}
        required
        minlength={MIN_PASSWORD}
        maxlength={MAX_PASSWORD}
        aria-describedby="signup-rules"
        disabled={loading}
      />
      <button type="button" class="toggle-pw" onclick={() => showPassword = !showPassword} aria-controls="signup-password signup-confirm" aria-pressed={showPassword} aria-label={showPassword ? m.auth_hide_password() : m.auth_show_password()}>
        {#if showPassword}
          <EyeOff size={18} />
        {:else}
          <Eye size={18} />
        {/if}
      </button>
    </div>
  </div>

  <div class="field">
    <label class="label" for="signup-confirm">{m.auth_confirm_password()}</label>
    <div class="input-wrap">
      <Lock class="input-icon" size={18} aria-hidden="true" />
      <input
        id="signup-confirm"
        name="confirm"
        type={showPassword ? 'text' : 'password'}
        autocomplete="new-password"
        class="input"
        placeholder="••••••••"
        bind:value={confirm}
        required
        minlength={MIN_PASSWORD}
        maxlength={MAX_PASSWORD}
        aria-describedby="signup-rules"
        disabled={loading}
      />
    </div>
  </div>

  <PasswordRules id="signup-rules" {password} {confirm} />

  <button type="submit" class="btn-primary" disabled={loading}>
    {#if loading}
      <Loader2 class="spin" size={20} aria-hidden="true" />
      {m.auth_creating_account()}
    {:else}
      {m.auth_create_account()}
    {/if}
  </button>
</form>

<nav class="auth-links" aria-label={m.auth_links_aria()}>
  <span class="muted">{m.auth_have_account()}</span>
  <a href="/admin">{m.auth_sign_in()}</a>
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

  .auth-form {
    display: flex;
    flex-direction: column;
    gap: 20px;
  }

  .field {
    display: flex;
    flex-direction: column;
    gap: 8px;
    min-width: 0;
  }

  .name-row {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 14px;
  }

  @media (max-width: 480px) {
    .name-row {
      grid-template-columns: 1fr;
    }
  }

  .input.with-toggle {
    padding-right: 44px;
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

  .muted {
    color: var(--color-text-secondary);
  }

  .auth-links a {
    color: var(--color-primary);
    font-weight: 600;
    text-decoration: none;
  }

  .auth-links a:hover {
    text-decoration: underline;
  }

  .auth-success {
    margin: 0 0 20px;
    padding: 12px 14px;
    font-size: 0.875rem;
    color: var(--color-text-primary);
    background: color-mix(in srgb, var(--color-success) 8%, transparent);
    border: 1px solid color-mix(in srgb, var(--color-success) 35%, transparent);
    border-radius: var(--radius-md);
  }

  .input.code {
    font-variant-numeric: tabular-nums;
    letter-spacing: 0.2em;
  }

  .resend {
    display: flex;
    justify-content: center;
    margin-top: 12px;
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
