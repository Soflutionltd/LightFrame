<!--
  LIGHTFRAME — Widget sélecteur de langue (drapeaux + menu déroulant FR ▾ -> EN, 100 % HTML/CSS).
  Utilisable dans le builder (header FSE ou n'importe quelle section) et en mode statique sans JS.
-->
<script lang="ts">
	import { languageFlag } from '#lib/content-i18n/lang.js';
	import { languageAutonym, publicText, siteLocale } from '#lib/content-i18n/public-text.js';

	interface Props {
		style?: 'dropdown' | 'inline' | 'pills';
		showFlags?: boolean;
		labelMode?: 'code' | 'name' | 'both';
		align?: 'left' | 'center' | 'right';
		textColor?: string;
		bgColor?: string;
		borderRadius?: string;
		/** En mode éditeur, montre un aperçu même si le site n'a pas encore de langue secondaire. */
		previewFallback?: boolean;
		inlineStyles?: string;
	}

	let {
		style = 'dropdown',
		showFlags = true,
		labelMode = 'code',
		align = 'right',
		textColor = '',
		bgColor = '',
		borderRadius = '999px',
		previewFallback = false,
		inlineStyles = ''
	}: Props = $props();

	const locale = siteLocale();
	let current = $derived(locale());

	let effectiveAlternates = $derived(
		current.alternates.length > 1
			? current.alternates
			: previewFallback || current.inEditor
				? [
						{ lang: current.lang || 'fr', href: '#' },
						{ lang: current.lang === 'en' ? 'fr' : 'en', href: '#' }
					]
				: []
	);

	let activeAlt = $derived(
		effectiveAlternates.find((alt) => alt.lang === current.lang) ?? effectiveAlternates[0] ?? null
	);

	function formatLabel(code: string): string {
		const upper = code.toUpperCase();
		if (labelMode === 'name') return languageAutonym(code);
		if (labelMode === 'both') return `${languageAutonym(code)} (${upper})`;
		return upper;
	}

	function resolveHref(alt: { lang: string; href: string }): string {
		if (alt.href === '#' || !current.autoDetect) return alt.href;
		const sep = alt.href.includes('?') ? '&' : '?';
		return `${alt.href}${sep}lf_lang=${encodeURIComponent(alt.lang)}`;
	}

	let customStyle = $derived(
		[
			textColor ? `--lf-lang-color:${textColor}` : '',
			bgColor ? `--lf-lang-bg:${bgColor}` : '',
			borderRadius ? `--lf-lang-radius:${borderRadius}` : '',
			inlineStyles
		]
			.filter(Boolean)
			.join(';')
	);
</script>

{#if effectiveAlternates.length > 1}
	<div
		class={['lf-lang-widget', `lf-lang-align-${align}`, `lf-lang-style-${style}`]}
		style={customStyle || undefined}
	>
		{#if style === 'dropdown' && activeAlt}
			<details class="lf-lang-dd">
				<summary
					class="lf-lang-trigger"
					aria-label={`${publicText(current.lang, 'language')}: ${languageAutonym(activeAlt.lang)}`}
				>
					{#if showFlags}
						<span class="lf-lang-flag" aria-hidden="true">{languageFlag(activeAlt.lang)}</span>
					{/if}
					<span class="lf-lang-label">{formatLabel(activeAlt.lang)}</span>
					<svg class="lf-lang-caret" width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
						<path d="M3 4.5L6 7.5L9 4.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" />
					</svg>
				</summary>
				<nav class="lf-lang-menu" aria-label={publicText(current.lang, 'language')}>
					<ul>
						{#each effectiveAlternates as alt (alt.lang)}
							<li>
								<a
									href={resolveHref(alt)}
									hreflang={alt.lang}
									lang={alt.lang}
									aria-current={alt.lang === current.lang ? 'true' : undefined}
									title={languageAutonym(alt.lang)}
								>
									{#if showFlags}
										<span class="lf-lang-flag" aria-hidden="true">{languageFlag(alt.lang)}</span>
									{/if}
									<span class="lf-lang-name">{labelMode === 'code' ? `${alt.lang.toUpperCase()} · ${languageAutonym(alt.lang)}` : formatLabel(alt.lang)}</span>
								</a>
							</li>
						{/each}
					</ul>
				</nav>
			</details>
		{:else}
			<nav class="lf-lang-list" aria-label={publicText(current.lang, 'language')}>
				<ul>
					{#each effectiveAlternates as alt (alt.lang)}
						<li>
							<a
								href={resolveHref(alt)}
								hreflang={alt.lang}
								lang={alt.lang}
								aria-current={alt.lang === current.lang ? 'true' : undefined}
								title={languageAutonym(alt.lang)}
							>
								{#if showFlags}
									<span class="lf-lang-flag" aria-hidden="true">{languageFlag(alt.lang)}</span>
								{/if}
								<span>{formatLabel(alt.lang)}</span>
							</a>
						</li>
					{/each}
				</ul>
			</nav>
		{/if}
	</div>
{/if}

<style>
	.lf-lang-widget {
		display: flex;
		align-items: center;
		color: var(--lf-lang-color, inherit);
		font-size: 13px;
		line-height: 1;
	}

	.lf-lang-align-left {
		justify-content: flex-start;
	}

	.lf-lang-align-center {
		justify-content: center;
	}

	.lf-lang-align-right {
		justify-content: flex-end;
	}

	.lf-lang-flag {
		font-size: 15px;
		line-height: 1;
	}

	/* Dropdown (natif <details>, 0 JS) */
	.lf-lang-dd {
		position: relative;
		display: inline-block;
	}

	.lf-lang-trigger {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		min-height: 34px;
		padding: 0 11px;
		border: 1px solid color-mix(in srgb, currentColor 18%, transparent);
		border-radius: var(--lf-lang-radius, 999px);
		background: var(--lf-lang-bg, color-mix(in srgb, var(--site-bg, #ffffff) 82%, transparent));
		color: inherit;
		font-size: 12px;
		font-weight: 600;
		letter-spacing: 0.04em;
		cursor: pointer;
		list-style: none;
		user-select: none;
		transition: border-color 0.2s ease, background-color 0.2s ease;
	}

	.lf-lang-trigger::-webkit-details-marker {
		display: none;
	}

	.lf-lang-trigger:hover {
		border-color: color-mix(in srgb, currentColor 38%, transparent);
	}

	.lf-lang-trigger:focus-visible {
		outline: 2px solid currentColor;
		outline-offset: 2px;
	}

	.lf-lang-caret {
		opacity: 0.7;
		transition: transform 0.2s ease;
	}

	.lf-lang-dd[open] .lf-lang-caret {
		transform: rotate(180deg);
	}

	.lf-lang-menu {
		position: absolute;
		top: calc(100% + 6px);
		right: 0;
		z-index: 60;
		min-width: 160px;
		max-height: 320px;
		overflow-y: auto;
		padding: 5px;
		border: 1px solid color-mix(in srgb, var(--site-text, #171717) 12%, transparent);
		border-radius: 12px;
		background: var(--site-bg, #ffffff);
		color: var(--site-text, #171717);
		box-shadow: 0 12px 32px rgba(0, 0, 0, 0.14);
	}

	.lf-lang-align-left .lf-lang-menu {
		left: 0;
		right: auto;
	}

	.lf-lang-menu ul {
		display: flex;
		flex-direction: column;
		gap: 2px;
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.lf-lang-menu a {
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 8px 10px;
		border-radius: 8px;
		color: inherit;
		font-size: 13px;
		font-weight: 500;
		text-decoration: none;
		white-space: nowrap;
		transition: background-color 0.15s ease;
	}

	.lf-lang-menu a:hover,
	.lf-lang-menu a:focus-visible {
		background: color-mix(in srgb, currentColor 8%, transparent);
	}

	.lf-lang-menu a[aria-current='true'] {
		background: color-mix(in srgb, currentColor 10%, transparent);
		font-weight: 700;
	}

	/* Inline & pills */
	.lf-lang-list ul {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 4px;
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.lf-lang-list a {
		display: inline-flex;
		align-items: center;
		gap: 5px;
		min-height: 32px;
		padding: 0 9px;
		border-radius: var(--lf-lang-radius, 999px);
		color: inherit;
		font-size: 12px;
		font-weight: 600;
		letter-spacing: 0.04em;
		text-decoration: none;
		opacity: 0.65;
		transition: opacity 0.2s ease, background-color 0.2s ease;
	}

	.lf-lang-style-pills .lf-lang-list a {
		border: 1px solid color-mix(in srgb, currentColor 16%, transparent);
		background: var(--lf-lang-bg, transparent);
	}

	.lf-lang-list a:hover,
	.lf-lang-list a:focus-visible,
	.lf-lang-list a[aria-current='true'] {
		opacity: 1;
	}

	.lf-lang-style-pills .lf-lang-list a[aria-current='true'] {
		border-color: currentColor;
		background: color-mix(in srgb, currentColor 10%, transparent);
	}

	.lf-lang-list a:focus-visible {
		outline: 2px solid currentColor;
		outline-offset: 2px;
	}

	@media print {
		.lf-lang-widget {
			display: none;
		}
	}
</style>
