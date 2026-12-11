<!--
  LIGHTFRAME — Rendu d'une page de site publié (réutilisable).
  Utilisé par le routing racine (instance mono-site) et la preview /sites/[slug].
-->
<script lang="ts">
	import { readableOn } from '#lib/utils/contrast.js';
	import { siteCssVars } from '#lib/utils/site-css-vars.js';
	import { socialLinks } from '#lib/utils/social-links.js';
	import { safeImageSrc } from '#lib/utils/rich-text.js';
	import { resolveWidgetComponent } from '#lib/utils/widget-registry.js';
	import { buildWidgetComponentsSync } from '#lib/utils/widget-registry-ssr.js';
	import { parseExtensions } from '#lib/extensions/index.js';
	import { extensionWidgetContextProps } from '#lib/extensions/widgets.js';
	import { page as appPage } from '$app/state';
	import Section from '#lib/components/widgets/Section.svelte';
	import Container from '#lib/components/widgets/Container.svelte';
	import Grid from '#lib/components/widgets/Grid.svelte';
	import BlogList from '#lib/components/widgets/BlogList.svelte';
	import CollectionGrid from '#lib/components/widgets/CollectionGrid.svelte';
	import CollectionLoop from '#lib/components/widgets/CollectionLoop.svelte';
	import SyncedPart from '#lib/components/widgets/SyncedPart.svelte';
	import SiteSearch from '#lib/components/widgets/SiteSearch.svelte';
	import SiteLogo from '#lib/components/widgets/SiteLogo.svelte';
	import NavMenu from '#lib/components/widgets/NavMenu.svelte';
	import { sanitizeCustomCss } from '#lib/utils/custom-css.js';
	import { compileBlocksCss } from '#lib/utils/block-css.js';
	import { normalizeCollectionSlug, type PublicCollectionData } from '#lib/utils/collections.js';
	import type { SearchView } from '#lib/utils/search.js';
	import PostComments from '#lib/components/public/PostComments.svelte';
	import { untrack, type Snippet } from 'svelte';
	import type { PostCommentsView } from '#lib/utils/comments.js';
	import SiteHeader from '#lib/components/public/SiteHeader.svelte';
	import SiteFooter from '#lib/components/public/SiteFooter.svelte';
	import SiteAnalytics from '#lib/components/public/SiteAnalytics.svelte';
	// Import direct : le fichier commun d'icônes tirerait tout le jeu d'icônes de l'admin chez les visiteurs.
	import PenSquare from 'phosphor-svelte/lib/NotePencilIcon';
	import Printer from 'phosphor-svelte/lib/PrinterIcon';
	import { BARE_PARAM, DEVICE_FRAME_NAME, EMBED_PARAM, SHELL_PARAM, type DeviceFrameMessage } from '#lib/utils/preview-protocol.js';
	import type { Block, Page, Site, SiteTemplateParts } from '#lib/types/index.js';
	import type { MenuItem } from '#lib/types/content.js';
	import { publicPageContent } from '#lib/utils/page-content.js';
	import { siteFontFaces } from '#lib/site-fonts.js';
	import { buildJsonLd, serializeJsonLd, type JsonLdNode } from '#lib/utils/json-ld.js';
	import { pageMetaDescription, pageMetaImage, pageMetaTitle } from '#lib/utils/seo-meta.js';
	import { resolveBlockProps, type RenderScope } from '#lib/render/bindings.js';
	import { resolveSiteSettings, siteOgLocale } from '#lib/utils/site-settings.js';
	import { hasLanguageSwitcherBlock } from '#lib/utils/header-language-switcher.js';
	import { initSite } from '#lib/site-runtime/runtime.js';
	import vitalsUrl from 'web-vitals?url';
	import type { BlogPaging, PublicPost } from '#lib/utils/blog.js';
	import LanguageSwitcher from '#lib/components/public/LanguageSwitcher.svelte';
	import { publicText, setSiteLocale } from '#lib/content-i18n/public-text.js';
	import { setSiteImages } from '#lib/utils/site-images.js';
	import type { ImageManifest } from '#lib/utils/responsive-image.js';

	interface ArtworkItem {
		title: string;
		artist: string;
		year: string;
		medium: string;
		image: string;
		status: string;
	}

	let {
		site,
		page,
		artworks = [],
		posts = [],
		collections = {},
		blogPaging = null,
		menus = { primary: [], footer: [] },
		templateParts = undefined,
		editable = false,
		pageId,
		scope = {},
		preview = false,
		structuredData = [],
		i18n = null,
		feed = false,
		search = null,
		comments = null,
		children
	}: {
		site: Site;
		page: Page;
		artworks?: ArtworkItem[];
		/** Articles publiés lus par les blocs BlogList. */
		posts?: PublicPost[];
		/** Collections chargées en SSR pour les blocs CollectionGrid reliés par slug. */
		collections?: Record<string, PublicCollectionData>;
		/** Pagination de la liste des articles, sur `/blog` seulement. */
		blogPaging?: BlogPaging | null;
		/** Menus `primary` / `footer` : l'en-tête et le pied de page n'apparaissent que s'ils ont des liens. */
		menus?: { primary: MenuItem[]; footer: MenuItem[]; legal?: MenuItem[] };
		/** Zones globales éditables (header, footer, overlay) ; absent = lu depuis `page.data`. */
		templateParts?: SiteTemplateParts;
		editable?: boolean;
		pageId: string;
		/** Contexte des liaisons de blocs (ex. `{ item: artwork }` sur une fiche). */
		scope?: RenderScope;
		/** Aperçu : brouillon de la page (styles et menus déjà résolus par le serveur). */
		preview?: boolean;
		/** Nœuds JSON-LD calculés au chargement (fil d'Ariane, œuvre, personne). */
		structuredData?: JsonLdNode[];
		/** Langue servie et même page dans les autres langues ; absent sur l'ancien rendu multi-site. */
		i18n?: { lang: string; main: string; prefix: string; alternates: Array<{ lang: string; href: string }> } | null;
		/** Annonce le flux RSS des articles (pages du blog). */
		feed?: boolean;
		/** Recherche lancée, lue par les blocs SiteSearch (page /search). */
		search?: SearchView | null;
		/** Commentaires de l'article (fiche d'un article, commentaires ouverts). */
		comments?: PostCommentsView | null;
		/** Contenu propre à une page (boutique, panier, commande), affiché après les blocs. */
		children?: Snippet;
	} = $props();

	let lang = $derived(i18n?.lang ?? resolveSiteSettings(site.settings).language);
	let autoDetectLang = $derived(resolveSiteSettings(site.settings).autoDetectLanguage);
	setSiteLocale(() => ({ lang, prefix: i18n?.prefix ?? '', alternates: i18n?.alternates ?? [], autoDetect: autoDetectLang }));
	// Dimensions et tailles réduites des images, déposées par le chargement serveur de la page.
	setSiteImages(() => (appPage.data as { images?: ImageManifest }).images ?? {});
	let alternates = $derived(i18n?.alternates ?? []);
	let mainAlternate = $derived(alternates.find((alternate) => alternate.lang === i18n?.main));

	/**
	 * Le bouton « Modifier » ouvre le constructeur complet sur cette page.
	 * Sur une instance à site unique, cette adresse est réécrite en /admin/editor.
	 */
	let editorHref = $derived(`/app/sites/${site.id}/editor?page=${encodeURIComponent(pageId)}`);
	/** Page affichée dans le cadre de l'éditeur : blocs repérables, contenu piloté par l'éditeur. */
	let embedded = $derived(preview && appPage.url.searchParams.get(EMBED_PARAM) === '1');
	/** Aperçu complet demandé dans un cadre hôte (panneau MCP App) : garde `PreviewShell`. */
	let forcedShell = $derived(preview && !embedded && appPage.url.searchParams.get(SHELL_PARAM) === '1');
	/** Jeton signé présent dans l'URL quand l'aperçu tourne sans cookie tiers. */
	let previewToken = $derived(appPage.url.searchParams.get('lf-token'));
	/** Dans le cadre de l'éditeur. Le cadre de l'aperçu, lui, garde un aperçu complet. */
	let inFrame = $state(false);
	/** Dans le cadre de l'aperçu, sous sa barre : c'est là que la page suit le brouillon et se commente. */
	let inDevice = $state(false);
	/** Adresse à montrer dans le cadre de l'aperçu ; vide tant que la page n'est pas en place dans le navigateur. */
	let shellSrc = $state('');
	/** Capture d'écran : l'aperçu seul, sans barre ni cadre. */
	let bare = $derived(appPage.url.searchParams.has(BARE_PARAM));
	/** Aperçu ouvert dans une fenêtre (ou panneau MCP App) : la barre en haut, le site en dessous dans son cadre. */
	let shell = $derived(preview && !embedded && !bare && !inFrame && !inDevice && shellSrc !== '');
	/** Rattachés à la page : une navigation dans le cadre ne garde pas les blocs de la précédente. */
	let live = $state<{ pageId: string; blocks: Block[] } | null>(null);
	let liveBlocks = $derived(live && live.pageId === page.id ? live.blocks : null);
	/**
	 * Aperçu ouvert hors du constructeur : il suit le brouillon en direct. Une page traduite garde
	 * son rendu du serveur, les modifications arrivant dans la langue principale.
	 */
	let followsDraft = $derived(preview && inDevice && (!i18n || i18n.lang === i18n.main));
	let liveConnected = $state(false);
	/** Aperçu hors du constructeur : membres et relecteurs (lien d'aperçu) peuvent commenter la page. */
	let commentable = $derived(preview && inDevice);
	let commentsVersion = $state(0);

	$effect(() => {
		const framed = window.parent !== window;
		const wantShell = untrack(() => forcedShell);
		inDevice = framed && window.name === DEVICE_FRAME_NAME;
		inFrame = framed && !inDevice && !wantShell;
		// Lue une fois : le cadre navigue ensuite seul, et la fenêtre suit son adresse.
		if (!framed || (wantShell && !inDevice)) {
			shellSrc = untrack(() => {
				const inner = new URL(appPage.url.href);
				inner.searchParams.delete(SHELL_PARAM);
				return inner.pathname + inner.search;
			});
		}
	});

	/** La barre est dans la fenêtre qui porte le cadre : c'est la page du cadre qui lui dit si le brouillon est suivi. */
	$effect(() => {
		if (!inDevice) return;
		const message: DeviceFrameMessage = { type: 'lf:device-live', connected: followsDraft && liveConnected };
		window.parent.postMessage(message, location.origin);
	});

	let draftChanges = 0;

	/** Et quelle page elle montre, à chaque navigation et à chaque changement du brouillon. */
	$effect(() => {
		if (!inDevice) return;
		// Relu pour repartir à chaque changement du brouillon affiché.
		void displayBlocks;
		draftChanges += 1;
		const message: DeviceFrameMessage = {
			type: 'lf:device-page',
			href: appPage.url.href,
			title: metaTitle,
			pageId: page.id,
			editable: editable && (!i18n || i18n.lang === i18n.main),
			change: draftChanges
		};
		window.parent.postMessage(message, location.origin);
	});

	/**
	 * Un lien vers un autre site s'ouvre à part : la plupart refusent de s'afficher dans un cadre.
	 * Un lien de ce site s'ouvre dans la fenêtre qui porte le cadre : le domaine peut servir des
	 * chemins depuis une autre application (questionnaire, compte…), qui refusent le cadre et que le
	 * routeur de LightFrame ne sait pas afficher. Une page LightFrame y revient dans l'aperçu.
	 */
	$effect(() => {
		if (!inDevice) return;
		function openLink(event: MouseEvent) {
			if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
			const link = event.target instanceof Element ? event.target.closest('a[href]') : null;
			if (!(link instanceof HTMLAnchorElement) || link.target || link.hasAttribute('download')) return;
			if (!/^https?:$/.test(link.protocol)) return;
			if (link.origin !== location.origin) {
				event.preventDefault();
				window.open(link.href, '_blank', 'noopener');
				return;
			}
			// Ancre de la page affichée : le cadre défile, sans quitter la page.
			if (link.pathname === location.pathname && link.search === location.search && link.hash) return;
			event.preventDefault();
			const target = new URL(link.href);
			if (previewToken) {
				target.searchParams.set('lf-token', previewToken);
				target.searchParams.set(SHELL_PARAM, '1');
			}
			window.parent.location.assign(target.href);
		}
		// En capture : avant le routeur de SvelteKit, qui écoute le clic plus haut.
		document.addEventListener('click', openLink, true);
		return () => document.removeEventListener('click', openLink, true);
	});

	let fontFaces = $derived(siteFontFaces(site.global_styles?.fonts, site.global_styles?.installedFonts));
	let motionEnabled = $derived(site.global_styles?.motion === 'reveal');
	/**
	 * Comportements du site (menu, apparitions, compteurs, parallaxe) : le même script que sur
	 * les pages servies sans hydratation, relancé à chaque changement de page.
	 */
	$effect(() => {
		void page.id;
		// Deux articles partagent le même modèle de page : l'adresse relance aussi (menu refermé).
		void appPage.url.pathname;
		return initSite(document);
	});
	/** Live public, brouillon (aperçu) ou blocs en direct de l'éditeur (cadre). */
	let displayBlocks = $derived(
		preview
			? (liveBlocks ?? page.content?.blocks ?? [])
			: publicPageContent(page).blocks
	);

	function containsCatalogue(blocks: Block[]): boolean {
		for (const b of blocks) {
			if (b.component?.toLowerCase().startsWith('catalogue')) return true;
			if (b.children?.length && containsCatalogue(b.children)) return true;
		}
		return false;
	}
	let siteExtensions = $derived(parseExtensions(site.extensions ?? []));
	let widgetComponents = $derived(buildWidgetComponentsSync(siteExtensions));
	let hasCatalogue = $derived(containsCatalogue(displayBlocks));

	let metaTitle = $derived(pageMetaTitle(site, page));
	let metaDescription = $derived(pageMetaDescription(site, page));
	/** Les réseaux sociaux n'acceptent qu'une adresse complète pour l'image de partage. */
	let metaImage = $derived.by(() => {
		const image = pageMetaImage(site, page);
		if (!image || !URL.canParse(image, appPage.url.origin)) return '';
		return new URL(image, appPage.url.origin).href;
	});
	let canonicalUrl = $derived(page.seo?.canonical || appPage.url.origin + appPage.url.pathname);
	let noindex = $derived(Boolean(page.seo?.noindex) || Boolean(site.seo_defaults?.noindex) || preview);
	let settings = $derived(resolveSiteSettings(site.settings));
	let siteLogo = $derived(safeImageSrc(site.settings?.logo) ?? '');
	let customCss = $derived(sanitizeCustomCss(site.global_styles?.customCss));
	let resolvedParts = $derived<SiteTemplateParts>(
		templateParts ??
			(appPage.data as { templateParts?: SiteTemplateParts }).templateParts ?? {
				header: null,
				footer: null,
				overlay: null
			}
	);
	let resolvedComponents = $derived<Record<string, Block[]>>(
		(appPage.data as { reusableComponents?: Record<string, Block[]> }).reusableComponents ?? {}
	);
	let blocksCss = $derived(
		compileBlocksCss([
			displayBlocks,
			resolvedParts.header ?? undefined,
			resolvedParts.footer ?? undefined,
			resolvedParts.overlay ?? undefined,
			...Object.values(resolvedComponents)
		])
	);
	let hasCustomHeader = $derived(Boolean(resolvedParts.header?.length));
	let customHeaderHasLangSwitcher = $derived(hasLanguageSwitcherBlock(resolvedParts.header ?? []));
	let hasCustomFooter = $derived(Boolean(resolvedParts.footer?.length));
	let hasCustomOverlay = $derived(Boolean(resolvedParts.overlay?.length));
	let jsonLd = $derived(
		serializeJsonLd(
			buildJsonLd({
				site,
				origin: appPage.url.origin,
				isHomepage: page.is_homepage,
				title: metaTitle,
				description: metaDescription,
				url: canonicalUrl,
				image: metaImage || undefined,
				schemaType: page.seo?.schema_type,
				extra: structuredData
			})
		)
	);

	function resolveWidget(name: string) {
		return resolveWidgetComponent(name, widgetComponents) ?? null;
	}

	let themeVars = $derived.by(() => {
		const gs = (site.global_styles ?? {}) as {
			colors?: Record<string, string>;
			fonts?: Record<string, string>;
			borderRadius?: string;
			cssVars?: Record<string, string>;
		};
		const c = gs.colors ?? {};
		const f = gs.fonts ?? {};
		const entries: Array<[string, string | undefined]> = [
			['--site-bg', c.background],
			['--site-text', c.text],
			['--site-muted', c.muted],
			['--site-primary', c.primary],
			['--site-on-primary', readableOn(c.primary)],
			['--site-accent', c.accent],
			['--site-border', c.border],
			['--site-font-heading', f.heading],
			['--site-font-body', f.body],
			['--site-radius', gs.borderRadius]
		];
		return [...entries, ...siteCssVars(gs.cssVars)]
			.filter((e): e is [string, string] => Boolean(e[1]))
			.map(([k, v]) => `${k}: ${v}`)
			.join('; ');
	});
</script>

<svelte:head>
	<title>{metaTitle}</title>
	<meta name="description" content={metaDescription} />
	<link rel="canonical" href={canonicalUrl} />
	{#if noindex}
		<meta name="robots" content="noindex, nofollow" />
	{/if}
	<meta property="og:type" content="website" />
	<meta property="og:url" content={canonicalUrl} />
	<meta property="og:site_name" content={site.name} />
	<meta property="og:locale" content={siteOgLocale(lang as typeof settings.language)} />
	{#if alternates.length > 1 && !noindex}
		{#each alternates as alternate (alternate.lang)}
			<link rel="alternate" hreflang={alternate.lang} href={appPage.url.origin + alternate.href} />
			{#if alternate.lang !== lang}
				<meta property="og:locale:alternate" content={siteOgLocale(alternate.lang as typeof settings.language)} />
			{/if}
		{/each}
		{#if mainAlternate}
			<link rel="alternate" hreflang="x-default" href={appPage.url.origin + mainAlternate.href} />
		{/if}
	{/if}
	{#if feed}
		<link rel="alternate" type="application/rss+xml" title={site.name} href={`${appPage.url.origin}${i18n?.prefix ?? ''}/feed`} />
	{/if}
	<meta property="og:title" content={metaTitle} />
	<meta property="og:description" content={metaDescription} />
	<meta name="twitter:card" content={metaImage ? 'summary_large_image' : 'summary'} />
	{#if metaImage}
		<meta property="og:image" content={metaImage} />
	{/if}
	{#if site.favicon_url}
		<link rel="icon" href={site.favicon_url} />
		<link rel="apple-touch-icon" href={site.favicon_url} />
	{/if}
	{@html `<script type="application/ld+json">${jsonLd}</script>`}
	<!-- Polices hébergées avec le site : préchargées, puis déclarées dans la page elle-même. -->
	{#each fontFaces.preload as href (href)}
		<link rel="preload" as="font" type="font/woff2" {href} crossorigin="anonymous" />
	{/each}
	{#if fontFaces.css}
		{@html `<style>${fontFaces.css}</style>`}
	{/if}
	{#if customCss}
		{@html `<style>${customCss}</style>`}
	{/if}
	{#if blocksCss}
		{@html `<style data-lf-blocks>${blocksCss}</style>`}
	{/if}
	{#if embedded}
		<!-- Dans le cadre du constructeur, la barre de défilement prendrait sa place sur la largeur
		     simulée de l'appareil et laisserait une bande vide : la page défile sans l'afficher. -->
		{@html `<style>html{scrollbar-width:none}html::-webkit-scrollbar{display:none}</style>`}
	{/if}
</svelte:head>

	<!-- Chargement complet à chaque lien, comme sur les pages servies sans hydratation : un chemin du
	     domaine peut appartenir à une autre application, que le routeur de LightFrame ne sait pas afficher. -->
	<div class="published-root" style={themeVars} inert={shell} data-sveltekit-reload>
		{#snippet renderBlock(block: Block, currentScope: RenderScope, visitedParts: string[])}
			{@const Cmp = resolveWidget(block.component)}
			{@const props = resolveBlockProps(block, currentScope)}
			{#if Cmp}
				{#if block.children?.length && Cmp === Section}
					<Section {...props} styles={block.styles}>
						{#snippet children()}{@render renderBlocks(block.children ?? [], currentScope, visitedParts)}{/snippet}
					</Section>
				{:else if block.children?.length && Cmp === Container}
					<Container {...props} styles={block.styles}>
						{#snippet children()}{@render renderBlocks(block.children ?? [], currentScope, visitedParts)}{/snippet}
					</Container>
				{:else if block.children?.length && Cmp === Grid}
					<Grid {...props} styles={block.styles}>
						{#snippet children()}{@render renderBlocks(block.children ?? [], currentScope, visitedParts)}{/snippet}
					</Grid>
				{:else if Cmp === CollectionLoop}
					{@const loopSlug = normalizeCollectionSlug(props.collectionSlug)}
					{@const loopCol = loopSlug ? collections[loopSlug] : null}
					{@const maxItems = Math.max(1, Math.min(100, Number(props.limit) || 6))}
					{@const loopItems = loopCol?.items?.slice(0, maxItems) ?? []}
					<CollectionLoop {...props} styles={block.styles}>
						{#snippet children()}
							{#if loopItems.length > 0}
								{#each loopItems as item, idx (idx)}
									<div class="lf-loop-card">
										{@render renderBlocks(block.children ?? [], { ...currentScope, item }, visitedParts)}
									</div>
								{/each}
							{:else if block.children?.length}
								<div class="lf-loop-card">
									{@render renderBlocks(block.children ?? [], currentScope, visitedParts)}
								</div>
							{/if}
						{/snippet}
					</CollectionLoop>
				{:else if Cmp === SyncedPart}
					{@const partSlug = typeof props.componentSlug === 'string' ? props.componentSlug.trim() : ''}
					{@const partBlocks = partSlug && !visitedParts.includes(partSlug) ? resolvedComponents[partSlug] : undefined}
					{#if partBlocks?.length}
						<SyncedPart {...props} styles={block.styles}>
							{#snippet children()}
								{@render renderBlocks(partBlocks, currentScope, [...visitedParts, partSlug])}
							{/snippet}
						</SyncedPart>
					{:else}
						<SyncedPart {...props} styles={block.styles} />
					{/if}
				{:else if extensionWidgetContextProps(block.component, { artworks })}
					{@const extProps = extensionWidgetContextProps(block.component, { artworks })}
					<Cmp {...props} styles={block.styles} {...extProps} />
				{:else if Cmp === BlogList}
					<BlogList {...props} styles={block.styles} {posts} paging={blogPaging} {preview} />
				{:else if Cmp === CollectionGrid}
					{@const colSlug = normalizeCollectionSlug(props.collectionSlug)}
					<CollectionGrid {...props} styles={block.styles} collectionData={colSlug ? (collections[colSlug] ?? null) : null} />
				{:else if Cmp === SiteSearch}
					<SiteSearch {...props} styles={block.styles} {search} />
				{:else if Cmp === SiteLogo}
					<SiteLogo {...props} styles={block.styles} {siteLogo} siteName={site.name} />
				{:else if Cmp === NavMenu}
					{@const slug = props.menuSlug === 'footer' || props.menuSlug === 'legal' ? props.menuSlug : 'primary'}
					{@const navItems = slug === 'footer' ? menus.footer : slug === 'legal' ? (menus.legal ?? []) : menus.primary}
					<NavMenu {...props} styles={block.styles} items={navItems} />
				{:else if block.component === 'InquiryForm' || block.component === 'CustomForm'}
					{@const { recipientEmail: _hiddenRecipient, ...publicFormProps } = props}
					<Cmp {...publicFormProps} blockId={block.id} styles={block.styles} />
				{:else if block.component === 'Tabs'}
					<Cmp {...props} blockId={block.id} styles={block.styles} />
				{:else}
					<Cmp {...props} styles={block.styles} />
				{/if}
			{/if}
		{/snippet}

		{#snippet renderBlocks(blocks: Block[], currentScope: RenderScope = scope, visitedParts: string[] = [])}
			{#each blocks as block (block.id)}
				<div
					class="lf-block-anchor"
					data-lf-block={block.id}
					data-lf-component={block.component}
					data-lf-anim={block.animation?.type && block.animation.type !== 'none' ? block.animation.type : undefined}
				>
					{@render renderBlock(block, currentScope, visitedParts)}
				</div>
			{/each}
		{/snippet}

		{#if hasCustomHeader}
			<header class="lf-custom-header" data-lf-header style="position: relative;">
				{@render renderBlocks(resolvedParts.header ?? [])}
				{#if alternates.length > 1 && !customHeaderHasLangSwitcher}
					<LanguageSwitcher variant="header-fallback" />
				{/if}
			</header>
		{:else if menus.primary.length}
			<SiteHeader siteName={site.name} items={menus.primary} logo={siteLogo} />
		{/if}

		{#if hasCustomOverlay}
			<div class="lf-custom-overlay">
				{@render renderBlocks(resolvedParts.overlay ?? [])}
			</div>
		{/if}

		<main
			class="lf-content"
			class:lf-motion-pending={motionEnabled}
			data-lf-reveal={motionEnabled ? '' : undefined}
		>
			{@render renderBlocks(displayBlocks)}
			{#if comments && !preview}
				<PostComments {comments} />
			{/if}
			{@render children?.()}
		</main>

		{#if !hasCustomHeader && !hasCustomFooter && !menus.primary.length && !menus.footer.length && alternates.length > 1}
			<LanguageSwitcher variant="floating" />
		{/if}

		{#if hasCustomFooter}
			<footer class="lf-custom-footer">
				{@render renderBlocks(resolvedParts.footer ?? [])}
			</footer>
		{:else if menus.footer.length}
			<SiteFooter
				siteName={site.name}
				tagline={settings.tagline || (site.seo_defaults?.description ?? '')}
				items={menus.footer}
				legalItems={menus.legal ?? []}
				social={socialLinks(site.settings?.social)}
				showWordmark={site.settings?.footerWordmark !== false}
			/>
		{/if}
	</div>

	{#if hasCatalogue && !shell}
		<button class="lf-print-fab" type="button" data-lf-print aria-label={publicText(lang, 'printCatalogue')}>
			<Printer size={18} />
			<span>{publicText(lang, 'print')}</span>
		</button>
	{/if}

	{#if editable && !inFrame && !shell}
		<a class="lf-edit-fab" href={editorHref} target={inDevice ? '_top' : undefined} aria-label={publicText(lang, 'editPage')}>
			<PenSquare size={18} />
			<span>{publicText(lang, 'edit')}</span>
		</a>
	{/if}

	{#if !editable && !preview}
		<SiteAnalytics siteId={site.id} pageId={page.id} />
		<!-- Lu par le script des pages servies sans hydratation, où le composant ci-dessus ne tourne pas. -->
		<span hidden data-lf-analytics={site.id} data-lf-page={page.id} data-lf-vitals={vitalsUrl}></span>
	{/if}

	{#if embedded && inFrame}
		<!-- Pont vers le constructeur : chargé seulement dans son cadre d'aperçu. -->
		{#await import('#lib/components/public/EditorBridge.svelte') then { default: EditorBridge }}
			<EditorBridge
				blocks={displayBlocks}
				onblocks={(blocks) => (live = { pageId: page.id, blocks })}
			/>
		{/await}
	{/if}

	{#if followsDraft}
		{#key page.id}
			{#await import('#lib/components/public/LiveDraft.svelte') then { default: LiveDraft }}
				<LiveDraft
					pageId={page.id}
					revision={page.revision ?? 0}
					{previewToken}
					onblocks={(blocks) => (live = { pageId: page.id, blocks })}
					onstatus={(connected) => (liveConnected = connected)}
					oncomments={() => (commentsVersion += 1)}
				/>
			{/await}
		{/key}
	{/if}

	{#if commentable}
		{#key page.id}
			{#await import('#lib/components/public/PreviewComments.svelte') then { default: PreviewComments }}
				<PreviewComments
					pageId={page.id}
					blocks={displayBlocks}
					{lang}
					version={commentsVersion}
					canResolve={editable}
					guest={!editable}
					{previewToken}
				/>
			{/await}
		{/key}
	{/if}

	{#if shell}
		{#await import('#lib/components/public/PreviewShell.svelte') then { default: PreviewShell }}
			<PreviewShell src={shellSrc} {lang} embedded={forcedShell} />
		{/await}
	{/if}

<style>
	.published-root {
		min-height: 100vh;
		background: var(--site-bg, #ffffff);
		color: var(--site-text, #171717);
		font-family: var(--site-font-body, inherit);
	}

	/* Les couleurs de l'interface d'administration (app.css) ne s'appliquent pas au site publié. */
	/* Spécificité (0,1,0) : au-dessus de app.css, en dessous des styles propres aux widgets. */
	:global(.published-root :where(h1, h2, h3, h4, h5, h6, p)) {
		color: inherit;
	}

	/* Apparition au défilement : état de départ, puis arrivée (classes posées par site-runtime). */
	:global(.lf-rv) {
		opacity: 0;
		transform: translateY(40px);
	}

	:global(.lf-rv.lf-rv-in) {
		opacity: 1;
		transform: none;
		transition:
			opacity 0.9s cubic-bezier(0.215, 0.61, 0.355, 1),
			transform 0.9s cubic-bezier(0.215, 0.61, 0.355, 1);
	}

	/* Masquage avant l'exécution du script ; repli visible au bout de 2 s s'il ne s'exécute pas. */
	.lf-motion-pending
		:global(:is(h1, h2, h3, h4, p, figure, blockquote, form, .lf-reveal):not([data-lf-motion='self'] *)) {
		opacity: 0;
		animation: lf-reveal-fallback 0.4s ease-out 2s forwards;
	}

	@keyframes lf-reveal-fallback {
		to {
			opacity: 1;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.lf-motion-pending
			:global(:is(h1, h2, h3, h4, p, figure, blockquote, form, .lf-reveal):not([data-lf-motion='self'] *)) {
			opacity: 1;
			animation: none;
		}
	}

	.lf-edit-fab {
		position: fixed;
		right: 20px;
		bottom: 20px;
		z-index: 900;
		display: inline-flex;
		align-items: center;
		gap: 8px;
		padding: 11px 18px;
		background: #6366f1;
		color: #fff;
		text-decoration: none;
		font: 600 14px/1 ui-sans-serif, system-ui, sans-serif;
		border-radius: 12px;
		box-shadow: 0 8px 28px rgba(99, 102, 241, 0.4);
		transition: transform 150ms ease, background 150ms ease;
	}
	.lf-edit-fab:hover {
		background: #4f46e5;
		transform: translateY(-2px);
	}

	.lf-block-anchor {
		display: contents;
	}

	:global(html.lf-narrow-frame) {
		scrollbar-width: none;
	}
	:global(html.lf-narrow-frame::-webkit-scrollbar) {
		display: none;
	}

	.lf-print-fab {
		position: fixed;
		left: 20px;
		bottom: 20px;
		z-index: 900;
		display: inline-flex;
		align-items: center;
		gap: 8px;
		padding: 11px 18px;
		background: var(--site-text, #1a1a1a);
		color: var(--site-bg, #fff);
		border: none;
		cursor: pointer;
		font: 600 14px/1 ui-sans-serif, system-ui, sans-serif;
		border-radius: 12px;
		box-shadow: 0 8px 28px rgba(0, 0, 0, 0.25);
		transition: transform 150ms ease, opacity 150ms ease;
	}
	.lf-print-fab:hover {
		opacity: 0.85;
		transform: translateY(-2px);
	}

	/* ============================================
	   IMPRESSION — rendu « catalogue PDF »
	   ============================================ */
	@page {
		margin: 1.4cm;
	}

	@media print {
		.lf-print-fab,
		:global(.lf-edit-fab),
		:global(.lf-header),
		:global(.lf-footer) {
			display: none !important;
		}

		.published-root {
			background: #fff !important;
		}

		/* Couverture : pleine première page */
		:global(.published-root .hero-premium) {
			min-height: auto !important;
			padding: 4cm 0 !important;
			break-after: page;
		}

		/* Chaque artiste démarre une nouvelle page */
		:global(.published-root .cat-artist) {
			break-before: page;
			padding-top: 0 !important;
		}

		/* Grilles d'œuvres : 2 colonnes (≈ 4 fiches / page) */
		:global(.published-root .section:has(.cat-art)) {
			display: grid !important;
			grid-template-columns: 1fr 1fr !important;
			gap: 0.9cm 0.9cm !important;
			padding: 0 !important;
			max-width: none !important;
			margin: 0 !important;
		}

		/* Une fiche ne doit jamais être coupée entre deux pages */
		:global(.cat-art) {
			break-inside: avoid;
		}
		:global(.cat-frame) {
			aspect-ratio: 1 / 1;
		}

		/* Sections de texte (à propos, financement, contact) : pas de coupe.
		   Les grilles d'œuvres sont exclues (elles s'étalent sur plusieurs pages). */
		:global(.published-root .section:not(:has(.cat-art))) {
			break-inside: avoid;
		}
	}
</style>
