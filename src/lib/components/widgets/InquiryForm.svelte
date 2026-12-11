<!--
  LIGHTFRAME — InquiryForm widget
  Formulaire de demande générique : intérêt pour une œuvre, contact d'un artiste,
  ou contact général. Le sujet est paramétrable (props ou liaisons `item.*`),
  ce qui évite un composant dédié par cas d'usage.

  Fonctionne sans JavaScript : POST classique vers l'action `?/inquiry` de la
  route courante. `use:enhance` ajoute seulement le confort (pas de rechargement).
  Couleurs/typo pilotées par les variables de thème du site.
-->
<script lang="ts">
  import { blockStyle } from '#lib/utils/block-style.js';
  import { enhance } from '$app/forms';
  import { page } from '$app/state';
  import type { Attachment } from 'svelte/attachments';
  import { loadTurnstile } from '#lib/utils/turnstile-client.js';
  import { publicText, siteLocale } from '#lib/content-i18n/public-text.js';
  import { INQUIRY_ANCHOR, subjectFromUrl } from '#lib/utils/inquiry-subject.js';
  const locale = siteLocale();

  let {
    title = publicText(locale().lang, 'formTitle'),
    description = publicText(locale().lang, 'formDescription'),
    submitLabel = publicText(locale().lang, 'formSubmit'),
    successMessage = publicText(locale().lang, 'formSuccess'),
    messagePlaceholder = publicText(locale().lang, 'formMessagePlaceholder'),
    showPhone = true,
    consentText = publicText(locale().lang, 'formConsent'),
    subjectType = 'contact',
    subjectId = '',
    subjectLabel = '',
    recipientEmail: _recipientEmail = '',
    blockId = '',
    variant = 'boxed',
    styles = {}
  }: {
    title?: string;
    description?: string;
    submitLabel?: string;
    successMessage?: string;
    messagePlaceholder?: string;
    showPhone?: boolean;
    consentText?: string;
    subjectType?: 'artwork' | 'artist' | 'exhibition' | 'contact';
    subjectId?: string;
    subjectLabel?: string;
    /** Utilisé uniquement côté serveur (lu dans le bloc publié via `blockId`), jamais exposé dans le DOM. */
    recipientEmail?: string;
    blockId?: string;
    variant?: 'boxed' | 'underline';
    styles?: Record<string, string>;
  } = $props();

  let inlineStyles = $derived(
    blockStyle(styles)
  );

  interface InquiryResult {
    ok: boolean;
    errors?: Record<string, string>;
    values?: Record<string, string>;
    message?: string;
  }

  let result = $derived((page.form as { inquiry?: InquiryResult } | null)?.inquiry ?? null);
  let sent = $derived(result?.ok === true);
  let errors = $derived(result?.errors ?? {});
  let values = $derived(result?.values ?? {});
  // Le sujet du bouton cliqué sur une fiche (adresse) passe avant celui du bloc : sur une page
  // Contact, le bloc dit « Contact » mais le visiteur vient demander une œuvre précise.
  let urlSubject = $derived(subjectFromUrl(page.url));
  let shownSubject = $derived(urlSubject || values.subject_label || subjectLabel || '');
  // Arrivée depuis le bouton d'une fiche : la demande est rangée avec les demandes d'œuvre.
  let sentType = $derived(urlSubject && subjectType === 'contact' ? 'artwork' : subjectType);

  let submitting = $state(false);

  let siteKey = $derived((page.data as { turnstileSiteKey?: string | null }).turnstileSiteKey ?? null);
  let widgetId: string | undefined;

  // Sans script (bloqueur, panne), le formulaire part sans jeton : le serveur
  // garde la demande en « non vérifiée » au lieu de la refuser.
  function turnstileWidget(key: string): Attachment<HTMLDivElement> {
    return (el) => {
      let cancelled = false;
      loadTurnstile()
        .then((turnstile) => {
          if (cancelled) return;
          widgetId = turnstile.render(el, {
            sitekey: key,
            action: 'inquiry',
            theme: 'auto',
            size: 'flexible',
            appearance: 'interaction-only'
          });
        })
        .catch(() => {});

      return () => {
        cancelled = true;
        if (widgetId) window.turnstile?.remove(widgetId);
        widgetId = undefined;
      };
    };
  }
</script>

<!-- `data-lf-form-result` : après un envoi sans JavaScript, le script du site ramène la réponse à l'écran. -->
<section class="inq variant-{variant}" id={INQUIRY_ANCHOR} style={inlineStyles} data-lf-form-result={result ? '' : undefined}>
  {#if sent}
    <div class="inq-done" role="status">
      <p class="inq-done-title">{publicText(locale().lang, 'formSentTitle')}</p>
      <p class="inq-done-text">{successMessage}</p>
    </div>
  {:else}
    {#if title}
      <h2 class="inq-title" data-lf-text="title">{title}</h2>
    {/if}
    {#if description}
      <p class="inq-desc" data-lf-text="description">{description}</p>
    {/if}

    {#if result && result.ok === false && result.message}
      <p class="inq-alert" role="alert">{result.message}</p>
    {/if}

    <form
      class="inq-form"
      method="POST"
      action="?/inquiry"
      use:enhance={() => {
        submitting = true;
        return async ({ update }) => {
          await update({ reset: false });
          submitting = false;
          // Un jeton Turnstile ne sert qu'une fois : nouveau jeton pour le prochain envoi.
          if (widgetId) window.turnstile?.reset(widgetId);
        };
      }}
    >
      <input type="hidden" name="subject_type" value={sentType} />
      <input type="hidden" name="subject_id" value={subjectId} />
      <input type="hidden" name="subject_label" value={shownSubject} />
      {#if blockId}
        <input type="hidden" name="block_id" value={blockId} />
      {/if}

      <!-- Piège à robots : invisible et hors tabulation, doit rester vide. -->
      <div class="inq-hp" aria-hidden="true">
        <label for="inq-website">{publicText(locale().lang, 'honeypot')}</label>
        <input id="inq-website" name="website" type="text" tabindex="-1" autocomplete="off" />
      </div>

      {#if shownSubject}
        <p class="inq-subject">{publicText(locale().lang, 'subject')} <strong>{shownSubject}</strong></p>
      {/if}

      <div class="inq-row">
        <div class="inq-field">
          <label class="inq-label" for="inq-name">{publicText(locale().lang, 'name')} <span aria-hidden="true">*</span></label>
          <input
            id="inq-name"
            name="name"
            type="text"
            required
            autocomplete="name"
            class="inq-input"
            class:has-error={Boolean(errors.name)}
            value={values.name ?? ''}
            aria-invalid={errors.name ? 'true' : undefined}
            aria-describedby={errors.name ? 'inq-name-err' : undefined}
          />
          {#if errors.name}
            <p class="inq-err" id="inq-name-err">{errors.name}</p>
          {/if}
        </div>

        <div class="inq-field">
          <label class="inq-label" for="inq-email">{publicText(locale().lang, 'email')} <span aria-hidden="true">*</span></label>
          <input
            id="inq-email"
            name="email"
            type="email"
            required
            autocomplete="email"
            class="inq-input"
            class:has-error={Boolean(errors.email)}
            value={values.email ?? ''}
            aria-invalid={errors.email ? 'true' : undefined}
            aria-describedby={errors.email ? 'inq-email-err' : undefined}
          />
          {#if errors.email}
            <p class="inq-err" id="inq-email-err">{errors.email}</p>
          {/if}
        </div>
      </div>

      {#if showPhone}
        <div class="inq-field">
          <label class="inq-label" for="inq-phone">{publicText(locale().lang, 'phone')}</label>
          <input
            id="inq-phone"
            name="phone"
            type="tel"
            autocomplete="tel"
            class="inq-input"
            value={values.phone ?? ''}
          />
        </div>
      {/if}

      <div class="inq-field">
        <label class="inq-label" for="inq-message">{publicText(locale().lang, 'message')}</label>
        <textarea
          id="inq-message"
          name="message"
          rows="5"
          class="inq-input inq-textarea"
          placeholder={messagePlaceholder}
          value={values.message ?? ''}
        ></textarea>
      </div>

      {#if siteKey}
        <!-- Page hydratée : l'attachement pose le contrôle ; page sans hydratation : le script du site (`data-lf-turnstile`). -->
        <div class="inq-turnstile" data-lf-turnstile={siteKey} data-lf-action="inquiry" {@attach turnstileWidget(siteKey)}></div>
      {/if}

      <button class="inq-submit" type="submit" disabled={submitting}>
        {submitting ? publicText(locale().lang, 'sending') : submitLabel}
      </button>

      {#if consentText}
        <p class="inq-consent" data-lf-text="consentText">{consentText}</p>
      {/if}
    </form>
  {/if}
</section>

<style>
  .inq {
    width: 100%;
    max-width: 42rem;
    /* L'en-tête du site reste collé en haut : l'ancre s'arrête dessous. */
    scroll-margin-top: 6rem;
    font-family: var(--site-font-body, inherit);
    color: var(--site-text, #1a1a1a);
  }

  .inq-title {
    margin: 0 0 0.6rem;
    font-family: var(--site-font-heading, inherit);
    font-size: clamp(1.35rem, 2.4vw, 1.9rem);
    font-weight: 500;
    letter-spacing: 0.02em;
  }

  .inq-desc {
    margin: 0 0 2rem;
    max-width: 34rem;
    font-size: 0.98rem;
    line-height: 1.7;
    color: color-mix(in srgb, var(--site-text, #1a1a1a) 62%, transparent);
  }

  .inq-subject {
    margin: 0 0 1.5rem;
    padding: 0.85rem 1.1rem;
    font-size: 0.9rem;
    line-height: 1.5;
    border: 1px solid var(--site-border, #e7e2da);
    background: color-mix(in srgb, var(--site-text, #1a1a1a) 3%, transparent);
  }

  .inq-form {
    display: grid;
    gap: 1.35rem;
  }

  .inq-row {
    display: grid;
    grid-template-columns: 1fr;
    gap: 1.35rem;
  }

  @media (min-width: 640px) {
    .inq-row {
      grid-template-columns: 1fr 1fr;
    }
  }

  .inq-field {
    display: grid;
    gap: 0.5rem;
    min-width: 0;
  }

  .inq-label {
    font-size: 0.78rem;
    letter-spacing: 0.14em;
    text-transform: uppercase;
    font-weight: var(--lf-form-label-weight, inherit);
    color: var(--lf-form-label-color, color-mix(in srgb, var(--site-text, #1a1a1a) 55%, transparent));
  }

  .inq-input {
    width: 100%;
    padding: 0.9rem 1rem;
    font: inherit;
    font-size: 0.98rem;
    color: var(--site-text, #1a1a1a);
    background: var(--site-bg, #fff);
    border: 1px solid var(--site-border, #e7e2da);
    border-radius: var(--site-radius, 0);
    transition: border-color 180ms ease, box-shadow 180ms ease;
  }

  .inq-input:focus-visible {
    outline: none;
    border-color: var(--site-accent, #b45309);
    box-shadow: 0 0 0 3px color-mix(in srgb, var(--site-accent, #b45309) 18%, transparent);
  }

  .inq-input.has-error {
    border-color: #b42318;
  }

  .inq-textarea {
    resize: vertical;
    line-height: 1.65;
  }

  .inq-err {
    margin: 0;
    font-size: 0.82rem;
    color: #b42318;
  }

  .inq-alert {
    margin: 0 0 1.25rem;
    padding: 0.9rem 1.1rem;
    font-size: 0.9rem;
    line-height: 1.55;
    color: #b42318;
    border: 1px solid color-mix(in srgb, #b42318 35%, transparent);
    background: color-mix(in srgb, #b42318 6%, transparent);
  }

  /* Script bloqué ou injoignable : aucun trou dans le formulaire. */
  .inq-turnstile:empty {
    display: none;
  }

  .inq-submit {
    justify-self: start;
    padding: 1rem 2.4rem;
    font: inherit;
    font-size: 0.85rem;
    font-weight: 600;
    letter-spacing: 0.16em;
    text-transform: uppercase;
    color: var(--lf-form-button-text, var(--site-bg, #fff));
    background: var(--lf-form-button-bg, var(--site-text, #1a1a1a));
    border: 1px solid var(--lf-form-button-bg, var(--site-text, #1a1a1a));
    border-radius: var(--site-radius, 0);
    cursor: pointer;
    transition: opacity 180ms ease, transform 180ms ease;
  }

  .inq-submit:hover:not(:disabled) {
    opacity: 0.86;
    transform: translateY(-1px);
  }

  .inq-submit:disabled {
    opacity: 0.55;
    cursor: progress;
  }

  /* Variante éditoriale minimaliste : champs soulignés + bouton pleine largeur. */
  .inq.variant-underline .inq-row {
    grid-template-columns: 1fr;
  }

  .inq.variant-underline .inq-label {
    text-transform: none;
    letter-spacing: 0.02em;
    font-size: 0.85rem;
  }

  .inq.variant-underline .inq-input {
    padding: 0.55rem 0;
    background: transparent;
    border: 0;
    border-bottom: 1px solid color-mix(in srgb, var(--site-text, #1a1a1a) 55%, transparent);
    border-radius: 0;
  }

  .inq.variant-underline .inq-input:focus-visible {
    box-shadow: none;
    border-bottom-color: var(--site-text, #1a1a1a);
  }

  .inq.variant-underline .inq-submit {
    justify-self: stretch;
    width: 100%;
    border-radius: 0;
  }

  .inq-consent {
    margin: 0;
    font-size: 0.8rem;
    line-height: 1.6;
    color: color-mix(in srgb, var(--site-text, #1a1a1a) 45%, transparent);
  }

  .inq-done {
    padding: 2.5rem 2rem;
    border: 1px solid var(--site-border, #e7e2da);
    background: color-mix(in srgb, var(--site-text, #1a1a1a) 3%, transparent);
  }

  .inq-done-title {
    margin: 0 0 0.5rem;
    font-family: var(--site-font-heading, inherit);
    font-size: 1.2rem;
    letter-spacing: 0.04em;
  }

  .inq-done-text {
    margin: 0;
    font-size: 0.95rem;
    line-height: 1.7;
    color: color-mix(in srgb, var(--site-text, #1a1a1a) 62%, transparent);
  }

  /* Piège à robots : retiré du flux sans display:none (certains bots l'ignorent). */
  .inq-hp {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }

  @media print {
    .inq {
      display: none;
    }
  }
</style>
