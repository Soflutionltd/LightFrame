<!--
  LIGHTFRAME — Workspace profile
-->
<script lang="ts">
  import { getContext } from 'svelte';
  import LanguageForm from '#lib/components/app/LanguageForm.svelte';
  import MobileDevicesCard from '#lib/components/app/MobileDevicesCard.svelte';
  import PasswordForm from '#lib/components/app/PasswordForm.svelte';
  import TwoFactorSection from '#lib/components/app/TwoFactorSection.svelte';
  import { m } from '#lib/paraglide/messages.js';
  import type { ActionData, PageData } from './$types';

  let { data, form }: { data: PageData; form: ActionData } = $props();

  type AppUser = { id: string; email: string; name?: string | null };

  type AppAuthContext = {
    session: { user: AppUser } | null;
    user: AppUser | null;
    ready: boolean;
  };

  const auth = getContext<AppAuthContext | undefined>('lightframe-app-auth');

  let displayName = $derived(auth?.user?.name?.trim() || auth?.user?.email?.split('@')[0] || '');
  let email = $derived(auth?.user?.email ?? '');
</script>

<svelte:head>
  <title>{m.profile_title()} | Lightframe</title>
</svelte:head>

<div class="workspace-page">
  <h1 class="page-title">{m.profile_title()}</h1>

  <section class="workspace-card">
    <h2 class="card-title">{m.profile_account()}</h2>
    <dl class="meta">
      {#if data.username}
        <div class="meta-row">
          <dt>{m.profile_username()}</dt>
          <dd>{data.username}</dd>
        </div>
      {/if}
      <div class="meta-row">
        <dt>{m.profile_name()}</dt>
        <dd>{displayName}</dd>
      </div>
      {#if email}
        <div class="meta-row">
          <dt>{m.profile_email()}</dt>
          <dd>{email}</dd>
        </div>
      {/if}
    </dl>
    <a href="/app/settings" class="link-settings" data-sveltekit-preload-data="hover">{m.profile_open_settings()} →</a>
  </section>

  <section class="workspace-card">
    <LanguageForm error={form?.localeError ?? null} />
  </section>

  <section class="workspace-card">
    <PasswordForm
      {email}
      error={form && 'passwordError' in form ? form.passwordError : null}
      changed={Boolean(form && 'passwordChanged' in form && form.passwordChanged)}
    />
  </section>

  <section class="workspace-card">
    <TwoFactorSection {email} emailConfigured={data.emailConfigured} authenticators={data.authenticators} />
  </section>

  <section class="workspace-card">
    <MobileDevicesCard devices={data.mobileDevices} />
  </section>
</div>

<style>
  .workspace-page {
    min-height: 100%;
    padding: 32px 32px 64px;
    max-width: 720px;
    margin: 0 auto;
    background: var(--color-bg-secondary);
  }

  .page-title {
    margin: 0 0 28px;
    font-size: 1.75rem;
    font-weight: 700;
    letter-spacing: -0.025em;
    color: var(--color-text-primary);
  }

  .workspace-card + .workspace-card {
    margin-top: 16px;
  }

  .workspace-card {
    background: white;
    border: 1px solid var(--color-border);
    border-radius: 12px;
    padding: 32px;
  }

  .card-title {
    margin: 0 0 8px;
    font-size: 1.125rem;
    font-weight: 700;
    color: var(--color-text-primary);
    letter-spacing: -0.02em;
  }


  .meta {
    margin: 0 0 20px;
    display: flex;
    flex-direction: column;
    gap: 16px;
  }

  .meta-row {
    display: grid;
    gap: 6px;
  }

  .meta-row dt {
    margin: 0;
    font-size: 0.8125rem;
    font-weight: 600;
    color: var(--color-text-secondary);
    text-transform: uppercase;
    letter-spacing: 0.04em;
  }

  .meta-row dd {
    margin: 0;
    font-size: 0.9375rem;
    color: var(--color-text-primary);
  }

  .link-settings {
    font-size: 0.9375rem;
    font-weight: 600;
    color: var(--color-primary);
    text-decoration: none;
  }

  .link-settings:hover {
    text-decoration: underline;
  }
</style>
