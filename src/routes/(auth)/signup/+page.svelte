<!--
  LIGHTFRAME — Sign up
-->
<script lang="ts">
  import { goto } from '$app/navigation';
  import { Mail, Lock, User, Loader2, Eye, EyeOff } from '#lib/components/icons.js';
  import { signUp } from '#lib/auth-client.js';
  import PasswordRules from '#lib/components/PasswordRules.svelte';
  import { m } from '#lib/paraglide/messages.js';
  import { MAX_PASSWORD, MIN_PASSWORD } from '#lib/utils/password-limits.js';
  import { authErrorText } from '#lib/utils/auth-errors.js';

  let fullName = $state('');
  let email = $state('');
  let password = $state('');
  let showPassword = $state(false);
  let loading = $state(false);
  let errorMessage = $state('');

  async function handleSubmit(event: SubmitEvent) {
    event.preventDefault();
    errorMessage = '';
    loading = true;
    try {
      const trimmed = email.trim();
      const { error } = await signUp.email({
        email: trimmed,
        password,
        name: fullName.trim() || trimmed.split('@')[0] || trimmed
      });
      if (error) {
        errorMessage = authErrorText(error);
        return;
      }
      await goto('/admin/2fa-setup');
    } catch (err) {
      errorMessage = m.auth_err_generic();
    } finally {
      loading = false;
    }
  }
</script>

<svelte:head>
  <title>{m.auth_create_account()} | Lightframe</title>
</svelte:head>

<h1 class="auth-title">{m.auth_create_account()}</h1>
<p class="auth-subtitle">{m.auth_signup_subtitle()}</p>

{#if errorMessage}
  <p class="auth-error" role="alert">{errorMessage}</p>
{/if}

<form class="auth-form" onsubmit={handleSubmit}>
  <div class="field">
    <label class="label" for="signup-name">{m.profile_name()}</label>
    <div class="input-wrap">
      <User class="input-icon" size={18} aria-hidden="true" />
      <input
        id="signup-name"
        name="name"
        type="text"
        autocomplete="name"
        class="input"
        placeholder={m.auth_name_placeholder()}
        bind:value={fullName}
        disabled={loading}
      />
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
        class="input"
        placeholder="••••••••"
        bind:value={password}
        required
        minlength={MIN_PASSWORD}
        maxlength={MAX_PASSWORD}
        aria-describedby="signup-rules"
        disabled={loading}
      />
      <button type="button" class="toggle-pw" onclick={() => showPassword = !showPassword} aria-controls="signup-password" aria-pressed={showPassword} aria-label={showPassword ? m.auth_hide_password() : m.auth_show_password()}>
        {#if showPassword}
          <EyeOff size={18} />
        {:else}
          <Eye size={18} />
        {/if}
      </button>
    </div>
    <PasswordRules id="signup-rules" {password} />
  </div>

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
</style>
