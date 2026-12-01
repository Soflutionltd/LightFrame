<!--
  LIGHTFRAME — Pied de page du site publié (menu `footer`).
  Fond inversé (couleur du texte), liens en colonnes, nom du site en très grand.
  Un élément de menu avec sous-éléments devient une colonne titrée.
-->
<script lang="ts">
	import { renderableHref } from '#lib/utils/safe-href.js';
	import type { MenuItem } from '#lib/supabase/menus.js';
	import LanguageSwitcher from './LanguageSwitcher.svelte';
	import { publicText, siteLocale } from '#lib/content-i18n/public-text.js';

	const locale = siteLocale();

	let {
		siteName,
		tagline = '',
		items
	}: { siteName: string; tagline?: string; items: MenuItem[] } = $props();

	let groups = $derived(items.filter((i) => i.children?.length));
	let links = $derived(items.filter((i) => !i.children?.length));
	let year = new Date().getFullYear();

	function isExternal(url: string): boolean {
		return /^https?:\/\//.test(url);
	}
</script>

<footer class="lf-footer">
	<div class="lf-f-inner">
		<div class="lf-f-top">
			{#if tagline}
				<p class="lf-f-tagline">{tagline}</p>
			{/if}

			<div class="lf-f-cols">
				{#if links.length}
					<ul class="lf-f-list">
						{#each links as item (item.id)}
							<li>
								<a
									href={renderableHref(item.url)}
									target={isExternal(item.url) ? '_blank' : undefined}
									rel={isExternal(item.url) ? 'noopener noreferrer' : undefined}>{item.label}</a
								>
							</li>
						{/each}
					</ul>
				{/if}

				{#each groups as group (group.id)}
					<div>
						<p class="lf-f-heading">{group.label}</p>
						<ul class="lf-f-list">
							{#each group.children ?? [] as child (child.id)}
								<li>
									<a
										href={renderableHref(child.url)}
										target={isExternal(child.url) ? '_blank' : undefined}
										rel={isExternal(child.url) ? 'noopener noreferrer' : undefined}>{child.label}</a
									>
								</li>
							{/each}
						</ul>
					</div>
				{/each}
			</div>
		</div>

		<p class="lf-f-wordmark" aria-hidden="true" data-lf-fit><span>{siteName}</span></p>

		<div class="lf-f-bottom">
			<span>© {year} {siteName}</span>
			<span>{publicText(locale().lang, 'rights')}</span>
			<LanguageSwitcher />
		</div>
	</div>
</footer>

<style>
	.lf-footer {
		background: var(--site-text, #111110);
		color: var(--site-bg, #f4f1ea);
		font-family: var(--site-font-body, inherit);
	}

	.lf-f-inner {
		max-width: 1440px;
		margin: 0 auto;
		padding: clamp(4rem, 10vw, 8rem) clamp(1.25rem, 4vw, 3rem) 2rem;
	}

	.lf-f-top {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 3rem;
	}

	.lf-f-tagline {
		max-width: 28rem;
		margin: 0;
		font-family: var(--site-font-heading, inherit);
		font-size: clamp(1.5rem, 3vw, 2.25rem);
		line-height: 1.15;
		letter-spacing: -0.02em;
		text-wrap: balance;
	}

	.lf-f-cols {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(10rem, 1fr));
		gap: 2.5rem;
	}

	.lf-f-heading {
		margin: 0 0 1rem;
		font-size: 0.75rem;
		letter-spacing: 0.16em;
		text-transform: uppercase;
		opacity: 0.55;
	}

	.lf-f-list {
		display: grid;
		gap: 0.75rem;
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.lf-f-list a {
		font-size: 1rem;
		color: inherit;
		text-decoration: none;
		opacity: 0.8;
		transition: all 0.2s ease-out;
	}

	.lf-f-list a:hover {
		opacity: 1;
		color: var(--site-accent, #ff5a1f);
	}

	.lf-f-list a:focus-visible {
		outline: 2px solid var(--site-accent, #ff5a1f);
		outline-offset: 4px;
	}

	.lf-f-wordmark {
		margin: clamp(4rem, 10vw, 7rem) 0 0;
		font-family: var(--site-font-heading, inherit);
		font-size: clamp(3.5rem, 15vw, 15rem);
		line-height: 0.85;
		letter-spacing: -0.05em;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: clip;
	}

	.lf-f-bottom {
		display: flex;
		flex-wrap: wrap;
		justify-content: space-between;
		gap: 0.5rem 2rem;
		margin-top: 2rem;
		padding-top: 1.5rem;
		border-top: 1px solid color-mix(in srgb, currentColor 18%, transparent);
		font-size: 0.8125rem;
		opacity: 0.6;
	}

	@media (min-width: 900px) {
		.lf-f-top {
			grid-template-columns: minmax(0, 1fr) minmax(0, 1.2fr);
			align-items: start;
		}
	}
</style>
