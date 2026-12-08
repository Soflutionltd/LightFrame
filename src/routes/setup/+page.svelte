<!--
  LIGHTFRAME — Onboarding self-host
  Vérifie l'environnement (D1/R2/AI), crée le premier site + thème, puis ouvre l'éditeur.
-->
<script lang="ts">
	import '#lib/styles/admin.css';
	import { goto } from '$app/navigation';
	import { Loader2, ArrowRight } from '#lib/components/icons.js';
	import AdminChrome from '#lib/components/app/AdminChrome.svelte';
	import BrandHead from '#lib/components/brand/BrandHead.svelte';
	import LightframeLogo from '#lib/components/brand/LightframeLogo.svelte';
	import { SITE_THEMES, applySiteTheme, siteTheme, type SiteThemeId } from '#lib/site-themes.js';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/i18n.js';
	import { languageAutonym } from '#lib/content-i18n/public-text.js';
	import { SITE_LANGUAGES, isSiteLanguage, type SiteLanguage } from '#lib/utils/site-settings.js';

	let { data }: {
		data: {
			authed: boolean;
			env: { d1: boolean; r2: boolean; ai: boolean };
			hasSites: boolean;
		};
	} = $props();

	let step = $state<1 | 2>(1);

	let siteName = $state('');
	let siteSlug = $state('');
	let slugTouched = $state(false);
	let preset = $state<SiteThemeId>('galerie');
	let creating = $state(false);
	let errorMsg = $state<string | null>(null);

	function slugify(name: string): string {
		return (
			name
				.trim()
				.toLowerCase()
				.normalize('NFD')
				.replace(/\p{M}/gu, '')
				.replace(/[^a-z0-9\s-]/g, '')
				.replace(/\s+/g, '-')
				.replace(/-+/g, '-')
				.replace(/^-|-$/g, '') || 'site'
		);
	}

	$effect(() => {
		const n = siteName;
		if (!slugTouched) siteSlug = slugify(n);
	});

	/** Langue du site : celle du compte par défaut ; la page d'accueil créée est écrite dans cette langue. */
	const accountLocale = getLocale();
	let siteLanguage = $state<SiteLanguage>(isSiteLanguage(accountLocale) ? accountLocale : 'fr');

	async function createSite() {
		errorMsg = null;
		const name = siteName.trim();
		if (!name) {
			errorMsg = m.setup_err_name();
			return;
		}
		creating = true;
		try {
			const res = await fetch('/api/sites', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({
					name,
					slug: siteSlug.trim() || slugify(name),
					language: siteLanguage,
					global_styles: applySiteTheme({}, siteTheme(preset))
				})
			});
			const body = (await res.json().catch(() => ({}))) as { id?: string; message?: string };
			if (!res.ok || !body.id) throw new Error(body.message || m.setup_create_failed());
			await goto(`/app/sites/${body.id}/editor`);
		} catch (e) {
			errorMsg = e instanceof Error ? e.message : m.setup_create_failed();
		} finally {
			creating = false;
		}
	}
</script>

<BrandHead />
<AdminChrome />

<svelte:head>
	<title>{m.setup_title()} — Lightframe</title>
</svelte:head>

<div class="setup">
	<div class="panel">
		<div class="brand notranslate" translate="no">
			<LightframeLogo height={24} />
		</div>

		{#if step === 1}
			<h1>{m.setup_welcome()}</h1>
			<p class="lead">{m.setup_lead()}</p>

			{#if !data.authed}
				<div class="notice">{m.setup_sign_in_first()}</div>
				<a class="btn primary" href="/admin">{m.setup_sign_in()} <ArrowRight size={16} /></a>
			{:else if data.hasSites}
				<div class="notice">{m.setup_ready()}</div>
				<a class="btn primary" href="/app">{m.setup_go_dashboard()} <ArrowRight size={16} /></a>
			{:else}
				<button class="btn primary" onclick={() => (step = 2)}>{m.setup_start()} <ArrowRight size={16} /></button>
			{/if}
		{:else}
			<h1>{m.setup_first_site()}</h1>
			<p class="lead">{m.setup_first_lead()}</p>

			<div class="field">
				<label for="name">{m.set_name()}</label>
				<input id="name" type="text" bind:value={siteName} placeholder={m.setup_name_ph()} />
			</div>
			<div class="field">
				<label for="slug">{m.setup_slug()}</label>
				<input
					id="slug"
					type="text"
					class="mono"
					bind:value={siteSlug}
					oninput={() => (slugTouched = true)}
					placeholder="studio-lumiere"
				/>
			</div>
			<div class="field">
				<label for="site-language">{m.set_language()}</label>
				<select id="site-language" bind:value={siteLanguage}>
					{#each SITE_LANGUAGES as language (language.id)}
						<option value={language.id}>{languageAutonym(language.id)}</option>
					{/each}
				</select>
			</div>

			<div class="field">
				<span class="lbl">{m.setup_theme()}</span>
				<div class="presets">
					{#each SITE_THEMES as theme (theme.id)}
						<button
							type="button"
							class="preset"
							class:sel={preset === theme.id}
							onclick={() => (preset = theme.id)}
						>
							<span class="swatches">
								{#each [theme.colors.background, theme.colors.text, theme.colors.accent] as swatch, i (i)}<span style:background={swatch}></span>{/each}
							</span>
							{theme.name()}
						</button>
					{/each}
				</div>
			</div>

			{#if errorMsg}<p class="error">{errorMsg}</p>{/if}

			<div class="actions">
				<button class="btn ghost" onclick={() => (step = 1)} disabled={creating}>{m.setup_back()}</button>
				<button class="btn primary" onclick={createSite} disabled={creating || !siteName.trim()}>
					{#if creating}<Loader2 size={16} /> {m.setup_creating()}{:else}{m.setup_create_open()} <ArrowRight size={16} />{/if}
				</button>
			</div>
		{/if}
	</div>
</div>

<style>
	.setup {
		min-height: 100vh;
		display: flex;
		align-items: center;
		justify-content: center;
		padding: 24px;
		background: radial-gradient(120% 120% at 50% 0%, #1e1b4b 0%, #0a0a0a 60%);
	}
	.panel {
		width: 100%;
		max-width: 520px;
		background: #ffffff;
		border-radius: 20px;
		padding: 36px 34px;
		box-shadow: 0 24px 70px rgba(0, 0, 0, 0.45);
	}
	.brand {
		display: inline-flex;
		color: #141416;
		--lf-mark-core: #ffd27a;
		--lf-mark-mid: #ffb347;
		margin-bottom: 18px;
	}
	h1 {
		margin: 0 0 6px;
		font-size: 30px;
		font-weight: 800;
		letter-spacing: -0.03em;
		color: #0f172a;
	}
	.lead {
		margin: 0 0 24px;
		color: #64748b;
		font-size: 15px;
		line-height: 1.6;
	}
	.notice {
		font-size: 14px;
		color: #475569;
		background: #f1f5f9;
		border-radius: 10px;
		padding: 12px 14px;
		margin-bottom: 16px;
	}
	.field {
		display: flex;
		flex-direction: column;
		gap: 7px;
		margin-bottom: 18px;
	}
	.field label,
	.lbl {
		font-size: 13px;
		font-weight: 600;
		color: #334155;
	}
	.field input,
	.field select {
		padding: 12px 14px;
		border: 1px solid #e2e8f0;
		border-radius: 11px;
		font-size: 15px;
		color: #0f172a;
		outline: none;
	}
	.field select {
		background: #ffffff;
	}
	.field input:focus,
	.field select:focus {
		border-color: var(--color-primary);
		box-shadow: 0 0 0 3px color-mix(in srgb, var(--color-primary) 12%, transparent);
	}
	.mono {
		font-family: ui-monospace, monospace;
	}
	.presets {
		display: grid;
		grid-template-columns: repeat(3, 1fr);
		gap: 10px;
	}
	.preset {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 8px;
		padding: 12px;
		border: 1.5px solid #e2e8f0;
		border-radius: 12px;
		background: #fff;
		cursor: pointer;
		font-size: 12px;
		font-weight: 600;
		color: #334155;
		text-align: left;
		transition: all 120ms ease;
	}
	.preset:hover {
		border-color: #c7d2fe;
	}
	.preset.sel {
		border-color: var(--color-primary);
		box-shadow: 0 0 0 3px color-mix(in srgb, var(--color-primary) 12%, transparent);
	}
	.swatches {
		display: flex;
		gap: 4px;
	}
	.swatches span {
		width: 20px;
		height: 20px;
		border-radius: 5px;
		border: 1px solid rgba(0, 0, 0, 0.08);
	}
	.error {
		margin: 0 0 14px;
		font-size: 13px;
		color: #dc2626;
	}
	.actions {
		display: flex;
		justify-content: space-between;
		gap: 10px;
		margin-top: 4px;
	}
	.btn {
		display: inline-flex;
		align-items: center;
		gap: 8px;
		padding: 12px 20px;
		border-radius: 12px;
		font-size: 14px;
		font-weight: 600;
		cursor: pointer;
		border: 1px solid transparent;
		transition: all 150ms ease;
		text-decoration: none;
	}
	.btn.primary {
		background: var(--color-primary);
		color: var(--color-on-primary);
	}
	.btn.primary:hover:not(:disabled) {
		background: var(--color-primary-dark);
	}
	.btn.primary:disabled {
		opacity: 0.55;
		cursor: not-allowed;
	}
	.btn.ghost {
		background: #fff;
		color: #475569;
		border-color: #e2e8f0;
	}
	.btn.ghost:hover:not(:disabled) {
		background: #f8fafc;
	}
</style>
