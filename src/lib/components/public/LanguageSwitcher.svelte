<!--
  LIGHTFRAME — Choix de la langue du site publié (en-tête par défaut ou mode flottant).
  S'appuie sur le widget `LanguageSwitcher` (drapeaux + menu déroulant natif sans JS).
-->
<script lang="ts">
	import LanguageSwitcherWidget from '#lib/components/widgets/LanguageSwitcher.svelte';
	import { siteLocale } from '#lib/content-i18n/public-text.js';

	let { variant = 'inline' }: { variant?: 'inline' | 'floating' | 'header-fallback' } = $props();

	const locale = siteLocale();
	let current = $derived(locale());
</script>

{#if current.alternates.length > 1}
	<div class={['lf-lang-host', `lf-lang-host-${variant}`]}>
		<LanguageSwitcherWidget style="dropdown" showFlags={true} labelMode="code" align="right" />
	</div>
{/if}

<style>
	.lf-lang-host-floating {
		position: fixed;
		left: 16px;
		bottom: 16px;
		z-index: 40;
	}

	.lf-lang-host-header-fallback {
		position: absolute;
		top: 50%;
		right: 16px;
		transform: translateY(-50%);
		z-index: 50;
	}

	@media print {
		.lf-lang-host {
			display: none;
		}
	}
</style>
