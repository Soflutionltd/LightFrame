<!--
  LIGHTFRAME — Admin sign in
-->
<script lang="ts">
  import { goto } from '$app/navigation';
  import { afterSignInPath } from '#lib/utils/after-sign-in.js';
  import { page } from '$app/state';
  import { Mail, Lock, Loader2, Eye, EyeOff } from '#lib/components/icons.js';
  import { oauthPending, signIn } from '#lib/auth-client.js';
  import { m } from '#lib/paraglide/messages.js';
  import { authErrorText } from '#lib/utils/auth-errors.js';
  import { recordBrowserActivity, SESSION_IDLE_TIMEOUT_HOURS } from '#lib/utils/session-timeout.js';

  let passwordReset = $derived(page.url.searchParams.get('reset') === '1');
  let invited = $derived(page.url.searchParams.get('invited') === '1');
  let signedOutForIdle = $derived(page.url.searchParams.get('reason') === 'idle');

  let email = $state(page.url.searchParams.get('email') ?? '');
  let password = $state('');
  let showPassword = $state(false);
  let loading = $state(false);
  let errorMessage = $state('');

  async function handleSubmit(event: SubmitEvent) {
    event.preventDefault();
    errorMessage = '';
    loading = true;
    try {
      const { error } = await signIn.email({
        email: email.trim(),
        password
      });
      if (error) {
        errorMessage = authErrorText(error);
        return;
      }
      recordBrowserActivity();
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
  <title>{m.auth_sign_in()} | Lightframe</title>
</svelte:head>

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
    <label class="label" for="login-email">{m.profile_email()}</label>
    <div class="input-wrap">
      <Mail class="input-icon" size={18} aria-hidden="true" />
      <input
        id="login-email"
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
</style>
