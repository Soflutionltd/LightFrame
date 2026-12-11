<!--
  LIGHTFRAME — Apparence > Thèmes
  Activer un thème réécrit couleurs, polices et arrondi dans les styles en brouillon du site ;
  la barre de publication les applique ensuite au site public, comme pour la page Styles.
-->
<script lang="ts">
	import { AppTopbar, SettingsPublishBar } from '#lib/components/app/index.js';
	import { ui } from '#lib/stores/ui.svelte.js';
	import { Check, Download, Loader2, PenSquare, Trash2, Upload } from '#lib/components/icons.js';
	import { m } from '#lib/paraglide/messages.js';
	import { SITE_THEMES, activeSiteThemeId, applySiteTheme, type SiteTheme, type SiteThemeId } from '#lib/site-themes.js';
	import { siteFontFaces } from '#lib/site-fonts.js';
	import { TEMPLATE_PART_AREAS, type GlobalStyles, type TemplatePart, type TemplatePartArea } from '#lib/types/index.js';
	import { buildThemePack, parseThemePack } from '#lib/utils/theme-pack.js';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	let styles = $derived<GlobalStyles>(data.globalStyles);
	let templateParts = $derived<TemplatePart[]>(data.templateParts);
	let activeId = $derived(activeSiteThemeId(styles));
	let activatingId = $state<SiteThemeId | null>(null);
	let resettingArea = $state<TemplatePartArea | null>(null);
	let importing = $state(false);
	let importInput = $state<HTMLInputElement | null>(null);
	let saveCount = $state(0);

	let basePath = $derived(data.monoSite ? '/admin' : `/app/sites/${data.siteId}`);
	/** Polices de tous les thèmes proposés, pour leurs aperçus (une règle par police, sans doublon). */
	let themeFontsCss = $derived(
		[...new Set(SITE_THEMES.map((theme) => siteFontFaces(theme.fonts).css).filter(Boolean))].join('')
	);

	const SLOT = '\u0000';
	let [introBefore, introAfter] = $derived(m.themes_intro({ link: SLOT }).split(SLOT));

	function partByArea(area: TemplatePartArea): TemplatePart | undefined {
		return templateParts.find((part) => part.area === area);
	}

	function areaTitle(area: TemplatePartArea): string {
		if (area === 'header') return m.tp_area_header();
		if (area === 'footer') return m.tp_area_footer();
		return m.tp_area_overlay();
	}

	async function resetPart(area: TemplatePartArea) {
		if (!data.canEdit || resettingArea) return;
		const label = areaTitle(area);
		if (!confirm(m.tp_reset_confirm({ area: label }))) return;
		resettingArea = area;
		try {
			const res = await fetch(`/api/sites/${data.siteId}/template-parts/${area}`, { method: 'DELETE' });
			if (!res.ok) throw new Error(`HTTP ${res.status}`);
			templateParts = templateParts.filter((part) => part.area !== area);
			ui.success(m.tp_reset_done({ area: label }));
		} catch {
			ui.error(m.common_save_failed());
		} finally {
			resettingArea = null;
		}
	}

	function exportTheme() {
		const pack = buildThemePack(styles, templateParts);
		const blob = new Blob([JSON.stringify(pack, null, 2)], { type: 'application/json' });
		const url = URL.createObjectURL(blob);
		const anchor = document.createElement('a');
		anchor.href = url;
		anchor.download = `lightframe-theme-${data.siteSlug || data.siteId}.json`;
		anchor.click();
		URL.revokeObjectURL(url);
	}

	async function onImportFile(event: Event) {
		const input = event.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		input.value = '';
		if (!file || !data.canEdit || importing) return;
		importing = true;
		try {
			const raw = JSON.parse(await file.text());
			const pack = parseThemePack(raw);
			const nextStyles: GlobalStyles = { ...styles, ...pack.global_styles };
			const siteRes = await fetch(`/api/sites/${data.siteId}`, {
				method: 'PUT',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ global_styles: nextStyles })
			});
			if (!siteRes.ok) throw new Error(`HTTP ${siteRes.status}`);
			styles = nextStyles;

			const updatedParts = [...templateParts];
			for (const area of TEMPLATE_PART_AREAS) {
				const importedPart = pack.template_parts[area];
				if (!importedPart) continue;
				const partRes = await fetch(`/api/sites/${data.siteId}/template-parts/${area}`, {
					method: 'PUT',
					headers: { 'content-type': 'application/json' },
					body: JSON.stringify({
						title: importedPart.title || areaTitle(area),
						content: importedPart.content
					})
				});
				if (!partRes.ok) throw new Error(`HTTP ${partRes.status}`);
				const payload = (await partRes.json()) as { part: TemplatePart };
				const saved = payload.part;
				const index = updatedParts.findIndex((p) => p.area === area);
				if (index >= 0) updatedParts[index] = saved;
				else updatedParts.push(saved);
			}
			templateParts = updatedParts;
			saveCount += 1;
			ui.success(m.tp_pack_imported());
		} catch (err) {
			const code = err instanceof Error ? err.message : '';
			const isPackError = code === 'invalid_theme_pack' || code === 'unsupported_theme_pack' || code === 'invalid_global_styles';
			ui.error(isPackError || !code ? m.tp_pack_invalid() : code);
		} finally {
			importing = false;
		}
	}

	function previewVars(theme: SiteTheme): string {
		return [
			`--site-bg:${theme.colors.background}`,
			`--site-text:${theme.colors.text}`,
			`--site-muted:${theme.colors.muted}`,
			`--site-primary:${theme.colors.primary}`,
			`--site-accent:${theme.colors.accent}`,
			`--site-border:${theme.colors.border}`,
			`--site-font-heading:${theme.fonts.heading}`,
			`--site-font-body:${theme.fonts.body}`,
			`--site-radius:${theme.borderRadius}`
		].join(';');
	}

	async function activate(theme: SiteTheme) {
		if (!data.canEdit || activatingId) return;
		if (!confirm(m.themes_confirm({ name: theme.name() }))) return;
		activatingId = theme.id;
		const next = applySiteTheme(styles, theme);
		try {
			const res = await fetch(`/api/sites/${data.siteId}`, {
				method: 'PUT',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ global_styles: next })
			});
			if (!res.ok) throw new Error(`HTTP ${res.status}`);
			styles = next;
			saveCount += 1;
			ui.success(m.themes_activated({ name: theme.name() }));
		} catch {
			ui.error(m.common_save_failed());
		} finally {
			activatingId = null;
		}
	}
</script>

<svelte:head>
	<title>{m.nav_themes()} — Lightframe</title>
	{#if themeFontsCss}{@html `<style>${themeFontsCss}</style>`}{/if}
</svelte:head>

<AppTopbar title={m.nav_themes()} description={m.themes_description()} siteId={data.siteId} siteSlug={data.siteSlug} monoSite={data.monoSite} />

{#if data.canEdit}
	<SettingsPublishBar siteId={data.siteId} refreshKey={saveCount} previewHref={data.monoSite ? '/?lf-preview=1' : null} />
{/if}

<div class="page-wrap">
	<p class="intro">{introBefore}<a href="{basePath}/styles">{m.nav_global_styles()}</a>{introAfter}</p>
	{#if !data.writable}
		<p class="notice">{m.styles_err_not_writable()}</p>
	{:else if !data.canEdit}
		<p class="notice">{m.themes_read_only()}</p>
	{:else if activeId === null}
		<p class="notice">{m.themes_custom()}</p>
	{/if}

	<div class="grid">
		{#each SITE_THEMES as theme (theme.id)}
			{@const isActive = activeId === theme.id}
			<article class="card" class:active={isActive}>
				<div class="preview" style={previewVars(theme)} aria-hidden="true">
					<span class="pv-heading">{theme.name()}</span>
					<span class="pv-line"></span>
					<span class="pv-line short"></span>
					<span class="pv-row">
						<span class="pv-btn">{m.styles_pv_discover()}</span>
						<span class="pv-swatches">
							{#each [theme.colors.background, theme.colors.text, theme.colors.accent] as swatch, i (i)}
								<span style:background={swatch}></span>
							{/each}
						</span>
					</span>
				</div>
				<div class="card-body">
					<div class="card-head">
						<h2 class="card-title">{theme.name()}</h2>
						{#if isActive}
							<span class="active-badge"><Check size={13} /> {m.appr_active()}</span>
						{/if}
					</div>
					<p class="card-desc">{theme.description()}</p>
					{#if data.canEdit && !isActive}
						<button type="button" class="btn" disabled={activatingId !== null} onclick={() => activate(theme)}>
							{#if activatingId === theme.id}<Loader2 size={15} />{/if}
							{m.appr_activate()}
						</button>
					{/if}
				</div>
			</article>
		{/each}
	</div>

	<section class="fse-section">
		<div class="fse-head">
			<div>
				<h2 class="fse-title">{m.tp_section_title()}</h2>
				<p class="fse-desc">{m.tp_section_desc()}</p>
			</div>
		</div>

		<div class="parts-grid">
			{#each TEMPLATE_PART_AREAS as area (area)}
				{@const part = partByArea(area)}
				<article class="part-card">
					<div class="card-head">
						<h3 class="card-title">{areaTitle(area)}</h3>
						{#if part?.status === 'published'}
							<span class="active-badge"><Check size={13} /> {m.tp_status_published()}</span>
						{:else if part}
							<span class="draft-badge">{m.tp_status_draft()}</span>
						{:else}
							<span class="default-badge">{m.tp_status_default()}</span>
						{/if}
					</div>
					{#if data.canEdit}
						<div class="part-actions">
							<a class="btn-link" href="{basePath}/editor?part={area}">
								<PenSquare size={14} />
								{m.tp_edit()}
							</a>
							{#if part}
								<button
									type="button"
									class="btn-ghost-danger"
									disabled={resettingArea !== null}
									onclick={() => resetPart(area)}
								>
									{#if resettingArea === area}<Loader2 size={14} />{:else}<Trash2 size={14} />{/if}
									{m.tp_reset()}
								</button>
							{/if}
						</div>
					{/if}
				</article>
			{/each}
		</div>

		<div class="pack-box">
			<div>
				<h3 class="pack-title">{m.tp_pack_title()}</h3>
				<p class="fse-desc">{m.tp_pack_desc()}</p>
			</div>
			<div class="pack-actions">
				<button type="button" class="btn-outline" onclick={exportTheme}>
					<Download size={15} />
					{m.tp_pack_export()}
				</button>
				{#if data.canEdit}
					<input
						bind:this={importInput}
						type="file"
						accept="application/json,.json"
						class="sr-input"
						onchange={onImportFile}
					/>
					<button type="button" class="btn-outline" disabled={importing} onclick={() => importInput?.click()}>
						{#if importing}<Loader2 size={15} />{:else}<Upload size={15} />{/if}
						{m.tp_pack_import()}
					</button>
				{/if}
			</div>
		</div>
	</section>
</div>

<style>
	.page-wrap {
		padding: 32px 24px;
		/* Pleine largeur, alignée sur la barre du haut ; plafonnée et centrée sur les très grands écrans. */
		width: 100%;
		max-width: 1680px;
		margin: 0 auto;
	}

	.intro {
		max-width: 72ch;
		margin: 0 0 16px 0;
		font-size: 14px;
		line-height: 1.6;
		color: var(--color-text-secondary);
	}

	.intro a {
		color: var(--color-text-primary);
		font-weight: 600;
	}

	.notice {
		margin: 0 0 24px 0;
		padding: 12px 16px;
		border-radius: var(--radius-md);
		border: 1px solid var(--color-border);
		background: var(--color-bg-tertiary);
		font-size: 14px;
		color: var(--color-text-secondary);
	}

	.grid {
		display: grid;
		grid-template-columns: 1fr;
		gap: 24px;
		margin-top: 24px;
	}

	@media (min-width: 640px) {
		.grid {
			grid-template-columns: repeat(2, 1fr);
		}
	}

	@media (min-width: 1024px) {
		.grid {
			grid-template-columns: repeat(3, 1fr);
		}
	}

	.card {
		display: flex;
		flex-direction: column;
		background: var(--color-bg-primary);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-lg);
		overflow: hidden;
		box-shadow: var(--shadow-xs);
		min-width: 0;
	}

	.card.active {
		border-color: var(--color-success);
	}

	.preview {
		display: flex;
		flex-direction: column;
		justify-content: center;
		gap: 10px;
		aspect-ratio: 16 / 10;
		padding: 24px 28px;
		background: var(--site-bg);
		color: var(--site-text);
		border-bottom: 1px solid var(--site-border);
		font-family: var(--site-font-body);
	}

	.pv-heading {
		font-family: var(--site-font-heading);
		font-size: 26px;
		font-weight: 600;
		line-height: 1.15;
		letter-spacing: -0.01em;
	}

	.pv-line {
		display: block;
		height: 8px;
		width: 80%;
		border-radius: 4px;
		background: var(--site-muted);
		opacity: 0.35;
	}

	.pv-line.short {
		width: 55%;
	}

	.pv-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		margin-top: 6px;
	}

	.pv-btn {
		padding: 7px 14px;
		border-radius: var(--site-radius);
		background: var(--site-primary);
		color: var(--site-bg);
		font-size: 13px;
		font-weight: 600;
	}

	.pv-swatches {
		display: flex;
		gap: 6px;
	}

	.pv-swatches span {
		width: 18px;
		height: 18px;
		border-radius: 50%;
		border: 1px solid var(--site-border);
	}

	.card-body {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 10px;
		flex: 1;
		padding: 20px 24px 24px;
	}

	.card-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		width: 100%;
	}

	.card-title {
		margin: 0;
		font-size: 17px;
		font-weight: 600;
		color: var(--color-text-primary);
		letter-spacing: -0.02em;
	}

	.active-badge {
		display: inline-flex;
		align-items: center;
		gap: 5px;
		padding: 4px 10px;
		border-radius: var(--radius-full);
		font-size: 12px;
		font-weight: 600;
		color: var(--color-success);
		border: 1px solid var(--color-border);
		background: var(--color-bg-primary);
	}

	.card-desc {
		margin: 0;
		font-size: 14px;
		line-height: 1.55;
		color: var(--color-text-secondary);
	}

	.btn {
		display: inline-flex;
		align-items: center;
		gap: 8px;
		margin-top: auto;
		padding: 9px 18px;
		border: none;
		border-radius: var(--radius-md);
		font-size: 14px;
		font-weight: 600;
		cursor: pointer;
		background: var(--color-primary);
		color: var(--color-on-primary);
		transition: filter var(--transition-fast);
	}

	.btn:hover:not(:disabled) {
		filter: brightness(1.08);
	}

	.btn:disabled {
		opacity: 0.6;
		cursor: not-allowed;
	}

	.fse-section {
		margin-top: 40px;
		padding-top: 28px;
		border-top: 1px solid var(--color-border);
	}

	.fse-head {
		display: flex;
		flex-wrap: wrap;
		align-items: flex-start;
		justify-content: space-between;
		gap: 16px;
		margin-bottom: 20px;
	}

	.fse-title {
		margin: 0 0 6px 0;
		font-size: 18px;
		font-weight: 700;
		color: var(--color-text-primary);
	}

	.fse-desc {
		margin: 0;
		max-width: 68ch;
		font-size: 14px;
		line-height: 1.55;
		color: var(--color-text-secondary);
	}

	.pack-actions {
		display: flex;
		flex-wrap: wrap;
		gap: 10px;
	}

	.pack-box {
		margin-top: 24px;
		padding: 18px 20px;
		border-radius: var(--radius-lg);
		border: 1px solid var(--color-border);
		background: var(--color-bg-primary);
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 16px;
	}

	.pack-title {
		margin: 0 0 4px 0;
		font-size: 15px;
		font-weight: 600;
		color: var(--color-text-primary);
	}

	.sr-input {
		display: none;
	}

	.btn-outline {
		display: inline-flex;
		align-items: center;
		gap: 8px;
		padding: 8px 14px;
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);
		background: var(--color-bg-primary);
		color: var(--color-text-primary);
		font-size: 13px;
		font-weight: 600;
		cursor: pointer;
	}

	.btn-outline:hover:not(:disabled) {
		border-color: var(--color-primary);
	}

	.btn-outline:disabled {
		opacity: 0.6;
		cursor: not-allowed;
	}

	.parts-grid {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
		gap: 18px;
	}

	.part-card {
		display: flex;
		flex-direction: column;
		gap: 12px;
		padding: 18px;
		border-radius: var(--radius-lg);
		border: 1px solid var(--color-border);
		background: var(--color-bg-primary);
	}

	.draft-badge,
	.default-badge {
		display: inline-flex;
		align-items: center;
		padding: 3px 9px;
		border-radius: 999px;
		font-size: 12px;
		font-weight: 600;
		border: 1px solid var(--color-border);
		color: var(--color-text-secondary);
		background: var(--color-bg-secondary);
	}

	.part-actions {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 10px;
		margin-top: auto;
	}

	.btn-link {
		display: inline-flex;
		align-items: center;
		gap: 7px;
		padding: 8px 14px;
		border-radius: var(--radius-md);
		background: var(--color-primary);
		color: var(--color-on-primary);
		font-size: 13px;
		font-weight: 600;
		text-decoration: none;
	}

	.btn-link:hover {
		filter: brightness(1.08);
	}

	.btn-ghost-danger {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		padding: 8px 12px;
		border-radius: var(--radius-md);
		border: 1px solid var(--color-border);
		background: transparent;
		color: var(--color-text-secondary);
		font-size: 13px;
		font-weight: 500;
		cursor: pointer;
	}

	.btn-ghost-danger:hover:not(:disabled) {
		color: var(--color-danger, #dc2626);
		border-color: var(--color-danger, #dc2626);
	}
</style>
