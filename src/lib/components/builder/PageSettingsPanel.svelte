<!--
  LIGHTFRAME - Page Settings Panel
  Right sidebar tab for page-level settings (title, slug, visibility, SEO)
-->
<script lang="ts">
  import { m } from '#lib/paraglide/messages.js';
  import type { Page, PageStatus, PageSEO, Site } from '#lib/types/index.js';
  import type { PageSchemaType } from '#lib/types/page.js';
  import { Link, Home, Search, EyeOff } from '#lib/components/icons.js';
  import SeoPreview from './SeoPreview.svelte';

  let {
    page,
    onupdateTitle,
    onupdateSlug,
    onupdateStatus,
    onupdateHomepage,
    onupdateSeo,
    site,
    checkPath = null,
    parent = null,
    revision = 0,
    unsaved = false
  }: {
    page: Page;
    site?: Pick<Site, 'name' | 'seo_defaults' | 'custom_domain'> | null;
    /** Chemin public lu pour vérifier le contenu (instance mono-site). */
    checkPath?: string | null;
    /** Page sous laquelle celle-ci est rangée : le début du lien vient d'elle. */
    parent?: { title: string; slug: string } | null;
    revision?: number;
    unsaved?: boolean;
    onupdateTitle?: (title: string) => void;
    onupdateSlug?: (slug: string) => void;
    onupdateStatus?: (status: PageStatus) => void;
    onupdateHomepage?: (isHomepage: boolean) => void;
    onupdateSeo?: (seo: Partial<PageSEO>) => void;
  } = $props();

  const SEO_TITLE_MAX = 60;
  const SEO_DESC_MAX = 160;

  function slugify(value: string): string {
    return value
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9/-]+/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '');
  }

  /** Début du lien imposé par la page parente (`hebergement/`), vide à la racine. */
  let prefix = $derived(parent ? `${parent.slug.replace(/^\/+|\/+$/g, '')}/` : '');

  function handleSlugInput(value: string) {
    // Sous une page parente, seul le dernier segment se saisit : une barre y devient un tiret.
    onupdateSlug?.(prefix ? `${prefix}${slugify(value).replace(/\//g, '-')}` : slugify(value));
  }

  const SCHEMA_TYPES: Array<{ value: PageSchemaType | ''; label: () => string }> = [
    { value: '', label: m.ps_type_page },
    { value: 'person', label: m.ps_type_person },
    { value: 'about', label: m.ps_type_about },
    { value: 'contact', label: m.ps_type_contact }
  ];

  function handleSchemaType(value: string) {
    onupdateSeo?.({ schema_type: value ? (value as PageSchemaType) : undefined });
  }
</script>

<div class="page-settings">
  <div class="fields">
    <!-- Titre -->
    <div class="field">
      <label class="field-label" for="page-title">{m.ps_title()}</label>
      <input
        id="page-title"
        type="text"
        class="field-input"
        value={page.title}
        oninput={(e) => onupdateTitle?.(e.currentTarget.value)}
        placeholder={m.ps_title_placeholder()}
      />
    </div>

    <!-- Lien / slug -->
    <div class="field">
      <label class="field-label" for="page-slug">
        <Link size={13} /> {m.ps_link()}
      </label>
      {#if page.is_homepage}
        <p class="hint">{m.ps_home_hint()} (<code>/</code>).</p>
      {:else}
        <div class="slug-field">
          <span class="slug-prefix">/{prefix}</span>
          <input
            id="page-slug"
            type="text"
            class="field-input slug-input"
            value={prefix && page.slug.startsWith(prefix) ? page.slug.slice(prefix.length) : page.slug.replace(/^\//, '')}
            oninput={(e) => handleSlugInput(e.currentTarget.value)}
            placeholder={m.ps_slug_placeholder()}
            spellcheck="false"
          />
        </div>
        {#if parent}
          <p class="hint">{m.ps_parent_hint({ title: parent.title })}</p>
        {/if}
        {#if page.status === 'published'}
          <p class="hint">{m.ps_redirect_hint()}</p>
        {/if}
      {/if}
    </div>

    <!-- Page d'accueil -->
    <div class="field row">
      <div class="row-label">
        <Home size={14} />
        <span>{m.ps_homepage()}</span>
      </div>
      <label class="toggle">
        <input
          type="checkbox"
          checked={page.is_homepage}
          onchange={(e) => onupdateHomepage?.(e.currentTarget.checked)}
        />
        <span class="toggle-slider"></span>
      </label>
    </div>

    <!-- Visibilité -->
    <div class="field">
      <span class="field-label">{m.ps_visibility()}</span>
      <div class="segmented" role="group" aria-label={m.ps_visibility_label()}>
        <button
          type="button"
          class="segment"
          class:active={page.status === 'draft'}
          onclick={() => onupdateStatus?.('draft')}
        >
          {m.common_draft()}
        </button>
        <button
          type="button"
          class="segment"
          class:active={page.status === 'published'}
          onclick={() => onupdateStatus?.('published')}
        >
          {m.common_published()}
        </button>
      </div>
    </div>

    <!-- SEO -->
    <div class="section-title">
      <Search size={13} /> {m.ps_seo()}
    </div>

    <div class="field">
      <label class="field-label" for="seo-title">{m.ps_seo_title()}</label>
      <input
        id="seo-title"
        type="text"
        class="field-input"
        value={page.seo.title ?? ''}
        maxlength={SEO_TITLE_MAX}
        oninput={(e) => onupdateSeo?.({ title: e.currentTarget.value })}
        placeholder={page.title || m.ps_seo_title_placeholder()}
      />
      <span class="counter">{(page.seo.title ?? '').length}/{SEO_TITLE_MAX}</span>
    </div>

    <div class="field">
      <label class="field-label" for="seo-desc">{m.ps_seo_description()}</label>
      <textarea
        id="seo-desc"
        class="field-textarea"
        rows="3"
        value={page.seo.description ?? ''}
        maxlength={SEO_DESC_MAX}
        oninput={(e) => onupdateSeo?.({ description: e.currentTarget.value })}
        placeholder={m.ps_seo_description_placeholder()}
      ></textarea>
      <span class="counter">{(page.seo.description ?? '').length}/{SEO_DESC_MAX}</span>
    </div>

    <div class="field">
      <label class="field-label" for="seo-image">{m.ps_seo_image()}</label>
      <input
        id="seo-image"
        type="text"
        class="field-input"
        value={page.seo.image ?? ''}
        oninput={(e) => onupdateSeo?.({ image: e.currentTarget.value })}
        placeholder={m.ps_seo_image_placeholder()}
      />
    </div>

    <div class="field">
      <label class="field-label" for="seo-type">{m.ps_type()}</label>
      <select
        id="seo-type"
        class="field-input"
        value={page.seo.schema_type ?? ''}
        onchange={(e) => handleSchemaType(e.currentTarget.value)}
      >
        {#each SCHEMA_TYPES as option (option.value)}
          <option value={option.value}>{option.label()}</option>
        {/each}
      </select>
      <p class="hint">{m.ps_type_hint()}</p>
    </div>

    <div class="field row">
      <div class="row-label">
        <EyeOff size={14} />
        <span>{m.ps_noindex()}</span>
      </div>
      <label class="toggle">
        <input
          type="checkbox"
          aria-label={m.ps_noindex_label()}
          checked={Boolean(page.seo.noindex)}
          onchange={(e) => onupdateSeo?.({ noindex: e.currentTarget.checked || undefined })}
        />
        <span class="toggle-slider"></span>
      </label>
    </div>

    {#if site}
      <SeoPreview {site} {page} {checkPath} {revision} {unsaved} />
    {/if}
  </div>
</div>

<style>
  .page-settings {
    flex: 1;
    overflow-y: auto;
    padding: 16px;
  }

  .fields {
    display: flex;
    flex-direction: column;
    gap: 16px;
  }

  .field {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .field.row {
    flex-direction: row;
    align-items: center;
    justify-content: space-between;
  }

  .row-label {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 13px;
    font-weight: 500;
    color: var(--color-text-primary);
  }

  .field-label {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 12px;
    font-weight: 500;
    color: var(--color-text-secondary);
  }

  .field-input,
  .field-textarea {
    width: 100%;
    padding: 10px 12px;
    background: var(--color-bg-primary);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    color: var(--color-text-primary);
    font-size: 14px;
    outline: none;
    transition: all var(--transition-fast);
    box-shadow: var(--shadow-xs);
  }

  .field-input:focus,
  .field-textarea:focus {
    border-color: var(--color-primary);
    box-shadow: 0 0 0 3px color-mix(in srgb, var(--color-primary) 10%, transparent);
  }

  .field-input::placeholder,
  .field-textarea::placeholder {
    color: var(--color-text-muted);
  }

  .field-textarea {
    resize: vertical;
    min-height: 72px;
    font-family: inherit;
  }

  .slug-field {
    display: flex;
    align-items: center;
    background: var(--color-bg-primary);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    box-shadow: var(--shadow-xs);
    overflow: hidden;
    transition: all var(--transition-fast);
  }

  .slug-field:focus-within {
    border-color: var(--color-primary);
    box-shadow: 0 0 0 3px color-mix(in srgb, var(--color-primary) 10%, transparent);
  }

  .slug-prefix {
    padding: 10px 4px 10px 12px;
    color: var(--color-text-muted);
    font-size: 14px;
  }

  .slug-input {
    border: none;
    box-shadow: none;
    padding-left: 0;
  }

  .slug-input:focus {
    box-shadow: none;
  }

  .hint {
    margin: 0;
    font-size: 12px;
    line-height: 1.5;
    color: var(--color-text-muted);
  }

  .hint code {
    padding: 1px 5px;
    background: var(--color-bg-tertiary);
    border-radius: 4px;
    font-size: 11px;
  }

  .counter {
    align-self: flex-end;
    font-size: 11px;
    color: var(--color-text-muted);
  }

  .segmented {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 4px;
    padding: 4px;
    background: var(--color-bg-tertiary);
    border-radius: var(--radius-md);
  }

  .segment {
    padding: 8px 12px;
    background: transparent;
    border: none;
    border-radius: calc(var(--radius-md) - 2px);
    color: var(--color-text-secondary);
    font-size: 13px;
    font-weight: 500;
    cursor: pointer;
    transition: all var(--transition-fast);
  }

  .segment:hover {
    color: var(--color-text-primary);
  }

  .segment.active {
    background: var(--color-bg-primary);
    color: var(--color-primary);
    box-shadow: var(--shadow-sm);
  }

  .section-title {
    display: flex;
    align-items: center;
    gap: 6px;
    margin-top: 8px;
    padding-top: 16px;
    border-top: 1px solid var(--color-border);
    font-size: 12px;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: var(--color-text-muted);
  }

  .toggle {
    position: relative;
    display: inline-block;
    width: 48px;
    height: 26px;
    cursor: pointer;
    flex-shrink: 0;
  }

  .toggle input {
    opacity: 0;
    width: 0;
    height: 0;
  }

  .toggle-slider {
    position: absolute;
    inset: 0;
    background: var(--color-bg-tertiary);
    border: 1px solid var(--color-border);
    border-radius: 13px;
    transition: all var(--transition-normal);
  }

  .toggle-slider::before {
    content: '';
    position: absolute;
    width: 20px;
    height: 20px;
    left: 2px;
    top: 2px;
    background: white;
    border-radius: 50%;
    transition: all var(--transition-normal);
    box-shadow: var(--shadow-sm);
  }

  .toggle input:checked + .toggle-slider {
    background: var(--color-primary);
    border-color: var(--color-primary);
  }

  .toggle input:checked + .toggle-slider::before {
    transform: translateX(22px);
  }
</style>
