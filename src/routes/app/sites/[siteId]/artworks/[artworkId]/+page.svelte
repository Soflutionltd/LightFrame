<!--
  LIGHTFRAME — Artwork editor (create + edit)
  artworkId === 'new' enters creation mode.
-->
<script lang="ts">
  import { page } from '$app/state';
  import { browser } from '$app/env';
  import { goto } from '$app/navigation';
  import { AppTopbar, MediaPicker } from '#lib/components/app/index.js';
  import { ui } from '#lib/stores/ui.svelte.js';
  import { ArrowLeft, Save, Frame, Trash2, Loader2, ImagePlus, X, Images } from '#lib/components/icons.js';
  import { uploadFile, isSupabaseConfigured, type Artwork, type ArtworkStatus } from '#lib/supabase/index.js';
  import * as artworksApi from '#lib/api/artworks.js';
	import { readDemoArtworks, writeDemoArtworks } from '#lib/utils/demo-artworks.js';
	import { m } from '#lib/paraglide/messages.js';
	import { appendVariants, buildVariants, optimizeImage } from '#lib/utils/image-optimize.js';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	/** Vrai quand le serveur a une base : lecture et écriture passent par l'API. */
	let persisted = $derived(data.source === 'db');

	let siteId = $derived(page.params.siteId ?? '');
	let artworkId = $derived(page.params.artworkId ?? '');
	let isNew = $derived(artworkId === 'new');


  let loading = $state(true);
  let saving = $state(false);
  let uploadingImage = $state(false);
  let imageInput = $state<HTMLInputElement | null>(null);
  let pickerOpen = $state(false);

	let form = $state<{
		title: string;
		artist: string;
		year: string;
		medium: string;
		dimensions: string;
		price: string;
		currency: string;
		description: string;
		featured_image: string;
		status: ArtworkStatus;
	}>({
		title: '',
		artist: '',
		year: '',
		medium: '',
		dimensions: '',
		price: '',
		currency: 'EUR',
		description: '',
		featured_image: '',
		status: 'draft'
	});

	function applyArtwork(a: Artwork) {
		form = {
			title: a.title ?? '',
			artist: a.artist ?? '',
			year: a.year ?? '',
			medium: a.medium ?? '',
			dimensions: a.dimensions ?? '',
			price: a.price != null ? String(a.price) : '',
			currency: a.currency ?? 'EUR',
			description: a.description ?? '',
			featured_image: a.featured_image ?? '',
			status: a.status ?? 'draft'
		};
	}

	$effect(() => {
		const sid = siteId;
		const aid = artworkId;
		if (!sid || !aid) return;

		if (isNew) {
			loading = false;
			return;
		}

		if (persisted) {
			if (data.artwork) applyArtwork(data.artwork);
			loading = false;
			return;
		}

		const found = readDemoArtworks(sid).find((a) => a.id === aid);
		if (found) applyArtwork(found);
		loading = false;
	});

  function backToList() {
    void goto(`/app/sites/${siteId}/artworks`);
  }

  async function handleImageFile(file: File | null | undefined) {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      ui.warning(m.art_choose_image());
      return;
    }
    uploadingImage = true;
    try {
      // 1. Stockage R2 via l'API serveur ; 503 = pas de R2 sur l'instance.
      const body = new FormData();
      const optimize = (page.data as { preferences?: { optimizeImages?: boolean } }).preferences?.optimizeImages ?? true;
      const sent = optimize ? (await optimizeImage(file)).file : file;
      body.append('file', sent);
      appendVariants(body, await buildVariants(sent, sent.name));
      const res = await fetch(`/api/sites/${siteId}/media`, { method: 'POST', body });

      if (res.ok) {
        const record = (await res.json()) as { url: string };
        form.featured_image = record.url;
      } else if (res.status !== 503) {
        const body = (await res.json().catch(() => ({}))) as { message?: string };
        throw new Error(body.message || m.art_upload_failed());
      } else if (isSupabaseConfigured) {
        const item = await uploadFile(siteId, file);
        form.featured_image = item.url;
      } else if (browser && !persisted) {
        // Mode démo sans stockage : aperçu local, non persisté.
        form.featured_image = URL.createObjectURL(file);
      } else {
        throw new Error(m.art_no_storage());
      }
      ui.success(m.art_image_added());
    } catch (err) {
      ui.error(err instanceof Error ? err.message : m.art_upload_failed());
    } finally {
      uploadingImage = false;
    }
  }

  function clearImage() {
    form.featured_image = '';
  }

	/** « 18 000 », « 18000,50 », « 18.000 » ou « 1.234,56 » ; null si le champ n'est pas un nombre. */
	function parsedPrice(): number | undefined | null {
		const raw = form.price.replace(/[\s\u00a0\u202f']/g, '');
		if (!raw) return undefined;
		const normalized = (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(raw) ? raw.replace(/\./g, '') : raw).replace(',', '.');
		const n = Number(normalized);
		return Number.isFinite(n) && n >= 0 ? n : null;
	}

	async function save() {
		if (!form.title.trim()) {
			ui.warning(m.art_title_required());
			return;
		}
		const price = parsedPrice();
		if (price === null) {
			ui.warning(m.art_price_invalid());
			return;
		}
		saving = true;

		const payload = {
			site_id: siteId,
			title: form.title.trim(),
			artist: form.artist.trim(),
			year: form.year.trim(),
			medium: form.medium.trim(),
			dimensions: form.dimensions.trim(),
			price: price ?? null,
			currency: form.currency,
			description: form.description.trim(),
			featured_image: form.featured_image.trim(),
			status: form.status
		};

		try {
			if (persisted) {
				if (isNew) {
					await artworksApi.createArtwork(siteId, payload);
				} else {
					await artworksApi.updateArtwork(siteId, artworkId, payload);
				}
			} else {
				const list = readDemoArtworks(siteId);
				const now = new Date().toISOString();
				if (isNew) {
					const created: Artwork = {
						id: crypto.randomUUID(),
						created_at: now,
						updated_at: now,
						published_at: form.status === 'published' ? now : undefined,
						...payload,
						price
					};
					writeDemoArtworks(siteId, [created, ...list]);
				} else {
					writeDemoArtworks(
						siteId,
						list.map((a) => (a.id === artworkId ? { ...a, ...payload, price, updated_at: now } : a))
					);
				}
			}
			ui.success(isNew ? m.art_created() : m.art_saved());
			backToList();
		} catch (err) {
			ui.error(err instanceof Error ? err.message : m.common_save_failed());
		} finally {
			saving = false;
		}
	}

	async function remove() {
		if (isNew) {
			backToList();
			return;
		}
		if (!confirm(form.title ? m.common_delete_confirm({ title: form.title }) : m.art_delete_this_confirm())) return;
		try {
			if (persisted) {
				await artworksApi.deleteArtwork(siteId, artworkId);
			} else {
				writeDemoArtworks(
					siteId,
					readDemoArtworks(siteId).filter((a) => a.id !== artworkId)
				);
			}
			ui.success(m.art_deleted_one());
			backToList();
		} catch (err) {
			ui.error(err instanceof Error ? err.message : m.common_delete_failed());
		}
	}
</script>

<svelte:head>
	<title>{isNew ? m.ext_gallery_new() : form.title || m.art_singular()} — Lightframe</title>
</svelte:head>

<AppTopbar
	title={isNew ? m.ext_gallery_new() : m.art_edit_title()}
	description={m.art_editor_description()}
	siteId={siteId}
	siteSlug={data.siteSlug}
	monoSite={data.monoSite}
/>

<div class="editor">
	<div class="editor-bar">
		<button type="button" class="link-back" onclick={backToList}>
			<ArrowLeft size={16} />
			{m.art_back()}
		</button>
		<div class="bar-actions">
			{#if !isNew}
				<button type="button" class="btn btn-ghost danger" onclick={remove}>
					<Trash2 size={16} />
					{m.common_delete()}
				</button>
			{/if}
			<button type="button" class="btn btn-primary" disabled={saving} onclick={save}>
				{#if saving}<Loader2 size={16} class="spin" />{:else}<Save size={16} />{/if}
				{m.common_save()}
			</button>
		</div>
	</div>

	{#if loading}
		<div class="loading"><Loader2 size={24} class="spin" /></div>
	{:else}
		<div class="editor-grid">
			<div class="main-col">
				<section class="card">
					<div class="form-row">
						<label class="form-label" for="f-title">{m.common_title()}</label>
						<input id="f-title" class="form-input" type="text" bind:value={form.title} placeholder={m.art_ph_title()} />
					</div>
					<div class="form-row two">
						<div>
							<label class="form-label" for="f-artist">{m.art_col_artist()}</label>
							<input id="f-artist" class="form-input" type="text" bind:value={form.artist} placeholder={m.art_ph_artist()} />
						</div>
						<div>
							<label class="form-label" for="f-year">{m.art_col_year()}</label>
							<input id="f-year" class="form-input" type="text" bind:value={form.year} placeholder="2022" />
						</div>
					</div>
					<div class="form-row two">
						<div>
							<label class="form-label" for="f-medium">{m.art_col_medium()}</label>
							<input id="f-medium" class="form-input" type="text" bind:value={form.medium} placeholder={m.art_ph_medium()} />
						</div>
						<div>
							<label class="form-label" for="f-dim">{m.art_dimensions()}</label>
							<input id="f-dim" class="form-input" type="text" bind:value={form.dimensions} placeholder="45 × 30 × 25 cm" />
						</div>
					</div>
					<div class="form-row">
						<label class="form-label" for="f-desc">{m.art_description_label()}</label>
						<textarea id="f-desc" class="form-input" rows="5" bind:value={form.description} placeholder={m.art_ph_description()}></textarea>
					</div>
				</section>
			</div>

			<aside class="side-col">
				<section class="card">
					<h3 class="card-title">{m.art_publication()}</h3>
					<div class="form-row">
						<label class="form-label" for="f-status">{m.common_status()}</label>
						<select id="f-status" class="form-input" bind:value={form.status}>
							<option value="draft">{m.common_draft()}</option>
							<option value="published">{m.art_status_published()}</option>
							<option value="sold">{m.art_status_sold()}</option>
						</select>
					</div>
					<div class="form-row two">
						<div>
							<label class="form-label" for="f-price">{m.art_col_price()}</label>
							<input id="f-price" class="form-input" type="text" inputmode="decimal" bind:value={form.price} placeholder="18000" />
						</div>
						<div>
							<label class="form-label" for="f-currency">{m.art_currency()}</label>
							<select id="f-currency" class="form-input" bind:value={form.currency}>
								<option value="EUR">EUR €</option>
								<option value="USD">USD $</option>
								<option value="GBP">GBP £</option>
								<option value="CHF">CHF</option>
							</select>
						</div>
					</div>
				</section>

				<section class="card">
					<h3 class="card-title">{m.art_image()}</h3>

					<input
						type="file"
						accept="image/*"
						bind:this={imageInput}
						onchange={(e) => handleImageFile(e.currentTarget.files?.[0])}
						hidden
					/>

					{#if form.featured_image}
						<div class="preview">
							<img src={form.featured_image} alt={form.title} />
							<button type="button" class="preview-remove" title={m.art_remove_image()} aria-label={m.art_remove_image()} onclick={clearImage}>
								<X size={16} />
							</button>
						</div>
						<button type="button" class="btn-replace" onclick={() => imageInput?.click()} disabled={uploadingImage}>
							{#if uploadingImage}<Loader2 size={15} class="spin" />{:else}<ImagePlus size={15} />{/if}
							{m.art_replace_image()}
						</button>
					{:else}
						<div
							class="dropzone"
							role="button"
							tabindex="0"
							class:busy={uploadingImage}
							onclick={() => imageInput?.click()}
							onkeydown={(e) => (e.key === 'Enter' || e.key === ' ') && imageInput?.click()}
							ondragover={(e) => { e.preventDefault(); e.currentTarget.classList.add('drag-over'); }}
							ondragleave={(e) => e.currentTarget.classList.remove('drag-over')}
							ondrop={(e) => { e.preventDefault(); e.currentTarget.classList.remove('drag-over'); void handleImageFile(e.dataTransfer?.files?.[0]); }}
						>
							{#if uploadingImage}
								<Loader2 size={26} class="spin" />
								<span>{m.media_uploading()}</span>
							{:else}
								<ImagePlus size={26} />
								<span><strong>{m.art_drop_strong()}</strong> {m.art_drop_rest()}</span>
							{/if}
						</div>
					{/if}

					<button type="button" class="btn-library" onclick={() => (pickerOpen = true)}>
						<Images size={15} />
						{m.art_choose_library()}
					</button>

					<div class="form-row url-row">
						<label class="form-label" for="f-img">{m.art_paste_url()}</label>
						<input id="f-img" class="form-input" type="url" bind:value={form.featured_image} placeholder="https://…" />
					</div>
				</section>
			</aside>
		</div>
	{/if}
</div>

<MediaPicker
	open={pickerOpen}
	{siteId}
	onpick={(url) => (form.featured_image = url)}
	onclose={() => (pickerOpen = false)}
/>

<style>
	.editor {
		padding: 32px;
		max-width: 1100px;
	}

	.editor-bar {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 16px;
		margin-bottom: 24px;
		flex-wrap: wrap;
	}

	.link-back {
		display: inline-flex;
		align-items: center;
		gap: 8px;
		background: none;
		border: none;
		font-size: 14px;
		font-weight: 500;
		color: var(--color-text-secondary);
		cursor: pointer;
		transition: color var(--transition-fast);
	}

	.link-back:hover {
		color: var(--color-primary);
	}

	.bar-actions {
		display: flex;
		align-items: center;
		gap: 10px;
	}

	.btn {
		display: inline-flex;
		align-items: center;
		gap: 8px;
		padding: 9px 16px;
		border-radius: var(--radius-md);
		font-size: 14px;
		font-weight: 600;
		cursor: pointer;
		border: none;
		transition: all var(--transition-fast);
	}

	.btn-primary {
		background: var(--color-primary);
		color: var(--color-on-primary);
		box-shadow: 0 1px 3px color-mix(in srgb, var(--color-primary) 35%, transparent);
	}

	.btn-primary:hover:not(:disabled) {
		filter: brightness(1.05);
		transform: translateY(-1px);
	}

	.btn-primary:disabled {
		opacity: 0.6;
		cursor: not-allowed;
	}

	.btn-ghost {
		background: transparent;
		color: var(--color-text-secondary);
		border: 1px solid var(--color-border);
	}

	.btn-ghost.danger:hover {
		background: var(--color-error-bg);
		color: var(--color-error);
		border-color: color-mix(in srgb, var(--color-error) 30%, transparent);
	}

	.loading {
		display: flex;
		justify-content: center;
		padding: 64px;
		color: var(--color-text-muted);
	}

	:global(.spin) {
		animation: spin 0.7s linear infinite;
	}

	@keyframes spin {
		to {
			transform: rotate(360deg);
		}
	}

	.editor-grid {
		display: grid;
		grid-template-columns: 1fr 340px;
		gap: 24px;
		align-items: start;
	}

	@media (max-width: 900px) {
		.editor-grid {
			grid-template-columns: 1fr;
		}
	}

	.side-col {
		display: flex;
		flex-direction: column;
		gap: 24px;
	}

	.card {
		background: var(--color-bg-primary);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-lg);
		padding: 24px;
		box-shadow: var(--shadow-xs);
	}

	.card-title {
		font-size: 14px;
		font-weight: 600;
		color: var(--color-text-primary);
		margin: 0 0 16px;
	}

	.form-row {
		margin-bottom: 18px;
	}

	.form-row:last-child {
		margin-bottom: 0;
	}

	.form-row.two {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 14px;
	}

	.form-label {
		display: block;
		font-size: 13px;
		font-weight: 500;
		color: var(--color-text-primary);
		margin-bottom: 7px;
	}

	.form-input {
		width: 100%;
		padding: 10px 14px;
		background: var(--color-bg-primary);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);
		color: var(--color-text-primary);
		font-size: 14px;
		font-family: var(--font-sans);
		outline: none;
		transition: all var(--transition-fast);
		box-shadow: var(--shadow-xs);
	}

	.form-input:focus {
		border-color: var(--color-primary);
		box-shadow: 0 0 0 3px color-mix(in srgb, var(--color-primary) 10%, transparent);
	}

	textarea.form-input {
		resize: vertical;
		line-height: 1.6;
	}

	.preview {
		position: relative;
		width: 100%;
		aspect-ratio: 4 / 3;
		border-radius: var(--radius-md);
		overflow: hidden;
		background: var(--color-bg-tertiary);
		margin-bottom: 12px;
		display: flex;
		align-items: center;
		justify-content: center;
	}

	.preview img {
		width: 100%;
		height: 100%;
		object-fit: cover;
	}

	.preview-remove {
		position: absolute;
		top: 8px;
		right: 8px;
		width: 28px;
		height: 28px;
		display: flex;
		align-items: center;
		justify-content: center;
		border: none;
		border-radius: var(--radius-md);
		background: rgba(15, 23, 42, 0.6);
		color: #fff;
		cursor: pointer;
		backdrop-filter: blur(4px);
		transition: background var(--transition-fast);
	}

	.preview-remove:hover {
		background: var(--color-error);
	}

	.btn-replace {
		display: inline-flex;
		align-items: center;
		gap: 7px;
		width: 100%;
		justify-content: center;
		padding: 9px 12px;
		border: 1px solid var(--color-border);
		background: var(--color-bg-secondary);
		border-radius: var(--radius-md);
		color: var(--color-text-secondary);
		font-size: 13px;
		font-weight: 500;
		cursor: pointer;
		transition: all var(--transition-fast);
	}

	.btn-replace:hover:not(:disabled) {
		color: var(--color-text-primary);
		border-color: var(--color-border-hover);
	}

	.btn-replace:disabled {
		opacity: 0.6;
		cursor: not-allowed;
	}

	.dropzone {
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 8px;
		aspect-ratio: 4 / 3;
		border: 1px dashed var(--color-border);
		border-radius: var(--radius-md);
		background: var(--color-bg-secondary);
		color: var(--color-text-muted);
		font-size: 13px;
		cursor: pointer;
		transition: all var(--transition-fast);
		text-align: center;
		padding: 12px;
	}

	.dropzone:hover,
	.dropzone:global(.drag-over) {
		border-color: var(--color-primary);
		background: var(--color-primary-50);
		color: var(--color-primary);
	}

	.dropzone strong {
		color: var(--color-text-secondary);
	}

	.btn-library {
		display: inline-flex;
		align-items: center;
		gap: 7px;
		width: 100%;
		justify-content: center;
		margin-top: 10px;
		padding: 9px 12px;
		border: 1px solid var(--color-border);
		background: transparent;
		border-radius: var(--radius-md);
		color: var(--color-text-secondary);
		font-size: 13px;
		font-weight: 500;
		cursor: pointer;
		transition: all var(--transition-fast);
	}

	.btn-library:hover {
		color: var(--color-primary);
		border-color: color-mix(in srgb, var(--color-primary) 35%, transparent);
		background: var(--color-primary-50);
	}

	.url-row {
		margin-top: 16px;
	}
</style>
