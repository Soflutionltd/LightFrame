<!--
  LIGHTFRAME - Traduction d'un contenu : original en regard, corrections, validation, adresse traduite.
-->
<script lang="ts">
	import { enhance } from '$app/forms';
	import { page } from '$app/state';
	import { AppTopbar } from '#lib/components/app/index.js';
	import { ArrowLeft, Check, RotateCcw, Save } from '#lib/components/icons.js';
	import { m } from '#lib/paraglide/messages.js';
	import { ui } from '#lib/stores/index.js';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	let siteId = $derived(page.params.siteId ?? '');
	// Même adresse que la page Traductions, `/admin/…` sur une instance à site unique.
	let back = $derived(page.url.pathname.replace(/\/[^/]+\/[^/]+\/?$/, ''));

	const STATE_LABELS: Record<string, () => string> = {
		missing: m.tr_state_missing,
		machine: m.tr_state_machine,
		reviewed: m.tr_state_reviewed,
		human: m.tr_state_human,
		outdated: m.tr_state_outdated
	};

	function languageName(id: string): string {
		const label = new Intl.DisplayNames([id], { type: 'language' }).of(id) ?? id;
		return label.charAt(0).toLocaleUpperCase(id) + label.slice(1);
	}

	/** Lignes nécessaires pour voir tout le texte sans défiler. */
	const rowsFor = (text: string) => Math.min(12, Math.max(2, Math.ceil(text.length / 70) + (text.match(/\n|<br\/>/g)?.length ?? 0)));

	$effect(() => {
		if (!form) return;
		if ('error' in form && form.error) ui.error(form.error);
		else if (form.action === 'save') ui.success(m.tr_saved());
		else if (form.action === 'approve') ui.success(m.tr_approved());
		else if (form.action === 'retranslate') ui.success(m.tr_retranslating());
	});
</script>

<svelte:head>
	<title>{data.owner.label} | {m.nav_translations()} | Lightframe</title>
</svelte:head>

<AppTopbar title={data.owner.label} description={m.tr_detail_description()} {siteId} siteSlug={data.siteSlug} monoSite={data.monoSite} />

<div class="tr-detail">
	<div class="head">
		<a class="btn btn-secondary btn-small" href={back}><ArrowLeft size={14} /> {m.nav_translations()}</a>
		<nav class="langs" aria-label={m.tr_lang_choice()}>
			{#each data.languages as lang (lang)}
				<a href={`?lang=${lang}`} class:active={lang === data.lang} aria-current={lang === data.lang ? 'page' : undefined} lang={lang}>{languageName(lang)}</a>
			{/each}
		</nav>
	</div>

	<form class="card" method="POST" action="?/save" use:enhance={() => async ({ update }) => update({ reset: false })}>
		<input type="hidden" name="lang" value={data.lang} />
		<p class="card-desc">{m.tr_detail_help()}</p>

		{#if data.slug}
			<div class="pair">
				<div class="original">
					<span class="field-label">{m.tr_slug()}</span>
					<p lang={data.main}>/{data.slug.original}</p>
				</div>
				<label class="field">
					<span class="field-label">{m.tr_slug_in({ lang: languageName(data.lang) })}</span>
					<div class="slug-input"><span>/{data.lang}/</span><input type="text" name="slug" value={data.slug.translated} lang={data.lang} /></div>
				</label>
			</div>
		{/if}

		{#each data.rows as row (row.key)}
			<div class="pair">
				<div class="original">
					<span class={['state', `state-${row.state}`]}>{STATE_LABELS[row.state]()}</span>
					<p lang={data.main}>{row.text}</p>
				</div>
				<label class="field">
					<span class="visually-hidden">{m.tr_translation_of({ text: row.text.slice(0, 60) })}</span>
					<textarea name={`t:${row.key}`} rows={rowsFor(row.text)} lang={data.lang} placeholder={m.tr_placeholder()}>{row.value}</textarea>
					{#if row.format === 'marked'}<small>{m.tr_marks_help()}</small>{/if}
				</label>
			</div>
		{/each}

		<div class="actions">
			<button type="submit" class="btn btn-primary"><Save size={16} /> {m.tr_save()}</button>
		</div>
	</form>

	<div class="row">
		<form method="POST" action="?/approve" use:enhance>
			<input type="hidden" name="lang" value={data.lang} />
			<button type="submit" class="btn btn-secondary"><Check size={16} /> {m.tr_approve()}</button>
		</form>
		<form method="POST" action="?/retranslate" use:enhance>
			<input type="hidden" name="lang" value={data.lang} />
			<button type="submit" class="btn btn-secondary"><RotateCcw size={16} /> {m.tr_retranslate()}</button>
		</form>
	</div>
</div>

<style>
	.tr-detail {
		display: flex;
		flex-direction: column;
		gap: 20px;
		padding: 32px;
		max-width: 1080px;
	}

	.head {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
	}

	.langs {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
	}

	.langs a {
		padding: 6px 12px;
		border: 1px solid var(--color-border);
		border-radius: 999px;
		color: var(--color-text-secondary);
		font-size: 13px;
		text-decoration: none;
	}

	.langs a.active {
		border-color: var(--color-primary);
		color: var(--color-text-primary);
		font-weight: 600;
	}

	.card {
		display: flex;
		flex-direction: column;
		gap: 4px;
		background: var(--color-bg-primary);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-lg);
		padding: 24px 28px;
		box-shadow: var(--shadow-xs);
	}

	.card-desc {
		margin: 0 0 12px;
		font-size: 14px;
		line-height: 1.6;
		color: var(--color-text-secondary);
	}

	.pair {
		display: grid;
		grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
		gap: 20px;
		padding: 14px 0;
		border-top: 1px solid var(--color-border);
	}

	.original p {
		margin: 6px 0 0;
		font-size: 14px;
		line-height: 1.55;
		color: var(--color-text-primary);
		white-space: pre-wrap;
		overflow-wrap: anywhere;
	}

	.field {
		display: flex;
		flex-direction: column;
		gap: 6px;
		min-width: 0;
	}

	.field-label {
		font-size: 12.5px;
		font-weight: 500;
		color: var(--color-text-secondary);
	}

	textarea,
	.slug-input input {
		width: 100%;
		padding: 9px 12px;
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);
		background: var(--color-bg-primary);
		color: var(--color-text-primary);
		font: inherit;
		font-size: 14px;
		line-height: 1.55;
		resize: vertical;
	}

	.slug-input {
		display: flex;
		align-items: center;
		gap: 4px;
		font-size: 14px;
		color: var(--color-text-muted);
	}

	small {
		font-size: 12px;
		line-height: 1.5;
		color: var(--color-text-muted);
	}

	.state {
		display: inline-block;
		padding: 1px 8px;
		border-radius: 999px;
		font-size: 11.5px;
		font-weight: 600;
		background: var(--color-bg-secondary);
		color: var(--color-text-secondary);
	}

	.state-machine {
		background: color-mix(in srgb, var(--color-warning) 16%, transparent);
		color: var(--color-warning);
	}

	.state-reviewed,
	.state-human {
		background: color-mix(in srgb, var(--color-success) 14%, transparent);
		color: var(--color-success);
	}

	.state-outdated {
		background: color-mix(in srgb, var(--color-error) 14%, transparent);
		color: var(--color-error);
	}

	.actions,
	.row {
		display: flex;
		flex-wrap: wrap;
		gap: 10px;
		padding-top: 12px;
	}

	.btn-small {
		min-height: 32px;
		padding: 0 12px;
		font-size: 12.5px;
	}

	.visually-hidden {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip-path: inset(50%);
		white-space: nowrap;
	}

	@media (max-width: 720px) {
		.tr-detail {
			padding: 16px;
		}

		.card {
			padding: 18px;
		}

		.pair {
			grid-template-columns: minmax(0, 1fr);
			gap: 8px;
		}
	}
</style>
