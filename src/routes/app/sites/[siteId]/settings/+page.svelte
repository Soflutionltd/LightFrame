<!--
  LIGHTFRAME - Réglages : informations du site, page d'accueil, dates et référencement par défaut.
-->
<script lang="ts">
	import { untrack } from 'svelte';
	import { page } from '$app/state';
	import { enhance } from '$app/forms';
	import { AppTopbar, MediaPicker } from '#lib/components/app/index.js';
	import { Check, Image, Loader2, Save, Trash2 } from '#lib/components/icons.js';
	import { m } from '#lib/paraglide/messages.js';
	import { languageFlag } from '#lib/content-i18n/lang.js';
	import { DATE_STYLES, POSTS_PER_PAGE, SITE_LANGUAGES, formatSiteDate, type DateStyle } from '#lib/utils/site-settings.js';
	import type { ActionData, PageData, SubmitFunction } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	let siteId = $derived(page.params.siteId ?? '');

	/** Valeurs de départ lues une fois : le formulaire garde ensuite ce qui est saisi. */
	const initial = untrack(() => data);
	let name = $state(initial.name);
	let tagline = $state(initial.settings.tagline);
	let faviconUrl = $state(initial.faviconUrl);
	let inquiryEmail = $state(initial.settings.inquiryEmail);
	let language = $state(initial.settings.language);
	let translationEnabled = $state(initial.settings.translationEnabled);
	let languages = $state<string[]>([...initial.settings.languages]);
	let autoDetectLanguage = $state(initial.settings.autoDetectLanguage);
	let timezone = $state(initial.settings.timezone);

	let popularSecondary = $derived(SITE_LANGUAGES.filter((entry) => entry.popular && entry.id !== language));
	let extraSecondary = $derived(SITE_LANGUAGES.filter((entry) => !entry.popular && entry.id !== language));
	let selectedExtraCount = $derived(extraSecondary.filter((entry) => languages.includes(entry.id)).length);
	let translationsHref = $derived(page.url.pathname.replace(/\/settings\/?$/, '/translations'));
	let dateStyle = $state<DateStyle>(initial.settings.dateStyle);
	let homepageId = $state(initial.homepageId);
	let postsPerPage = $state(initial.settings.postsPerPage);
	let comments = $state(initial.settings.comments);
	/** Lu sur les données du serveur : change dès que l'action « État du site » a répondu. */
	let staging = $derived(data.seo.noindex);
	let seoTitle = $state(initial.seo.title);
	let seoDescription = $state(initial.seo.description);
	let seoImage = $state(initial.seo.image);
	let disallowAiTraining = $state(initial.seo.disallowAiTraining);

	let picking = $state<'favicon' | 'seo' | null>(null);
	let saving = $state(false);
	let saved = $state(false);

	const timezones = Intl.supportedValuesOf('timeZone');
	const DATE_STYLE_LABELS: Record<DateStyle, () => string> = { long: m.set_date_long, short: m.set_date_short, iso: m.set_date_iso };
	const SLOT = '\u0000';
	const [aiHelpBefore, aiHelpAfter] = m.set_ai_help({ code: SLOT }).split(SLOT);

	/** Chaque langue dans sa propre langue, comme dans les sélecteurs de langue habituels. */
	function languageName(id: string): string {
		const label = new Intl.DisplayNames([id], { type: 'language' }).of(id) ?? id;
		return label.charAt(0).toLocaleUpperCase(id) + label.slice(1);
	}
	const sampleDate = new Date().toISOString();

	function datePreview(style: DateStyle): string {
		return formatSiteDate(sampleDate, { language, timezone, dateStyle: style });
	}

	const submit: SubmitFunction = () => {
		saving = true;
		saved = false;
		return async ({ result, update }) => {
			await update({ reset: false });
			saving = false;
			if (result.type === 'success') {
				saved = true;
				setTimeout(() => (saved = false), 3000);
			}
		};
	};

	function pick(url: string) {
		if (picking === 'favicon') faviconUrl = url;
		if (picking === 'seo') seoImage = url;
	}
</script>

<svelte:head>
	<title>{m.nav_settings()} — Lightframe</title>
</svelte:head>

<AppTopbar
	title={m.nav_settings()}
	description={m.set_description()}
	{siteId}
	siteSlug={data.siteSlug}
	monoSite={data.monoSite}
/>

<form class="wrap" method="POST" action="?/save" use:enhance={submit}>
	<section class="card" aria-labelledby="status-title">
		<h2 class="card-title" id="status-title">{m.set_status_title()}</h2>
		<div class="status">
			<div class="status-text">
				<p class="status-line">
					<strong>{staging ? m.set_status_staging() : m.set_status_live()}</strong>
					<span class={['status-tag', { live: !staging }]}>
						{staging ? m.set_status_staging_tag() : m.set_status_live_tag()}
					</span>
				</p>
				<p class="help">{staging ? m.set_status_staging_help() : m.set_status_live_help()}</p>
			</div>
			<button
				type="submit"
				class={staging ? 'primary' : 'secondary'}
				formaction="?/status"
				formnovalidate
				name="live"
				value={staging ? 'true' : 'false'}
				disabled={saving}
			>
				{staging ? m.set_go_live() : m.set_back_to_staging()}
			</button>
		</div>
		{#if form?.status}
			<p class="saved" role="status">
				<Check size={16} /> {form.status === 'live' ? m.set_went_live() : m.set_went_staging()}
			</p>
		{/if}
	</section>

	<section class="card" aria-labelledby="general-title">
		<h2 class="card-title" id="general-title">{m.nav_general()}</h2>

		<div class="grid">
			<label class="field">
				<span class="field-label">{m.set_name()}</span>
				<input type="text" name="name" bind:value={name} maxlength="80" required />
				<span class="help">{m.set_name_help()}</span>
			</label>

			<label class="field">
				<span class="field-label">{m.set_tagline()}</span>
				<input type="text" name="tagline" bind:value={tagline} maxlength="160" placeholder={m.styles_pv_title()} />
				<span class="help">{m.set_tagline_help()}</span>
			</label>
		</div>

		<div class="field">
			<span class="field-label" id="favicon-label">{m.set_icon()}</span>
			<div class="picker" aria-labelledby="favicon-label">
				<span class="picker-preview">
					{#if faviconUrl}
						<img src={faviconUrl} alt="" />
					{:else}
						<Image size={20} />
					{/if}
				</span>
				<button type="button" class="secondary" onclick={() => (picking = 'favicon')}>{m.set_pick_media()}</button>
				{#if faviconUrl}
					<button type="button" class="ghost" onclick={() => (faviconUrl = '')}><Trash2 size={14} /> {m.common_remove()}</button>
				{/if}
			</div>
			<input type="hidden" name="faviconUrl" value={faviconUrl} />
			<span class="help">{m.set_icon_help()}</span>
		</div>

		<div class="grid">
			<label class="field">
				<span class="field-label">{m.set_inquiry_email()}</span>
				<input type="email" name="inquiryEmail" bind:value={inquiryEmail} placeholder={m.set_inquiry_ph()} autocomplete="email" />
				<span class="help">{m.set_inquiry_help()}</span>
			</label>

			<label class="field">
				<span class="field-label">{m.set_language()}</span>
				<select name="language" bind:value={language}>
					{#each SITE_LANGUAGES as entry (entry.id)}
						<option value={entry.id} lang={entry.id}>{languageName(entry.id)}</option>
					{/each}
				</select>
				<span class="help">{m.set_language_help()}</span>
			</label>

			<label class="field">
				<span class="field-label">{m.set_timezone()}</span>
				<select name="timezone" bind:value={timezone}>
					{#each timezones as zone (zone)}
						<option value={zone}>{zone.replaceAll('_', ' ')}</option>
					{/each}
				</select>
				<span class="help">{m.set_timezone_help()}</span>
			</label>
		</div>

		<label class="toggle-row">
			<input type="checkbox" name="comments" bind:checked={comments} />
			<span>
				<span class="field-label">{m.set_comments()}</span>
				<span class="help">{m.set_comments_help()}</span>
			</span>
		</label>

		<div class="translation-box">
			<input type="hidden" name="translationEnabled" value={translationEnabled ? 'on' : 'off'} />
			<label class="toggle-row">
				<input type="checkbox" bind:checked={translationEnabled} />
				<span>
					<span class="field-label">{m.set_translation_enable()}</span>
					<span class="help">
						{m.set_translation_enable_help()}
						<a class="inline-link" href={translationsHref}>{m.set_translation_manage_link()}</a>
					</span>
				</span>
			</label>

			{#if translationEnabled}
				<fieldset class="choices">
					<legend class="field-label">{m.set_languages()}</legend>
					{#each popularSecondary as entry (entry.id)}
						<label class="choice" class:selected={languages.includes(entry.id)}>
							<input type="checkbox" name="languages" value={entry.id} bind:group={languages} />
							<span class="choice-title" lang={entry.id}>{languageFlag(entry.id)} {languageName(entry.id)}</span>
							<span class="choice-sample">/{entry.id}/</span>
						</label>
					{/each}

					<details class="more-langs" open={selectedExtraCount > 0}>
						<summary class="more-langs-toggle">
							{m.set_translation_more_langs({ count: extraSecondary.length })}
							{#if selectedExtraCount > 0}
								<span class="more-langs-badge">{selectedExtraCount}</span>
							{/if}
						</summary>
						<div class="more-langs-grid">
							{#each extraSecondary as entry (entry.id)}
								<label class="choice" class:selected={languages.includes(entry.id)}>
									<input type="checkbox" name="languages" value={entry.id} bind:group={languages} />
									<span class="choice-title" lang={entry.id}>{languageFlag(entry.id)} {languageName(entry.id)}</span>
									<span class="choice-sample">/{entry.id}/</span>
								</label>
							{/each}
						</div>
					</details>
					<p class="help choices-help">{m.set_languages_help()}</p>
				</fieldset>

				<label class="toggle-row">
					<input type="checkbox" name="autoDetectLanguage" bind:checked={autoDetectLanguage} />
					<span>
						<span class="field-label">{m.set_translation_auto_detect()}</span>
						<span class="help">{m.set_translation_auto_detect_help()}</span>
					</span>
				</label>
			{/if}
		</div>

		<fieldset class="choices">
			<legend class="field-label">{m.set_date_format()}</legend>
			{#each DATE_STYLES as style (style)}
				<label class="choice" class:selected={dateStyle === style}>
					<input type="radio" name="dateStyle" value={style} bind:group={dateStyle} />
					<span class="choice-title">{DATE_STYLE_LABELS[style]()}</span>
					<span class="choice-sample">{datePreview(style)}</span>
				</label>
			{/each}
		</fieldset>
	</section>

	<section class="card" aria-labelledby="reading-title">
		<h2 class="card-title" id="reading-title">{m.set_reading()}</h2>

		<div class="grid">
			<label class="field">
				<span class="field-label">{m.set_homepage()}</span>
				<select name="homepageId" bind:value={homepageId}>
					{#if !homepageId}
						<option value="">{m.set_no_homepage()}</option>
					{/if}
					{#each data.pages as candidate (candidate.id)}
						<option value={candidate.id}>{candidate.title}</option>
					{/each}
				</select>
				<span class="help">{m.set_homepage_help()}</span>
			</label>

			<label class="field">
				<span class="field-label">{m.set_posts_per_page()}</span>
				<input type="number" name="postsPerPage" bind:value={postsPerPage} min={POSTS_PER_PAGE.min} max={POSTS_PER_PAGE.max} required />
				<span class="help">{m.set_posts_help()}</span>
			</label>
		</div>

	</section>

	<section class="card" aria-labelledby="seo-title">
		<h2 class="card-title" id="seo-title">{m.set_seo()}</h2>
		<p class="card-text">{m.set_seo_text()}</p>

		<div class="grid">
			<label class="field">
				<span class="field-label">{m.common_title()}</span>
				<input type="text" name="seoTitle" bind:value={seoTitle} placeholder={name} />
				<span class="help" class:over={seoTitle.length > 60}>{m.set_chars({ count: seoTitle.length, max: 60 })}</span>
			</label>

			<label class="field">
				<span class="field-label">{m.set_seo_desc()}</span>
				<textarea name="seoDescription" bind:value={seoDescription} rows="3"></textarea>
				<span class="help" class:over={seoDescription.length > 160}>{m.set_chars({ count: seoDescription.length, max: 160 })}</span>
			</label>
		</div>

		<div class="field">
			<span class="field-label" id="seo-image-label">{m.set_share_image()}</span>
			<div class="picker" aria-labelledby="seo-image-label">
				<span class="picker-preview picker-wide">
					{#if seoImage}
						<img src={seoImage} alt="" />
					{:else}
						<Image size={20} />
					{/if}
				</span>
				<button type="button" class="secondary" onclick={() => (picking = 'seo')}>{m.set_pick_media()}</button>
				{#if seoImage}
					<button type="button" class="ghost" onclick={() => (seoImage = '')}><Trash2 size={14} /> {m.common_remove()}</button>
				{/if}
			</div>
			<input type="hidden" name="seoImage" value={seoImage} />
			<span class="help">{m.set_share_help()}</span>
		</div>

		<label class="checkbox">
			<input type="checkbox" name="disallowAiTraining" bind:checked={disallowAiTraining} />
			<span>
				<span class="checkbox-title">{m.set_ai()}</span>
				<span class="help">{aiHelpBefore}<code>Content-Signal: ai-train=no</code>{aiHelpAfter}</span>
			</span>
		</label>

		<div class="serp" aria-label={m.set_serp_aria()}>
			<span class="serp-title">{seoTitle || name}</span>
			<span class="serp-desc">{seoDescription || m.set_serp_empty()}</span>
		</div>
	</section>

	<div class="savebar">
		{#if form?.message}
			<p class="notice" role="alert">{form.message}</p>
		{:else if saved && form?.saved}
			<p class="saved" role="status"><Check size={16} /> {m.set_saved()}</p>
		{/if}
		<button type="submit" class="primary" disabled={saving}>
			{#if saving}<span class="spin"><Loader2 size={16} /></span> {m.common_saving()}{:else}<Save size={16} /> {m.common_save()}{/if}
		</button>
	</div>
</form>

<MediaPicker open={picking !== null} {siteId} onpick={pick} onclose={() => (picking = null)} />

<style>
	.wrap {
		display: flex;
		flex-direction: column;
		gap: 16px;
		padding: 32px 40px 64px;
		max-width: 1080px;
	}

	.card {
		display: flex;
		flex-direction: column;
		gap: 18px;
		padding: 24px;
		min-width: 0;
		border-radius: 16px;
		border: 1px solid var(--color-border);
		background: var(--color-bg-primary);
	}

	.card-title {
		margin: 0;
		font-size: 15px;
		font-weight: 650;
		letter-spacing: -0.01em;
		color: var(--color-text-primary);
	}

	.card-text {
		margin: -10px 0 0;
		font-size: 13px;
		line-height: 1.6;
		color: var(--color-text-secondary);
	}

	.grid {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
		gap: 18px 20px;
	}

	.field {
		display: flex;
		flex-direction: column;
		gap: 6px;
		min-width: 0;
	}

	.field-label {
		font-size: 12.5px;
		font-weight: 600;
		color: var(--color-text-primary);
	}

	.help {
		font-size: 12.5px;
		line-height: 1.55;
		color: var(--color-text-secondary);
	}

	.toggle-row {
		display: flex;
		align-items: flex-start;
		gap: 12px;
		padding: 14px 16px;
		border: 1px solid var(--color-border);
		border-radius: var(--radius-lg, 12px);
		cursor: pointer;
	}

	.toggle-row input {
		width: 18px;
		height: 18px;
		margin-top: 2px;
		accent-color: var(--color-primary);
	}

	.toggle-row > span {
		display: flex;
		flex-direction: column;
		gap: 4px;
	}

	.help.over {
		color: var(--color-warning);
	}

	.field input,
	.field select,
	.field textarea {
		width: 100%;
		padding: 10px 12px;
		border-radius: 10px;
		border: 1px solid var(--color-border);
		background: var(--color-bg-primary);
		color: var(--color-text-primary);
		font: 400 14px/1.4 ui-sans-serif, system-ui, sans-serif;
	}

	.field textarea {
		resize: vertical;
	}

	.field input:focus-visible,
	.field select:focus-visible,
	.field textarea:focus-visible {
		outline: 2px solid var(--color-border-focus);
		outline-offset: 1px;
	}

	.picker {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 10px;
	}

	.picker-preview {
		display: grid;
		place-items: center;
		width: 48px;
		height: 48px;
		overflow: hidden;
		border-radius: 12px;
		border: 1px solid var(--color-border);
		background: var(--color-bg-secondary);
		color: var(--color-text-tertiary);
	}

	.picker-wide {
		width: 96px;
		height: 50px;
	}

	.picker-preview img {
		width: 100%;
		height: 100%;
		object-fit: cover;
	}

	.choices {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
		gap: 8px;
		margin: 0;
		padding: 0;
		border: none;
	}

	.choices legend {
		margin-bottom: 8px;
	}

	.choices-help {
		grid-column: 1 / -1;
		margin: 2px 0 0;
	}

	.choice {
		display: grid;
		grid-template-columns: auto 1fr;
		gap: 2px 10px;
		padding: 12px 14px;
		border-radius: 12px;
		border: 1px solid var(--color-border);
		cursor: pointer;
		transition: border-color 180ms ease, background 180ms ease;
	}

	.choice.selected {
		border-color: var(--color-primary);
		background: color-mix(in srgb, var(--color-primary) 5%, transparent);
	}

	.choice input {
		grid-row: span 2;
		margin-top: 2px;
		accent-color: var(--color-primary);
	}

	.choice-title {
		font-size: 13px;
		font-weight: 600;
		color: var(--color-text-primary);
	}

	.choice-sample {
		font-size: 12.5px;
		color: var(--color-text-secondary);
		font-variant-numeric: tabular-nums;
	}

	.checkbox {
		display: flex;
		align-items: flex-start;
		gap: 10px;
		cursor: pointer;
	}

	.checkbox input {
		margin-top: 3px;
		accent-color: var(--color-primary);
	}

	.checkbox > span {
		display: flex;
		flex-direction: column;
		gap: 2px;
	}

	.checkbox-title {
		font-size: 13.5px;
		font-weight: 600;
		color: var(--color-text-primary);
	}

	.checkbox code {
		font-size: 12px;
	}

	.serp {
		display: flex;
		flex-direction: column;
		gap: 4px;
		padding: 16px 18px;
		border-radius: 12px;
		background: var(--color-bg-secondary);
	}

	.serp-title {
		font-size: 17px;
		color: #1a0dab;
		overflow-wrap: anywhere;
	}

	:global([data-theme='dark']) .serp-title {
		color: #8ab4f8;
	}

	.serp-desc {
		font-size: 13px;
		line-height: 1.55;
		color: var(--color-text-secondary);
	}

	.savebar {
		position: sticky;
		bottom: 16px;
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: flex-end;
		gap: 12px;
		padding: 12px 16px;
		border-radius: 16px;
		border: 1px solid var(--glass-border);
		background: var(--glass-bg);
		backdrop-filter: blur(16px);
		box-shadow: inset 0 1px 0 var(--glass-highlight);
	}

	.saved {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		margin: 0;
		font-size: 13px;
		color: var(--color-success);
	}

	.primary,
	.secondary,
	.ghost {
		display: inline-flex;
		align-items: center;
		gap: 8px;
		border-radius: 999px;
		font: 600 13px/1 ui-sans-serif, system-ui, sans-serif;
		cursor: pointer;
		transition: opacity 180ms ease, transform 180ms ease, background 180ms ease;
	}

	.primary {
		padding: 11px 20px;
		border: none;
		background: var(--color-primary);
		color: var(--color-bg-primary);
	}

	.secondary {
		padding: 8px 14px;
		border: 1px solid var(--color-border);
		background: var(--color-bg-primary);
		color: var(--color-text-primary);
	}

	.ghost {
		padding: 8px 10px;
		border: none;
		background: transparent;
		color: var(--color-text-secondary);
	}

	.primary:hover:not(:disabled) {
		opacity: 0.9;
	}

	.secondary:hover,
	.ghost:hover {
		background: var(--color-bg-tertiary);
	}

	.primary:active:not(:disabled),
	.secondary:active,
	.ghost:active {
		transform: scale(0.98);
	}

	.primary:disabled {
		opacity: 0.5;
		cursor: not-allowed;
	}

	.primary:focus-visible,
	.secondary:focus-visible,
	.ghost:focus-visible {
		outline: 2px solid var(--color-border-focus);
		outline-offset: 2px;
	}

	.spin {
		display: inline-flex;
		animation: spin 900ms linear infinite;
	}

	@keyframes spin {
		to {
			transform: rotate(360deg);
		}
	}

	.status {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 16px;
		flex-wrap: wrap;
	}

	.status-text {
		flex: 1 1 320px;
		min-width: 0;
	}

	.status-line {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: 8px;
		margin: 0 0 6px;
		font-size: 15px;
	}

	.status-tag {
		padding: 2px 10px;
		border-radius: var(--radius-full);
		background: var(--color-warning-bg);
		color: var(--color-warning);
		font-size: 12px;
		font-weight: 600;
	}

	.status-tag.live {
		background: var(--color-success-bg);
		color: var(--color-success);
	}

	.notice {
		margin: 0;
		padding: 10px 14px;
		border-radius: 12px;
		border: 1px solid rgba(180, 35, 24, 0.25);
		background: rgba(180, 35, 24, 0.06);
		color: var(--color-error);
		font-size: 13px;
		line-height: 1.5;
	}

	.translation-box {
		display: flex;
		flex-direction: column;
		gap: 14px;
		padding: 14px;
		border: 1px solid var(--color-border-subtle);
		border-radius: 14px;
		background: var(--color-surface-subtle, rgba(0, 0, 0, 0.02));
	}

	.inline-link {
		margin-left: 6px;
		color: var(--color-accent, currentColor);
		font-weight: 600;
		text-decoration: underline;
		text-underline-offset: 2px;
	}

	.more-langs {
		grid-column: 1 / -1;
		margin-top: 4px;
	}

	.more-langs-toggle {
		display: inline-flex;
		align-items: center;
		gap: 8px;
		padding: 6px 10px;
		border-radius: 8px;
		font-size: 13px;
		font-weight: 600;
		color: var(--color-text-secondary);
		cursor: pointer;
		user-select: none;
	}

	.more-langs-toggle:hover {
		color: var(--color-text-primary);
		background: var(--color-bg-hover, rgba(0, 0, 0, 0.04));
	}

	.more-langs-badge {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		min-width: 20px;
		height: 20px;
		padding: 0 6px;
		border-radius: 999px;
		background: var(--color-accent, #171717);
		color: #ffffff;
		font-size: 11px;
		font-weight: 700;
	}

	.more-langs-grid {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
		gap: 8px;
		margin-top: 10px;
	}

	@media (max-width: 768px) {
		.wrap {
			padding: 20px 16px 48px;
		}

		.card {
			padding: 18px;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.spin {
			animation: none;
		}
	}
</style>
