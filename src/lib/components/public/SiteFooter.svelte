<!--
  LIGHTFRAME — Pied de page du site publié (menu `footer`).
  Fond inversé (couleur du texte), liens en colonnes, nom du site en très grand.
  Un élément de menu avec sous-éléments devient une colonne titrée.
  Options : icônes des réseaux sociaux à droite des liens, menu `legal` dans la barre du bas,
  grand nom masquable ; couleurs et alignements réglables par les variables `--lf-footer-*`.
-->
<script lang="ts">
	import { renderableHref } from '#lib/utils/safe-href.js';
	import type { MenuItem } from '#lib/types/content.js';
	import LanguageSwitcher from './LanguageSwitcher.svelte';
	import { publicText, siteLocale } from '#lib/content-i18n/public-text.js';
	import type { SocialLink } from '#lib/utils/social-links.js';

	const locale = siteLocale();

	let {
		siteName,
		tagline = '',
		items,
		legalItems = [],
		social = [],
		showWordmark = true
	}: {
		siteName: string;
		tagline?: string;
		items: MenuItem[];
		/** Liens de la barre du bas (menu `legal`). */
		legalItems?: MenuItem[];
		social?: SocialLink[];
		showWordmark?: boolean;
	} = $props();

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

				{#if social.length}
					<ul class="lf-f-social">
						{#each social as link (link.id)}
							<li>
								<a href={link.url} target="_blank" rel="noopener noreferrer me" aria-label={link.label}>
									<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false"><path d={link.path} /></svg>
								</a>
							</li>
						{/each}
					</ul>
				{/if}
			</div>
		</div>

		{#if showWordmark}
			<p class="lf-f-wordmark" aria-hidden="true" data-lf-fit><span>{siteName}</span></p>
		{/if}

		<div class="lf-f-bottom">
			<span>© {year} {siteName}</span>
			{#if legalItems.length}
				<ul class="lf-f-legal">
					{#each legalItems as item (item.id)}
						<li>
							<a
								href={renderableHref(item.url)}
								target={isExternal(item.url) ? '_blank' : undefined}
								rel={isExternal(item.url) ? 'noopener noreferrer' : undefined}>{item.label}</a
							>
						</li>
					{/each}
				</ul>
			{:else}
				<span>{publicText(locale().lang, 'rights')}</span>
			{/if}
			<LanguageSwitcher />
		</div>
	</div>
</footer>

<style>
	.lf-footer {
		background: var(--lf-footer-bg, var(--site-text, #111110));
		color: var(--lf-footer-text, var(--site-bg, #f4f1ea));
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
		font-size: var(--lf-footer-link-size, 1rem);
		color: inherit;
		text-decoration: none;
		opacity: var(--lf-footer-link-opacity, 0.8);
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
		opacity: var(--lf-footer-bottom-opacity, 0.6);
	}

	.lf-f-legal {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem 1.5rem;
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.lf-f-legal a {
		color: inherit;
		text-decoration: none;
	}

	.lf-f-legal a:hover {
		color: var(--site-accent, #ff5a1f);
	}

	.lf-f-legal a:focus-visible,
	.lf-f-social a:focus-visible {
		outline: 2px solid var(--site-accent, #ff5a1f);
		outline-offset: 4px;
	}

	.lf-f-social {
		display: flex;
		flex-wrap: wrap;
		align-content: start;
		gap: 0.75rem;
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.lf-f-social a {
		display: grid;
		place-items: center;
		width: 44px;
		height: 44px;
		border: 1px solid var(--lf-footer-social-color, currentColor);
		border-radius: 999px;
		color: var(--lf-footer-social-color, currentColor);
		transition: all 0.2s ease-out;
	}

	.lf-f-social a:hover {
		background: var(--lf-footer-social-color, currentColor);
		color: var(--lf-footer-bg, var(--site-text, #111110));
	}

	.lf-f-social svg {
		fill: currentColor;
	}

	@media (min-width: 900px) {
		.lf-f-top {
			grid-template-columns: minmax(0, 1fr) minmax(0, 1.2fr);
			align-items: var(--lf-footer-align, start);
		}
	}
</style>
