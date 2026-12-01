<!--
  LIGHTFRAME — Choix de la langue du site publié.
  Chaque lien mène à la même page dans l'autre langue ; absent quand le site n'a qu'une langue.
-->
<script lang="ts">
	import { languageAutonym, publicText, siteLocale } from '#lib/content-i18n/public-text.js';

	let { variant = 'inline' }: { variant?: 'inline' | 'floating' } = $props();

	const locale = siteLocale();
	let current = $derived(locale());
</script>

{#if current.alternates.length > 1}
	<nav class={['lf-lang', `lf-lang-${variant}`]} aria-label={publicText(current.lang, 'language')}>
		<ul>
			{#each current.alternates as alternate (alternate.lang)}
				<li>
					<a
						href={alternate.href}
						hreflang={alternate.lang}
						lang={alternate.lang}
						aria-current={alternate.lang === current.lang ? 'true' : undefined}
						title={languageAutonym(alternate.lang)}>{alternate.lang.toUpperCase()}</a
					>
				</li>
			{/each}
		</ul>
	</nav>
{/if}

<style>
	.lf-lang ul {
		display: flex;
		gap: 2px;
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.lf-lang a {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		min-width: 32px;
		min-height: 32px;
		padding: 0 6px;
		border-radius: 999px;
		color: inherit;
		font-size: 12px;
		font-weight: 600;
		letter-spacing: 0.04em;
		text-decoration: none;
		opacity: 0.6;
		transition: opacity 0.2s ease;
	}

	.lf-lang a:hover,
	.lf-lang a:focus-visible,
	.lf-lang a[aria-current='true'] {
		opacity: 1;
	}

	.lf-lang a:focus-visible {
		outline: 2px solid currentColor;
		outline-offset: 2px;
	}

	.lf-lang-floating {
		position: fixed;
		left: 16px;
		bottom: 16px;
		z-index: 40;
		padding: 4px;
		border-radius: 999px;
		background: var(--site-bg, #ffffff);
		color: var(--site-text, #171717);
		box-shadow: 0 6px 24px rgba(0, 0, 0, 0.12);
	}

	@media print {
		.lf-lang {
			display: none;
		}
	}
</style>
