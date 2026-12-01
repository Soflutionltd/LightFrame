<!--
  LIGHTFRAME - New site
  Create site + default homepage — Svelte 5 runes
-->
<script lang="ts">
  import { goto } from '$app/navigation';
  import { page } from '$app/state';
  import { m } from '#lib/paraglide/messages.js';
  import { getLocale } from '#lib/i18n.js';
  import { languageAutonym } from '#lib/content-i18n/public-text.js';
  import { SITE_LANGUAGES, isSiteLanguage, type SiteLanguage } from '#lib/utils/site-settings.js';
  import { ArrowLeft, Loader2 } from '#lib/components/icons.js';

  function slugifyFromName(name: string): string {
    const raw = name
      .trim()
      .toLowerCase()
      .normalize('NFD')
      .replace(/\p{M}/gu, '')
      .replace(/[^a-z0-9\s-]/g, '')
      .replace(/\s+/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '');
    return raw || 'site';
  }

  let siteName = $state('');
  let siteSlug = $state('');
  let slugTouched = $state(false);
  let submitting = $state(false);
  let formError = $state<string | null>(null);
  /** Langue du site : celle du compte par défaut ; la page d'accueil créée est écrite dans cette langue. */
  const accountLocale = getLocale();
  let siteLanguage = $state<SiteLanguage>(isSiteLanguage(accountLocale) ? accountLocale : 'fr');

  $effect(() => {
    const name = siteName;
    if (!slugTouched) {
      siteSlug = slugifyFromName(name);
    }
  });

  async function handleSubmit(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    formError = null;

    const name = siteName.trim();
    const slug = siteSlug.trim().toLowerCase() || slugifyFromName(name);

    if (!name) {
      formError = m.setup_err_name();
      return;
    }
    if (!slug) {
      formError = m.newsite_err_slug();
      return;
    }

    submitting = true;
    try {
      const res = await fetch('/api/sites', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name, slug, language: siteLanguage })
      });
      const body = (await res.json().catch(() => ({}))) as { id?: string; message?: string };
      if (!res.ok || !body.id) throw new Error(body.message || m.setup_create_failed());
      await goto(`/app/sites/${body.id}`);
    } catch (e) {
      formError = e instanceof Error ? e.message : m.setup_create_failed();
    } finally {
      submitting = false;
    }
  }
</script>

<svelte:head>
  <title>{m.ws_new_site()} — Lightframe</title>
</svelte:head>

<div class="page">
  <div class="page-body">
    <a href="/app" class="back-link">
      <ArrowLeft size={18} />
      {m.newsite_back()}
    </a>

    <header class="page-intro">
      <h1 class="page-intro-title">{m.ws_new_site()}</h1>
      <p class="page-intro-desc">{m.newsite_desc()}</p>
    </header>

    <div class="form-card glass-card">
      <form class="site-form" onsubmit={handleSubmit}>
        <div class="form-header">
          <h2 class="form-title">{m.newsite_form_title()}</h2>
          <p class="form-lead">
            {m.newsite_slug_lead()}
            <span class="mono">{page.url.origin}/sites/{siteSlug || 'slug'}</span>
          </p>
        </div>

        <div class="fields">
          <label class="field">
            <span class="label">{m.set_name()}</span>
            <input
              type="text"
              name="name"
              class="input"
              placeholder={m.setup_name_ph()}
              autocomplete="organization"
              bind:value={siteName}
            />
          </label>

          <label class="field">
            <span class="label">{m.common_slug()}</span>
            <input
              type="text"
              name="slug"
              class="input mono"
              placeholder="studio-lumiere"
              bind:value={siteSlug}
              oninput={() => {
                slugTouched = true;
              }}
            />
          </label>

          <label class="field">
            <span class="label">{m.set_language()}</span>
            <select name="language" class="input" bind:value={siteLanguage}>
              {#each SITE_LANGUAGES as language (language.id)}
                <option value={language.id}>{languageAutonym(language.id)}</option>
              {/each}
            </select>
          </label>
        </div>

        {#if formError}
          <p class="form-error" role="alert">{formError}</p>
        {/if}

        <button type="submit" class="btn btn-primary submit-btn" disabled={submitting}>
          {#if submitting}
            <Loader2 size={20} class="spin" />
            {m.setup_creating()}
          {:else}
            {m.newsite_create()}
          {/if}
        </button>
      </form>
    </div>
  </div>
</div>

<style>
  .page {
    flex: 1;
    min-height: 100%;
    background: var(--color-bg-secondary);
  }

  .page-body {
    max-width: 600px;
    margin: 0 auto;
    padding: 28px 24px 80px;
  }

  .page-intro {
    margin-bottom: 24px;
  }

  .page-intro-title {
    margin: 0 0 8px;
    font-size: 1.75rem;
    font-weight: 700;
    letter-spacing: -0.025em;
    color: var(--color-text-primary);
  }

  .page-intro-desc {
    margin: 0;
    font-size: 0.9375rem;
    line-height: 1.55;
    color: var(--color-text-secondary);
    max-width: 52ch;
  }

  .back-link {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    margin-bottom: 20px;
    font-size: 14px;
    font-weight: 500;
    color: var(--color-text-secondary);
    text-decoration: none;
    transition: color var(--transition-fast, 150ms ease);
  }

  .back-link:hover {
    color: var(--color-primary);
  }

  .form-card {
    padding: 40px 36px;
    border-radius: var(--radius-2xl, 16px);
    border: 1px solid var(--color-border);
    box-shadow:
      0 1px 2px rgba(0, 0, 0, 0.04),
      0 12px 40px rgba(0, 0, 0, 0.06);
  }

  .site-form {
    display: flex;
    flex-direction: column;
    gap: 28px;
  }

  .form-header {
    text-align: left;
  }

  .form-title {
    margin: 0 0 10px 0;
    font-size: 22px;
    font-weight: 700;
    letter-spacing: -0.02em;
    color: var(--color-text-primary);
  }

  .form-lead {
    margin: 0;
    font-size: 15px;
    line-height: 1.65;
    color: var(--color-text-secondary);
    max-width: 42ch;
    text-wrap: balance;
  }

  .mono {
    font-family: ui-monospace, monospace;
    font-size: 0.95em;
  }

  .fields {
    display: flex;
    flex-direction: column;
    gap: 22px;
  }

  .field {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .label {
    font-size: 14px;
    font-weight: 600;
    color: var(--color-text-primary);
  }

  .input {
    width: 100%;
    box-sizing: border-box;
    padding: 14px 16px;
    font-size: 15px;
    border-radius: var(--radius-xl, 12px);
    border: 1px solid var(--color-border);
    background: var(--color-bg-primary);
    color: var(--color-text-primary);
    transition: all var(--transition-fast, 150ms ease);
  }

  .input::placeholder {
    color: var(--color-text-muted);
  }

  .input:focus {
    outline: none;
    border-color: var(--color-primary);
    box-shadow: 0 0 0 3px color-mix(in srgb, var(--color-primary) 12%, transparent);
  }

  .form-error {
    margin: 0;
    font-size: 14px;
    color: var(--color-error);
  }

  .submit-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 10px;
    width: 100%;
    padding: 14px 24px;
    font-size: 16px;
    font-weight: 600;
    border-radius: var(--radius-xl, 12px);
    transition: all var(--transition-fast, 150ms ease);
  }

  .submit-btn:disabled {
    opacity: 0.7;
    cursor: not-allowed;
  }

  :global(.spin) {
    animation: spin 0.8s linear infinite;
  }

  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }

  @media (min-width: 640px) {
    .page-body {
      padding-left: 32px;
      padding-right: 32px;
    }

    .form-card {
      padding: 48px 44px;
    }
  }
</style>
