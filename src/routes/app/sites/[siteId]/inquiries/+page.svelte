<!--
  LIGHTFRAME — Demandes reçues (leads du site public).
  Vue liste : le message compte autant que les coordonnées, une table le tronquerait.
-->
<script lang="ts">
	import { page } from '$app/state';
	import { enhance } from '$app/forms';
	import { AppTopbar } from '#lib/components/app/index.js';
	import { ui } from '#lib/stores/ui.svelte.js';
	import { Mail, Phone, Frame, Check, Archive, Inbox } from '#lib/components/icons.js';
	import type { Inquiry, InquiryStatus } from '#lib/types/inquiry.js';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/i18n.js';
	import type { PageData, SubmitFunction } from './$types';

	let { data }: { data: PageData } = $props();

	let siteId = $derived(page.params.siteId ?? '');
	let inquiries = $derived((data.inquiries ?? []) as Inquiry[]);

	let activeTab = $state<'all' | InquiryStatus>('new');

	const statusLabels: Record<InquiryStatus, () => string> = {
		new: m.inquiry_status_new,
		read: m.inquiry_status_read,
		answered: m.inquiry_status_answered,
		archived: m.inquiry_status_archived
	};

	const subjectLabels: Record<Inquiry['subject_type'], () => string> = {
		artwork: m.art_singular,
		artist: m.art_col_artist,
		exhibition: m.inq_subject_exhibition,
		contact: m.dash_inquiry_contact
	};

	let counts = $derived.by(() => {
		const base: Record<'all' | InquiryStatus, number> = {
			all: inquiries.length,
			new: 0,
			read: 0,
			answered: 0,
			archived: 0
		};
		for (const row of inquiries) base[row.status] += 1;
		return base;
	});

	let visible = $derived(
		activeTab === 'all' ? inquiries : inquiries.filter((row) => row.status === activeTab)
	);

	const tabs: Array<{ id: 'all' | InquiryStatus; label: string }> = [
		{ id: 'new', label: m.inq_tab_new() },
		{ id: 'read', label: m.inq_tab_read() },
		{ id: 'answered', label: m.inq_tab_answered() },
		{ id: 'archived', label: m.inq_tab_archived() },
		{ id: 'all', label: m.inq_tab_all() }
	];

	const locale = getLocale();

	function formatDate(iso: string): string {
		if (!iso) return '';
		const date = new Date(iso);
		if (Number.isNaN(date.getTime())) return iso;
		return new Intl.DateTimeFormat(locale, {
			day: '2-digit',
			month: 'short',
			year: 'numeric',
			hour: '2-digit',
			minute: '2-digit'
		}).format(date);
	}

	/** Un changement de statut refusé par le serveur s'affiche au lieu d'échouer en silence. */
	const reportStatusFailure: SubmitFunction = () => async ({ result, update }) => {
		if (result.type === 'error') {
			ui.error(result.error instanceof Error ? result.error.message : m.inq_status_failed());
			return;
		}
		if (result.type === 'failure') {
			const message = result.data?.message;
			ui.error(typeof message === 'string' ? message : m.inq_status_failed());
		}
		await update();
	};

	/** « Re: » se comprend dans toutes les langues : le visiteur n'écrit pas forcément en français. */
	function mailtoHref(row: Inquiry): string {
		if (!row.subject_label) return `mailto:${row.email}`;
		return `mailto:${row.email}?subject=${encodeURIComponent(`Re: ${row.subject_label}`)}`;
	}
</script>

<svelte:head>
	<title>{m.nav_inquiries()} — Lightframe</title>
</svelte:head>

<AppTopbar
	title={m.nav_inquiries()}
	description={m.inq_description()}
	{siteId}
	siteSlug={data.siteSlug}
	monoSite={data.monoSite}
/>

<div class="wrap">
	{#if !data.available}
		<p class="notice" role="status">
			{m.inq_no_db()}
		</p>
	{/if}

	<div class="tabs" role="tablist" aria-label={m.inq_filter_label()}>
		{#each tabs as tab (tab.id)}
			<button
				type="button"
				role="tab"
				aria-selected={activeTab === tab.id}
				class="tab"
				class:active={activeTab === tab.id}
				onclick={() => (activeTab = tab.id)}
			>
				{tab.label}
				<span class="tab-count">{counts[tab.id]}</span>
			</button>
		{/each}
	</div>

	{#if visible.length === 0}
		<div class="empty">
			<Inbox size={26} />
			<p class="empty-title">{m.inq_empty_title()}</p>
			<p class="empty-text">
				{m.inq_empty_text()}
			</p>
		</div>
	{:else}
		<ul class="list">
			{#each visible as row (row.id)}
				<li class="card" class:unread={row.status === 'new'}>
					<div class="card-head">
						<div class="who">
							<p class="name">{row.name}</p>
							<p class="when">{formatDate(row.created_at)}</p>
						</div>
						<div class="badges">
							{#if row.bot_check === 'unverified'}
								<span
									class="badge badge-unverified"
									title={m.inq_unverified_hint()}
								>
									{m.inq_unverified()}
								</span>
							{/if}
							<span class="badge badge-{row.status}">{statusLabels[row.status]()}</span>
						</div>
					</div>

					{#if row.subject_label}
						<p class="subject">
							<Frame size={14} />
							<span class="subject-kind">{subjectLabels[row.subject_type]()}</span>
							<strong>{row.subject_label}</strong>
						</p>
					{/if}

					{#if row.message}
						<p class="message">{row.message}</p>
					{/if}

					<div class="contacts">
						<a class="chip" href={mailtoHref(row)}>
							<Mail size={14} />
							{row.email}
						</a>
						{#if row.phone}
							<a class="chip" href={`tel:${row.phone.replace(/\s+/g, '')}`}>
								<Phone size={14} />
								{row.phone}
							</a>
						{/if}
						{#if row.source_path}
							<a class="chip chip-muted" href={row.source_path} target="_blank" rel="noreferrer">
								{row.source_path}
							</a>
						{/if}
					</div>

					<div class="actions">
						{#if row.status !== 'answered'}
							<form method="POST" action="?/setStatus" use:enhance={reportStatusFailure}>
								<input type="hidden" name="id" value={row.id} />
								<input type="hidden" name="status" value="answered" />
								<button class="act" type="submit">
									<Check size={14} />
									{m.inq_mark_answered()}
								</button>
							</form>
						{/if}
						{#if row.status === 'new'}
							<form method="POST" action="?/setStatus" use:enhance={reportStatusFailure}>
								<input type="hidden" name="id" value={row.id} />
								<input type="hidden" name="status" value="read" />
								<button class="act" type="submit">{m.inq_mark_read()}</button>
							</form>
						{/if}
						{#if row.status !== 'archived'}
							<form method="POST" action="?/setStatus" use:enhance={reportStatusFailure}>
								<input type="hidden" name="id" value={row.id} />
								<input type="hidden" name="status" value="archived" />
								<button class="act act-muted" type="submit">
									<Archive size={14} />
									{m.inq_archive()}
								</button>
							</form>
						{/if}
					</div>
				</li>
			{/each}
		</ul>
	{/if}
</div>

<style>
	.wrap {
		padding: 32px 40px 64px;
		max-width: 900px;
	}

	.notice {
		margin: 0 0 24px;
		padding: 14px 18px;
		border-radius: 12px;
		border: 1px solid rgba(180, 35, 24, 0.25);
		background: rgba(180, 35, 24, 0.06);
		color: #b42318;
		font-size: 14px;
		line-height: 1.6;
	}

	.tabs {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
		margin-bottom: 28px;
	}

	.tab {
		display: inline-flex;
		align-items: center;
		gap: 8px;
		padding: 8px 14px;
		border-radius: 999px;
		border: 1px solid var(--border, #e4e4e7);
		background: transparent;
		color: var(--text-secondary, #52525b);
		font: 500 13px/1 ui-sans-serif, system-ui, sans-serif;
		cursor: pointer;
		transition: all 180ms ease;
	}

	.tab:hover {
		border-color: var(--text-secondary, #a1a1aa);
	}

	.tab.active {
		background: var(--text, #18181b);
		border-color: var(--text, #18181b);
		color: #fff;
	}

	.tab-count {
		font-size: 11px;
		opacity: 0.7;
	}

	.list {
		list-style: none;
		margin: 0;
		padding: 0;
		display: grid;
		gap: 16px;
	}

	.card {
		padding: 24px 26px;
		border-radius: 16px;
		border: 1px solid var(--border, #e4e4e7);
		background: var(--surface, #fff);
		box-shadow:
			0 1px 2px rgba(0, 0, 0, 0.04),
			0 8px 24px rgba(0, 0, 0, 0.04);
	}

	.card.unread {
		border-color: color-mix(in srgb, var(--color-primary) 35%, transparent);
		box-shadow:
			0 1px 2px rgba(0, 0, 0, 0.04),
			0 10px 30px color-mix(in srgb, var(--color-primary) 10%, transparent);
	}

	.card-head {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: 16px;
		margin-bottom: 14px;
	}

	.name {
		margin: 0;
		font-size: 16px;
		font-weight: 650;
		letter-spacing: -0.01em;
		color: var(--text, #18181b);
	}

	.when {
		margin: 2px 0 0;
		font-size: 12.5px;
		color: var(--text-secondary, #a1a1aa);
	}

	.badge {
		flex-shrink: 0;
		padding: 5px 11px;
		border-radius: 999px;
		font-size: 11.5px;
		font-weight: 600;
		letter-spacing: 0.02em;
	}

	.badge-new {
		background: color-mix(in srgb, var(--color-primary) 12%, transparent);
		color: var(--color-primary-dark);
	}
	.badge-read {
		background: rgba(113, 113, 122, 0.12);
		color: #52525b;
	}
	.badge-answered {
		background: rgba(16, 185, 129, 0.12);
		color: #047857;
	}
	.badge-archived {
		background: rgba(113, 113, 122, 0.08);
		color: #a1a1aa;
	}
	.badge-unverified {
		background: rgba(245, 158, 11, 0.14);
		color: #b45309;
	}

	.badges {
		display: flex;
		flex-wrap: wrap;
		justify-content: flex-end;
		gap: 6px;
	}

	.subject {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: 8px;
		margin: 0 0 14px;
		font-size: 13.5px;
		color: var(--text-secondary, #52525b);
	}

	.subject-kind {
		text-transform: uppercase;
		letter-spacing: 0.1em;
		font-size: 11px;
		color: var(--text-secondary, #a1a1aa);
	}

	.message {
		margin: 0 0 18px;
		padding: 14px 16px;
		border-radius: 12px;
		background: var(--surface-subtle, #fafafa);
		font-size: 14.5px;
		line-height: 1.7;
		color: var(--text, #3f3f46);
		white-space: pre-wrap;
		overflow-wrap: anywhere;
	}

	.contacts {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
		margin-bottom: 18px;
	}

	.chip {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		padding: 6px 12px;
		border-radius: 999px;
		border: 1px solid var(--border, #e4e4e7);
		font-size: 13px;
		color: var(--text, #3f3f46);
		text-decoration: none;
		max-width: 100%;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		transition: all 180ms ease;
	}

	.chip:hover {
		border-color: var(--text-secondary, #a1a1aa);
	}

	.chip-muted {
		color: var(--text-secondary, #a1a1aa);
		font-size: 12px;
	}

	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
	}

	.act {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		padding: 8px 14px;
		border-radius: 10px;
		border: 1px solid var(--border, #e4e4e7);
		background: transparent;
		color: var(--text, #3f3f46);
		font: 500 13px/1 ui-sans-serif, system-ui, sans-serif;
		cursor: pointer;
		transition: all 180ms ease;
	}

	.act:hover {
		background: var(--surface-subtle, #f4f4f5);
		transform: translateY(-1px);
	}

	.act-muted {
		color: var(--text-secondary, #a1a1aa);
	}

	.empty {
		display: grid;
		justify-items: center;
		gap: 6px;
		padding: 80px 24px;
		border-radius: 16px;
		border: 1px dashed var(--border, #e4e4e7);
		color: var(--text-secondary, #a1a1aa);
		text-align: center;
	}

	.empty-title {
		margin: 10px 0 0;
		font-size: 16px;
		font-weight: 600;
		color: var(--text, #18181b);
	}

	.empty-text {
		margin: 0;
		max-width: 42ch;
		font-size: 14px;
		line-height: 1.6;
	}

	@media (max-width: 640px) {
		.wrap {
			padding: 24px 20px 48px;
		}
	}
</style>
