<!--
  LIGHTFRAME - CustomForm Widget
  Multi-field customizable contact / lead form submitting to `?/inquiry`.
  The recipient email is NEVER emitted in the HTML: only `block_id` is posted,
  and the server resolves `recipientEmail` directly from the published block in D1.
-->
<script lang="ts">
  import { page } from '$app/state';
  import { blockStyle } from '#lib/utils/block-style.js';
  import { publicText, siteLocale } from '#lib/content-i18n/public-text.js';

  interface CustomField {
    label?: string;
    type?: 'text' | 'textarea' | 'tel' | 'url' | 'number';
    placeholder?: string;
    required?: boolean;
  }

  const locale = siteLocale();

  let {
    title = 'Contact',
    description = '',
    submitLabel = 'Envoyer',
    successMessage = 'Merci, votre message a bien été envoyé.',
    consentText = '',
    recipientEmail: _recipientEmail = '',
    blockId = '',
    fields = [] as CustomField[],
    styles = {}
  }: {
    title?: string;
    description?: string;
    submitLabel?: string;
    successMessage?: string;
    consentText?: string;
    recipientEmail?: string;
    blockId?: string;
    fields?: CustomField[];
    styles?: Record<string, string>;
  } = $props();

  let inlineStyles = $derived(blockStyle(styles));
  let safeFields = $derived(Array.isArray(fields) ? fields.slice(0, 12) : []);
  let outcome = $derived(page.form as { inquiry?: { ok?: boolean; error?: string } } | null);
  let sent = $derived(Boolean(outcome?.inquiry?.ok));
  let idPrefix = $derived(`lf-cf-${(blockId || 'form').replace(/[^a-zA-Z0-9_-]/g, '')}`);
</script>

<div class="lf-cf" style={inlineStyles}>
  {#if title}
    <h2 class="lf-cf-title">{title}</h2>
  {/if}
  {#if description}
    <p class="lf-cf-desc">{description}</p>
  {/if}

  {#if sent}
    <p class="lf-cf-success" role="status">{successMessage}</p>
  {:else}
    <form class="lf-cf-form" method="POST" action="?/inquiry">
      <input type="hidden" name="subject_type" value="contact" />
      <input type="hidden" name="subject_label" value={title || 'CustomForm'} />
      {#if blockId}
        <input type="hidden" name="block_id" value={blockId} />
      {/if}

      <!-- Honeypot -->
      <div class="lf-cf-hp" aria-hidden="true">
        <label for={`${idPrefix}-hp`}>{publicText(locale().lang, 'honeypot')}</label>
        <input id={`${idPrefix}-hp`} name="website" type="text" tabindex="-1" autocomplete="off" />
      </div>

      <div class="lf-cf-row">
        <div class="lf-cf-field">
          <label for={`${idPrefix}-name`}>{publicText(locale().lang, 'name')} *</label>
          <input id={`${idPrefix}-name`} name="name" type="text" required autocomplete="name" />
        </div>
        <div class="lf-cf-field">
          <label for={`${idPrefix}-email`}>{publicText(locale().lang, 'email')} *</label>
          <input id={`${idPrefix}-email`} name="email" type="email" required autocomplete="email" />
        </div>
      </div>

      {#each safeFields as field, idx (idx)}
        {@const inputId = `${idPrefix}-f-${idx}`}
        {@const fieldName = `cf_${idx}_${(field.label || `field_${idx}`).slice(0, 32)}`}
        <div class="lf-cf-field">
          <label for={inputId}>
            {field.label || `Champ ${idx + 1}`}{field.required ? ' *' : ''}
          </label>
          {#if field.type === 'textarea'}
            <textarea
              id={inputId}
              name={fieldName}
              rows="4"
              required={Boolean(field.required)}
              placeholder={field.placeholder || ''}
            ></textarea>
          {:else}
            <input
              id={inputId}
              name={fieldName}
              type={field.type === 'tel' || field.type === 'url' || field.type === 'number' ? field.type : 'text'}
              required={Boolean(field.required)}
              placeholder={field.placeholder || ''}
            />
          {/if}
        </div>
      {/each}

      {#if consentText}
        <p class="lf-cf-consent">{consentText}</p>
      {/if}

      <button type="submit" class="lf-cf-submit">{submitLabel}</button>
    </form>
  {/if}
</div>

<style>
  .lf-cf {
    width: 100%;
    max-width: 680px;
    margin: 0 auto;
    padding: 2rem;
    border: 1px solid var(--site-border, #e5e7eb);
    border-radius: var(--site-radius, 12px);
    background: var(--site-bg, #ffffff);
    color: var(--site-text, #111111);
  }

  .lf-cf-title {
    margin: 0 0 0.5rem;
    font-family: var(--site-font-heading, inherit);
    font-size: 1.5rem;
  }

  .lf-cf-desc {
    margin: 0 0 1.5rem;
    color: var(--site-muted, #64748b);
    line-height: 1.6;
  }

  .lf-cf-form {
    display: flex;
    flex-direction: column;
    gap: 1rem;
  }

  .lf-cf-hp {
    position: absolute;
    left: -9999px;
    opacity: 0;
  }

  .lf-cf-row {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 1rem;
  }

  @media (max-width: 600px) {
    .lf-cf-row {
      grid-template-columns: 1fr;
    }
  }

  .lf-cf-field {
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
  }

  .lf-cf-field label {
    font-size: 0.875rem;
    font-weight: 500;
  }

  .lf-cf-field input,
  .lf-cf-field textarea {
    width: 100%;
    padding: 0.7rem 0.85rem;
    border: 1px solid var(--site-border, #d4d4d8);
    border-radius: var(--site-radius, 8px);
    background: var(--site-bg, #ffffff);
    color: var(--site-text, #111111);
    font: inherit;
    font-size: 0.95rem;
  }

  .lf-cf-consent {
    margin: 0;
    font-size: 0.8rem;
    color: var(--site-muted, #64748b);
  }

  .lf-cf-submit {
    align-self: flex-start;
    padding: 0.8rem 1.5rem;
    border: 0;
    border-radius: var(--site-radius, 8px);
    background: var(--site-primary, #111111);
    color: var(--site-on-primary, #ffffff);
    font: inherit;
    font-weight: 600;
    cursor: pointer;
  }

  .lf-cf-success {
    margin: 0;
    padding: 1rem 1.25rem;
    border-radius: var(--site-radius, 8px);
    background: color-mix(in srgb, var(--site-primary, #111111) 10%, transparent);
    font-weight: 500;
  }
</style>
