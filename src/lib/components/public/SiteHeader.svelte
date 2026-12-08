<!--
  LIGHTFRAME — En-tête du site publié (menu `primary`).
  Fixe en haut, transparent au repos, verre dépoli dès que la page défile.
  Sous 900 px : bouton menu et navigation plein écran.
  Un lien avec sous-liens les déroule au survol et au clavier (CSS seul) ; sur téléphone ils
  sont listés sous leur parent. Un titre sans adresse n'ouvre que sa liste.
-->
<script lang="ts">
	import { renderableHref } from '#lib/utils/safe-href.js';
	import { page } from '$app/state';
	import type { MenuItem } from '#lib/types/content.js';
	import LanguageSwitcher from './LanguageSwitcher.svelte';
	import { localHref, publicText, siteLocale } from '#lib/content-i18n/public-text.js';

	const locale = siteLocale();

	let { siteName, items, logo = '' }: { siteName: string; items: MenuItem[]; logo?: string } = $props();

	let pathname = $derived(page.url.pathname);

	function isActive(url: string): boolean {
		if (!url.startsWith('/')) return false;
		if (url === '/' || url === localHref(locale(), '/')) return pathname === url;
		return pathname === url || pathname.startsWith(`${url}/`);
	}

	function pad(n: number): string {
		return String(n).padStart(2, '0');
	}
</script>

<header class="lf-header" data-lf-header>
	<div class="lf-header-inner">
		<a href={localHref(locale(), '/')} class="lf-wordmark" class:has-logo={Boolean(logo)}>
			{#if logo}
				<img src={logo} alt={siteName} class="lf-logo" draggable="false" />
			{:else}
				{siteName}
			{/if}
		</a>

		<nav class="lf-nav" aria-label={publicText(locale().lang, 'mainNav')}>
			<ul>
				{#each items as item (item.id)}
					<li class:has-sub={Boolean(item.children?.length)}>
						{#if item.url || !item.children?.length}
							<a
								href={renderableHref(item.url)}
								class="lf-top"
								class:is-active={isActive(item.url)}
								aria-current={isActive(item.url) ? 'page' : undefined}>{item.label}</a
							>
						{:else}
							<button type="button" class="lf-top" aria-haspopup="true">{item.label}</button>
						{/if}
						{#if item.children?.length}
							<ul class="lf-sub">
								{#each item.children as child (child.id)}
									<li>
										<a href={renderableHref(child.url)} aria-current={isActive(child.url) ? 'page' : undefined}>{child.label}</a>
									</li>
								{/each}
							</ul>
						{/if}
					</li>
				{/each}
			</ul>
		</nav>

		{#if locale().alternates.length > 1}
			<div class="lf-lang-slot"><LanguageSwitcher /></div>
		{/if}

		<button
			type="button"
			class="lf-burger"
			aria-expanded="false"
			aria-controls="lf-mobile-nav"
			aria-label={publicText(locale().lang, 'menuOpen')}
			data-lf-burger
			data-lf-open={publicText(locale().lang, 'menuOpen')}
			data-lf-close={publicText(locale().lang, 'menuClose')}
		>
			<span></span>
			<span></span>
		</button>
	</div>
</header>

<div id="lf-mobile-nav" class="lf-overlay" data-lf-mobile-nav hidden>
	<nav aria-label={publicText(locale().lang, 'mobileNav')}>
		<ul>
			{#each items as item, i (item.id)}
				<li class="lf-m-item" style:--lf-m-rank={i}>
					{#if item.url || !item.children?.length}
						<a class="lf-m-top" href={renderableHref(item.url)} aria-current={isActive(item.url) ? 'page' : undefined}>
							<span class="lf-m-index">{pad(i + 1)}</span>
							<span class="lf-m-label">{item.label}</span>
						</a>
					{:else}
						<p class="lf-m-top">
							<span class="lf-m-index">{pad(i + 1)}</span>
							<span class="lf-m-label">{item.label}</span>
						</p>
					{/if}
					{#if item.children?.length}
						<ul class="lf-m-sub">
							{#each item.children as child (child.id)}
								<li>
									<a href={renderableHref(child.url)} aria-current={isActive(child.url) ? 'page' : undefined}>{child.label}</a>
								</li>
							{/each}
						</ul>
					{/if}
				</li>
			{/each}
		</ul>
	</nav>
</div>

<style>
	.lf-header {
		position: sticky;
		top: 0;
		z-index: 60;
		border-bottom: 1px solid transparent;
		transition: all 0.35s ease-out;
	}

	.lf-header:global(.is-scrolled) {
		background: color-mix(in srgb, var(--site-bg, #f4f1ea) 82%, transparent);
		backdrop-filter: saturate(1.4) blur(18px);
		-webkit-backdrop-filter: saturate(1.4) blur(18px);
		border-bottom-color: var(--site-border, rgba(17, 17, 16, 0.1));
	}

	.lf-header-inner {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 2rem;
		max-width: 1440px;
		height: 76px;
		margin: 0 auto;
		padding: 0 clamp(1.25rem, 4vw, 3rem);
	}

	.lf-wordmark {
		min-width: 0;
		font-family: var(--site-font-heading, inherit);
		font-size: 1.625rem;
		line-height: 1;
		letter-spacing: -0.02em;
		color: var(--site-text, #111110);
		text-decoration: none;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
		transition: all 0.2s ease-out;
	}

	.lf-wordmark:hover {
		color: var(--site-accent, #ff5a1f);
	}

	.lf-wordmark.has-logo {
		display: inline-flex;
		align-items: center;
		overflow: visible;
	}

	.lf-logo {
		display: block;
		height: var(--lf-header-logo-height, 40px);
		width: auto;
		max-width: 60vw;
		user-select: none;
	}

	.lf-nav {
		display: none;
	}

	.lf-lang-slot {
		display: flex;
		align-items: center;
		margin-left: auto;
	}

	.lf-nav > ul {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.25rem 2rem;
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.lf-nav .lf-top {
		position: relative;
		display: inline-block;
		padding: 0.5rem 0;
		font-size: 0.75rem;
		font-weight: 500;
		letter-spacing: 0.16em;
		text-transform: uppercase;
		color: var(--site-text, #111110);
		text-decoration: none;
		transition: all 0.2s ease-out;
	}

	.lf-nav .lf-top::after {
		content: '';
		position: absolute;
		left: 0;
		right: 0;
		bottom: 0.2rem;
		height: 1px;
		background: var(--site-accent, #ff5a1f);
		transform: scaleX(0);
		transform-origin: right;
		transition: transform 0.4s cubic-bezier(0.22, 1, 0.36, 1);
	}

	.lf-nav .lf-top:hover::after,
	.lf-nav .has-sub:focus-within > .lf-top::after,
	.lf-nav .lf-top.is-active::after {
		transform: scaleX(1);
		transform-origin: left;
	}

	.lf-nav .lf-top.is-active {
		color: var(--site-accent, #ff5a1f);
	}

	.lf-nav button.lf-top {
		border: 0;
		background: none;
		font-family: inherit;
		line-height: inherit;
		cursor: default;
	}

	.lf-nav .has-sub {
		position: relative;
	}

	.lf-sub {
		position: absolute;
		top: 100%;
		left: -1.25rem;
		z-index: 1;
		min-width: 15rem;
		margin: 0;
		padding: 0.5rem 1.25rem 0.75rem;
		list-style: none;
		background: var(--site-bg, #f4f1ea);
		border: 1px solid var(--site-border, rgba(17, 17, 16, 0.12));
		visibility: hidden;
		opacity: 0;
		transform: translateY(-4px);
		transition:
			opacity 0.2s ease-out,
			transform 0.2s ease-out,
			visibility 0.2s;
	}

	/* Masqué, le déroulant compte quand même dans la largeur de la page : le dernier s'ouvre vers la gauche. */
	.lf-nav > ul > li:last-child > .lf-sub {
		left: auto;
		right: -1.25rem;
	}

	.lf-nav .has-sub:hover > .lf-sub,
	.lf-nav .has-sub:focus-within > .lf-sub {
		visibility: visible;
		opacity: 1;
		transform: none;
	}

	.lf-sub a {
		display: block;
		padding: 0.6rem 0;
		font-family: var(--site-font-heading, inherit);
		font-size: 1.125rem;
		line-height: 1.2;
		color: var(--site-text, #111110);
		text-decoration: none;
		border-bottom: 1px solid var(--site-border, rgba(17, 17, 16, 0.1));
		transition: color 0.2s ease-out;
	}

	.lf-sub li:last-child a {
		border-bottom-color: transparent;
	}

	.lf-sub a:hover,
	.lf-sub a[aria-current='page'] {
		color: var(--site-accent, #ff5a1f);
	}

	.lf-nav .lf-top:focus-visible,
	.lf-sub a:focus-visible,
	.lf-m-sub a:focus-visible,
	.lf-wordmark:focus-visible,
	.lf-burger:focus-visible {
		outline: 2px solid var(--site-accent, #ff5a1f);
		outline-offset: 4px;
	}

	.lf-burger {
		position: relative;
		width: 44px;
		height: 44px;
		flex-shrink: 0;
		border: 1px solid var(--site-border, rgba(17, 17, 16, 0.12));
		border-radius: 999px;
		background: transparent;
		cursor: pointer;
		transition: all 0.2s ease-out;
	}

	.lf-burger:hover {
		border-color: var(--site-text, #111110);
	}

	.lf-burger span {
		position: absolute;
		left: 13px;
		right: 13px;
		height: 1.5px;
		background: var(--site-text, #111110);
		transition: transform 0.35s cubic-bezier(0.22, 1, 0.36, 1);
	}

	.lf-burger span:first-child {
		top: 17px;
	}

	.lf-burger span:last-child {
		top: 25px;
	}

	.lf-burger:global(.is-open) span:first-child {
		transform: translateY(4px) rotate(45deg);
	}

	.lf-burger:global(.is-open) span:last-child {
		transform: translateY(-4px) rotate(-45deg);
	}

	.lf-overlay {
		position: fixed;
		inset: 0;
		z-index: 55;
		overflow-y: auto;
		padding: 7rem clamp(1.25rem, 6vw, 3rem) 3rem;
		background: var(--site-bg, #f4f1ea);
	}

	/* `hidden` est levé par le script du site (site-runtime) à l'ouverture du menu. */
	.lf-overlay[hidden] {
		display: none;
	}

	@media (prefers-reduced-motion: no-preference) {
		.lf-m-item {
			animation: lf-m-in 0.7s cubic-bezier(0.16, 1, 0.3, 1) both;
			animation-delay: calc(var(--lf-m-rank, 0) * 60ms);
		}
	}

	@keyframes lf-m-in {
		from {
			opacity: 0;
			transform: translateY(48px);
		}
	}

	.lf-overlay ul {
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.lf-m-top {
		display: flex;
		align-items: baseline;
		gap: 1rem;
		padding: 0.75rem 0;
		border-bottom: 1px solid var(--site-border, rgba(17, 17, 16, 0.1));
		color: var(--site-text, #111110);
		text-decoration: none;
		transition: all 0.2s ease-out;
	}

	p.lf-m-top {
		margin: 0;
	}

	a.lf-m-top:hover,
	a.lf-m-top[aria-current='page'],
	.lf-m-sub a:hover,
	.lf-m-sub a[aria-current='page'] {
		color: var(--site-accent, #ff5a1f);
	}

	.lf-overlay .lf-m-sub {
		padding: 0.25rem 0 0.75rem 2.75rem;
	}

	.lf-m-sub a {
		display: block;
		padding: 0.55rem 0;
		font-family: var(--site-font-heading, inherit);
		font-size: 1.375rem;
		line-height: 1.2;
		color: var(--site-text, #111110);
		text-decoration: none;
		transition: color 0.2s ease-out;
	}

	.lf-m-index {
		font-size: 0.75rem;
		letter-spacing: 0.16em;
		color: var(--site-accent, #ff5a1f);
	}

	.lf-m-label {
		font-family: var(--site-font-heading, inherit);
		font-size: clamp(2.5rem, 11vw, 4.5rem);
		line-height: 1;
		letter-spacing: -0.03em;
	}

	@media (min-width: 900px) {
		.lf-nav {
			display: block;
			margin-left: auto;
		}

		.lf-lang-slot {
			margin-left: 0;
		}

		.lf-burger {
			display: none;
		}
	}
</style>
