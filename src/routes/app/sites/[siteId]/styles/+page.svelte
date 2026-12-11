<!--
  LIGHTFRAME — Styles globaux (theme.json-like)
  Édite la palette, la typographie et le rayon ; persiste dans site.global_styles.
  Les valeurs alimentent les variables CSS --site-* consommées par les widgets sur le site publié.
-->
<script lang="ts">
	import { untrack } from 'svelte';
	import { AppTopbar, SettingsPublishBar } from '#lib/components/app/index.js';
	import { ui } from '#lib/stores/ui.svelte.js';
	import { Check, Download, Loader2, Palette, Search, Trash2 } from '#lib/components/icons.js';
	import { getLocale } from '#lib/i18n.js';
	import { m } from '#lib/paraglide/messages.js';
	import type { GlobalStyles, InstalledFont } from '#lib/types/index.js';
	import { fontOptions } from '#lib/utils/fonts.js';
	import { siteFontFaces } from '#lib/site-fonts.js';

	let { data }: {
		data: {
			siteId: string;
			siteSlug: string;
			site: { name?: string; global_styles?: GlobalStyles } | null;
			writable: boolean;
			monoSite?: boolean;
		};
	} = $props();

	const DEFAULTS = {
		background: '#ffffff',
		text: '#171717',
		muted: '#6b7280',
		primary: '#6366f1',
		accent: '#f59e0b',
		border: '#e5e7eb',
		fontHeading: 'system-ui, -apple-system, sans-serif',
		fontBody: 'system-ui, -apple-system, sans-serif',
		borderRadius: '12px'
	};

	const gs = untrack(() => data.site?.global_styles ?? {});
	let bg = $state(gs.colors?.background ?? DEFAULTS.background);
	let text = $state(gs.colors?.text ?? DEFAULTS.text);
	let muted = $state(gs.colors?.muted ?? DEFAULTS.muted);
	let primary = $state(gs.colors?.primary ?? DEFAULTS.primary);
	let accent = $state(gs.colors?.accent ?? DEFAULTS.accent);
	let border = $state(gs.colors?.border ?? DEFAULTS.border);
	let fontHeading = $state(gs.fonts?.heading ?? DEFAULTS.fontHeading);
	let fontBody = $state(gs.fonts?.body ?? DEFAULTS.fontBody);
	let radius = $state(gs.borderRadius ?? DEFAULTS.borderRadius);
	let motion = $state(gs.motion === 'reveal');
	let customCss = $state(gs.customCss ?? '');
	let installedFonts = $state<InstalledFont[]>(gs.installedFonts ?? []);
	let options = $derived(fontOptions(installedFonts));
	let fontCss = $derived(siteFontFaces({ heading: fontHeading, body: fontBody }, installedFonts).css);

	/** Bibliothèque de polices : recherche dans le catalogue, installation dans le stockage du site. */
	interface FontResult {
		id: string;
		family: string;
		category: string;
		variable: boolean;
		weights: number[];
		previewUrl: string;
	}
	const CATEGORIES = [
		{ id: 'sans-serif', label: () => m.fonts_cat_sans_serif() },
		{ id: 'serif', label: () => m.fonts_cat_serif() },
		{ id: 'display', label: () => m.fonts_cat_display() },
		{ id: 'handwriting', label: () => m.fonts_cat_handwriting() },
		{ id: 'monospace', label: () => m.fonts_cat_monospace() }
	];
	const PREVIEW_URL = /^https:\/\/cdn\.jsdelivr\.net\/fontsource\/fonts\/[a-z0-9-]+@latest\/latin-\d{3}-normal\.woff2$/;
	let query = $state('');
	let category = $state('');
	let results = $state<FontResult[]>([]);
	let searching = $state(false);
	let searchFailed = $state(false);
	let installingId = $state<string | null>(null);
	let removingId = $state<string | null>(null);
	let installedIds = $derived(new Set(installedFonts.map((font) => font.id)));
	/** Aperçus chargés depuis jsDelivr : administration seulement, jamais sur le site publié. */
	let previewCss = $derived(
		results
			.filter((font) => /^[a-z0-9-]+$/.test(font.id) && PREVIEW_URL.test(font.previewUrl))
			.map((font) => `@font-face{font-family:'lf-preview-${font.id}';font-display:swap;src:url(${font.previewUrl}) format('woff2')}`)
			.join('')
	);

	$effect(() => {
		if (!data.writable) return;
		const q = query;
		const c = category;
		const controller = new AbortController();
		const timer = setTimeout(async () => {
			searching = true;
			try {
				const params = new URLSearchParams({ q, category: c });
				const res = await fetch(`/api/sites/${data.siteId}/fonts?${params}`, { signal: controller.signal });
				if (!res.ok) throw new Error(`HTTP ${res.status}`);
				results = ((await res.json()) as { fonts: FontResult[] }).fonts;
				searchFailed = false;
			} catch {
				if (controller.signal.aborted) return;
				searchFailed = true;
				results = [];
			} finally {
				if (!controller.signal.aborted) searching = false;
			}
		}, 250);
		return () => {
			clearTimeout(timer);
			controller.abort();
		};
	});

	async function errorMessage(res: Response): Promise<string> {
		const body = (await res.json().catch(() => null)) as { message?: string } | null;
		return body?.message ?? m.common_save_failed();
	}

	async function install(font: FontResult) {
		if (installingId) return;
		installingId = font.id;
		try {
			const res = await fetch(`/api/sites/${data.siteId}/fonts`, {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ id: font.id })
			});
			if (!res.ok) {
				ui.error(await errorMessage(res));
				return;
			}
			installedFonts = ((await res.json()) as { installedFonts: InstalledFont[] }).installedFonts;
			saveCount += 1;
			ui.success(m.fonts_installed_toast({ family: font.family }));
		} finally {
			installingId = null;
		}
	}

	async function remove(font: InstalledFont) {
		if (removingId) return;
		removingId = font.id;
		try {
			const res = await fetch(`/api/sites/${data.siteId}/fonts?${new URLSearchParams({ id: font.id })}`, {
				method: 'DELETE'
			});
			if (!res.ok) {
				ui.error(await errorMessage(res));
				return;
			}
			installedFonts = ((await res.json()) as { installedFonts: InstalledFont[] }).installedFonts;
			saveCount += 1;
			ui.success(m.fonts_removed_toast({ family: font.family }));
		} finally {
			removingId = null;
		}
	}

	let saving = $state(false);
	let savedAt = $state<string | null>(null);
	let saveCount = $state(0);

	let previewVars = $derived(
		[
			`--site-bg:${bg}`,
			`--site-text:${text}`,
			`--site-muted:${muted}`,
			`--site-primary:${primary}`,
			`--site-accent:${accent}`,
			`--site-border:${border}`,
			`--site-font-heading:${fontHeading}`,
			`--site-font-body:${fontBody}`,
			`--site-radius:${radius}`
		].join(';')
	);

	function buildStyles(): GlobalStyles {
		return {
			// Les styles que cet écran ne montre pas (réglages fins `cssVars`, espacements) restent.
			...gs,
			colors: { background: bg, text, muted, primary, accent, border },
			fonts: { heading: fontHeading, body: fontBody },
			installedFonts,
			borderRadius: radius,
			motion: motion ? 'reveal' : 'none',
			customCss: customCss.trim() || undefined
		};
	}

	async function save() {
		if (!data.writable) {
			ui.error(m.styles_err_not_writable());
			return;
		}
		saving = true;
		try {
			const res = await fetch(`/api/sites/${data.siteId}`, {
				method: 'PUT',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ global_styles: buildStyles() })
			});
			if (!res.ok) throw new Error('save');
			savedAt = new Date().toLocaleTimeString(getLocale(), { hour: '2-digit', minute: '2-digit' });
			saveCount += 1;
			ui.success(m.styles_saved_toast());
		} catch {
			ui.error(m.common_save_failed());
		} finally {
			saving = false;
		}
	}

	const colorFields = $derived([
		{ id: 'background', label: m.styles_c_background(), get: () => bg, set: (v: string) => (bg = v) },
		{ id: 'text', label: m.styles_c_text(), get: () => text, set: (v: string) => (text = v) },
		{ id: 'muted', label: m.styles_c_muted(), get: () => muted, set: (v: string) => (muted = v) },
		{ id: 'primary', label: m.styles_c_primary(), get: () => primary, set: (v: string) => (primary = v) },
		{ id: 'accent', label: m.styles_c_accent(), get: () => accent, set: (v: string) => (accent = v) },
		{ id: 'border', label: m.styles_c_border(), get: () => border, set: (v: string) => (border = v) }
	]);
</script>

<svelte:head>
	<title>{m.nav_global_styles()} — Lightframe</title>
	{#if fontCss}{@html `<style>${fontCss}</style>`}{/if}
	{#if previewCss}{@html `<style>${previewCss}</style>`}{/if}
</svelte:head>

<AppTopbar title={m.nav_global_styles()} description={m.styles_description()} siteId={data.siteId} siteSlug={data.siteSlug} monoSite={data.monoSite} />

{#if data.writable}
	<SettingsPublishBar
		siteId={data.siteId}
		refreshKey={saveCount}
		previewHref={data.monoSite ? '/?lf-preview=1' : null}
	/>
{/if}

<div class="wrap">
	<div class="controls">
		<section class="block">
			<h2><Palette size={16} /> {m.styles_colors()}</h2>
			<div class="colors">
				{#each colorFields as f (f.id)}
					<div class="color-field">
						<span class="cf-label">{f.label}</span>
						<div class="cf-inputs">
							<input type="color" value={f.get()} oninput={(e) => f.set(e.currentTarget.value)} />
							<input type="text" value={f.get()} oninput={(e) => f.set(e.currentTarget.value)} />
						</div>
					</div>
				{/each}
			</div>
		</section>

		<section class="block">
			<h2>{m.styles_typography()}</h2>
			<div class="field">
				<label for="fh">{m.styles_headings()}</label>
				<select id="fh" bind:value={fontHeading}>
					{#each options as o (o.value)}<option value={o.value}>{o.label}</option>{/each}
				</select>
			</div>
			<div class="field">
				<label for="fb">{m.styles_body()}</label>
				<select id="fb" bind:value={fontBody}>
					{#each options as o (o.value)}<option value={o.value}>{o.label}</option>{/each}
				</select>
			</div>
		</section>

		{#if data.writable}
			<section class="block">
				<h2><Download size={16} /> {m.fonts_library()}</h2>
				<p class="help">{m.fonts_library_help()}</p>
				<div class="lib-filters">
					<div class="field lib-search">
						<label for="font-q">{m.fonts_search_label()}</label>
						<div class="search-input">
							<Search size={15} />
							<input id="font-q" type="search" bind:value={query} placeholder={m.fonts_search_ph()} autocomplete="off" />
						</div>
					</div>
					<div class="field">
						<label for="font-cat">{m.fonts_category_label()}</label>
						<select id="font-cat" bind:value={category}>
							<option value="">{m.fonts_category_all()}</option>
							{#each CATEGORIES as c (c.id)}<option value={c.id}>{c.label()}</option>{/each}
						</select>
					</div>
				</div>

				<ul class="lib-results" aria-busy={searching}>
					{#each results as font (font.id)}
						<li>
							<span class="lib-sample" style:font-family={`'lf-preview-${font.id}', system-ui`}>{font.family}</span>
							<span class="lib-meta">
								{font.variable ? m.fonts_variable() : m.fonts_weights({ count: font.weights.length })}
							</span>
							{#if installedIds.has(font.id)}
								<span class="lib-badge"><Check size={13} /> {m.fonts_installed_badge()}</span>
							{:else}
								<button class="btn ghost small" onclick={() => install(font)} disabled={installingId !== null}>
									{#if installingId === font.id}<Loader2 size={14} /> {m.fonts_installing()}{:else}{m.fonts_install()}{/if}
								</button>
							{/if}
						</li>
					{:else}
						{#if !searching}
							<li class="lib-empty">{searchFailed ? m.fonts_search_failed() : m.fonts_no_results()}</li>
						{/if}
					{/each}
				</ul>

				{#if installedFonts.length}
					<h3 class="lib-subtitle">{m.fonts_installed_title()}</h3>
					<ul class="lib-installed">
						{#each installedFonts as font (font.id)}
							<li>
								<span style:font-family={`'${font.family}', system-ui`}>{font.family}</span>
								<button
									class="icon-btn"
									onclick={() => remove(font)}
									disabled={removingId !== null}
									aria-label={m.fonts_remove_label({ family: font.family })}
									title={m.fonts_remove()}
								>
									{#if removingId === font.id}<Loader2 size={14} />{:else}<Trash2 size={14} />{/if}
								</button>
							</li>
						{/each}
					</ul>
				{/if}
			</section>
		{/if}

		<section class="block">
			<h2>{m.styles_radius()}</h2>
			<div class="field">
				<label for="rad">{m.styles_radius()}</label>
				<input id="rad" type="text" bind:value={radius} placeholder={m.styles_radius_ph()} />
			</div>
		</section>

		<section class="block">
			<h2>{m.styles_animations()}</h2>
			<label class="toggle">
				<input type="checkbox" bind:checked={motion} />
				<span>
					{m.styles_reveal()}
					<small>{m.styles_reveal_help()}</small>
				</span>
			</label>
		</section>

		<section class="block">
			<h2>{m.styles_custom_css()}</h2>
			<div class="field">
				<textarea
					id="custom-css"
					class="css-input"
					rows="6"
					spellcheck="false"
					bind:value={customCss}
					placeholder=".lf-custom-header &#123; border-bottom: 1px solid var(--site-border); &#125;"
				></textarea>
				<small class="help-text">{m.styles_custom_css_help()}</small>
			</div>
		</section>

		<div class="actions">
			<span class="status">
				{#if saving}<Loader2 size={14} /> {m.common_saving()}{:else if savedAt}{m.styles_saved_at({ time: savedAt })}{/if}
			</span>
			<button class="btn primary" onclick={save} disabled={saving}>
				{#if saving}<Loader2 size={15} />{:else}<Check size={15} />{/if}
				{m.common_save()}
			</button>
		</div>
	</div>

	<!-- Aperçu live -->
	<aside class="preview" style={previewVars}>
		<div class="preview-card">
			<span class="pv-eyebrow">{m.common_preview()}</span>
			<h1 class="pv-title">{m.styles_pv_title()}</h1>
			<p class="pv-text">{m.styles_pv_text()}</p>
			<div class="pv-actions">
				<button class="pv-btn primary">{m.styles_pv_discover()}</button>
				<button class="pv-btn ghost">{m.styles_pv_more()}</button>
			</div>
			<div class="pv-swatches">
				<span style:background={primary}></span>
				<span style:background={accent}></span>
				<span style:background={muted}></span>
				<span style:background={border}></span>
			</div>
		</div>
	</aside>
</div>

<style>
	.wrap {
		display: grid;
		grid-template-columns: 1fr;
		gap: 28px;
		padding: 32px;
		max-width: 1100px;
	}

	@media (min-width: 960px) {
		.wrap {
			grid-template-columns: minmax(0, 1fr) 380px;
			align-items: start;
		}
	}

	.controls {
		display: flex;
		flex-direction: column;
		gap: 20px;
		min-width: 0;
	}

	.block {
		background: var(--color-bg-primary);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-lg);
		padding: 22px 24px;
		box-shadow: var(--shadow-xs);
	}

	.block h2 {
		display: flex;
		align-items: center;
		gap: 8px;
		margin: 0 0 16px 0;
		font-size: 14px;
		font-weight: 600;
		color: var(--color-text-primary);
	}

	.colors {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
		gap: 14px;
	}

	.color-field {
		display: flex;
		flex-direction: column;
		gap: 6px;
		min-width: 0;
	}

	.cf-label {
		font-size: 12px;
		font-weight: 500;
		color: var(--color-text-secondary);
	}

	.cf-inputs {
		display: flex;
		gap: 8px;
	}

	.cf-inputs input[type='color'] {
		width: 42px;
		height: 40px;
		padding: 4px;
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);
		background: var(--color-bg-primary);
		cursor: pointer;
		flex-shrink: 0;
	}

	.cf-inputs input[type='text'] {
		flex: 1;
		min-width: 0;
		padding: 9px 11px;
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);
		font-size: 13px;
		color: var(--color-text-primary);
		background: var(--color-bg-primary);
		outline: none;
	}

	.field {
		display: flex;
		flex-direction: column;
		gap: 6px;
	}

	.field + .field {
		margin-top: 14px;
	}

	.field label {
		font-size: 12px;
		font-weight: 500;
		color: var(--color-text-secondary);
	}

	.field select,
	.field input {
		width: 100%;
		padding: 10px 12px;
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);
		font-size: 14px;
		color: var(--color-text-primary);
		background: var(--color-bg-primary);
		outline: none;
	}

	.field select:focus,
	.field input:focus,
	.cf-inputs input:focus {
		border-color: var(--color-primary);
		box-shadow: 0 0 0 3px color-mix(in srgb, var(--color-primary) 10%, transparent);
	}

	.toggle {
		display: flex;
		align-items: flex-start;
		gap: 10px;
		font-size: 14px;
		color: var(--color-text-primary);
		cursor: pointer;
	}

	.toggle input {
		margin-top: 3px;
		accent-color: var(--color-primary);
	}

	.toggle small {
		display: block;
		margin-top: 4px;
		font-size: 12px;
		color: var(--color-text-muted);
	}

	.css-input {
		width: 100%;
		font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
		font-size: 12.5px;
		line-height: 1.5;
		padding: 10px 12px;
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);
		background: var(--color-bg-secondary);
		color: var(--color-text-primary);
		resize: vertical;
	}

	.help-text {
		display: block;
		margin-top: 6px;
		font-size: 12px;
		color: var(--color-text-muted);
	}

	.actions {
		display: flex;
		align-items: center;
		justify-content: flex-end;
		gap: 14px;
	}

	.status {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		font-size: 13px;
		color: var(--color-text-muted);
	}

	.btn {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		padding: 11px 20px;
		border-radius: var(--radius-md);
		font-size: 14px;
		font-weight: 600;
		cursor: pointer;
		border: none;
		transition: all var(--transition-fast);
	}

	.btn.primary {
		background: var(--color-primary);
		color: var(--color-on-primary);
	}

	.btn.primary:disabled {
		opacity: 0.55;
		cursor: not-allowed;
	}

	.help {
		margin: -6px 0 16px;
		font-size: 12px;
		line-height: 1.5;
		color: var(--color-text-muted);
	}

	.lib-filters {
		display: grid;
		grid-template-columns: minmax(0, 1fr) 180px;
		gap: 12px;
		align-items: end;
	}

	.lib-filters .field + .field {
		margin-top: 0;
	}

	.search-input {
		position: relative;
		display: flex;
		align-items: center;
	}

	.search-input :global(svg) {
		position: absolute;
		left: 12px;
		color: var(--color-text-muted);
		pointer-events: none;
	}

	.field .search-input input {
		padding-left: 34px;
	}

	.lib-results,
	.lib-installed {
		list-style: none;
		margin: 14px 0 0;
		padding: 0;
	}

	.lib-results {
		max-height: 360px;
		overflow-y: auto;
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);
	}

	.lib-results li {
		display: flex;
		align-items: center;
		gap: 12px;
		padding: 10px 14px;
	}

	.lib-results li + li {
		border-top: 1px solid var(--color-border);
	}

	.lib-sample {
		flex: 1;
		min-width: 0;
		font-size: 20px;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		color: var(--color-text-primary);
	}

	.lib-meta {
		font-size: 12px;
		color: var(--color-text-muted);
		white-space: nowrap;
	}

	.lib-badge {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		font-size: 12px;
		font-weight: 600;
		color: var(--color-primary);
		white-space: nowrap;
	}

	.lib-empty {
		justify-content: center;
		font-size: 13px;
		color: var(--color-text-muted);
	}

	.lib-subtitle {
		margin: 20px 0 0;
		font-size: 13px;
		font-weight: 600;
		color: var(--color-text-primary);
	}

	.lib-installed {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
		margin-top: 10px;
	}

	.lib-installed li {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		padding: 6px 6px 6px 12px;
		border: 1px solid var(--color-border);
		border-radius: 999px;
		font-size: 15px;
		color: var(--color-text-primary);
	}

	.icon-btn {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 28px;
		height: 28px;
		border: none;
		border-radius: 999px;
		background: transparent;
		color: var(--color-text-muted);
		cursor: pointer;
	}

	.icon-btn:hover:not(:disabled) {
		background: var(--color-bg-secondary);
		color: var(--color-text-primary);
	}

	.btn.ghost {
		background: transparent;
		color: var(--color-text-primary);
		border: 1px solid var(--color-border);
	}

	.btn.small {
		padding: 7px 12px;
		font-size: 13px;
	}

	.btn.ghost:disabled,
	.icon-btn:disabled {
		opacity: 0.55;
		cursor: not-allowed;
	}

	@media (max-width: 560px) {
		.lib-filters {
			grid-template-columns: 1fr;
		}
	}

	/* Aperçu — autonome (variables --site-*) */
	.preview {
		position: sticky;
		top: 24px;
		border-radius: 18px;
		padding: 14px;
		background: var(--color-bg-secondary);
		border: 1px solid var(--color-border);
	}

	.preview-card {
		background: var(--site-bg);
		color: var(--site-text);
		font-family: var(--site-font-body);
		border: 1px solid var(--site-border);
		border-radius: var(--site-radius);
		padding: 32px 28px;
	}

	.pv-eyebrow {
		display: inline-block;
		font-size: 12px;
		letter-spacing: 0.08em;
		text-transform: uppercase;
		color: var(--site-primary);
		margin-bottom: 12px;
		font-weight: 600;
	}

	.pv-title {
		font-family: var(--site-font-heading);
		font-size: 28px;
		line-height: 1.15;
		letter-spacing: -0.02em;
		margin: 0 0 12px 0;
	}

	.pv-text {
		font-size: 15px;
		line-height: 1.65;
		color: var(--site-muted);
		margin: 0 0 22px 0;
	}

	.pv-actions {
		display: flex;
		gap: 10px;
		margin-bottom: 22px;
	}

	.pv-btn {
		padding: 10px 18px;
		border-radius: var(--site-radius);
		font-size: 14px;
		font-weight: 600;
		cursor: pointer;
		border: 1px solid transparent;
	}

	.pv-btn.primary {
		background: var(--site-primary);
		color: #fff;
	}

	.pv-btn.ghost {
		background: transparent;
		color: var(--site-text);
		border-color: var(--site-border);
	}

	.pv-swatches {
		display: flex;
		gap: 8px;
	}

	.pv-swatches span {
		width: 28px;
		height: 28px;
		border-radius: 8px;
		border: 1px solid var(--site-border);
	}
</style>
