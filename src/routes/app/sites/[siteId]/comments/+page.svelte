<!--
  LIGHTFRAME — Modération des commentaires.
  Vue liste comme les demandes : le texte compte, une table le tronquerait. Les onglets sont
  des liens (?status=…) : chaque vue a son adresse et se recharge sans perdre le filtre.
-->
<script lang="ts">
	import { page } from '$app/state';
	import { enhance } from '$app/forms';
	import { AppTopbar } from '#lib/components/app/index.js';
	import { ui } from '#lib/stores/ui.svelte.js';
	import { Check, Mail, MessageSquare, RotateCcw, ShieldAlert, Trash2, CornerDownRight } from '#lib/components/icons.js';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/i18n.js';
	import type { CommentStatus } from '#lib/utils/comments.js';
	import type { PageData, SubmitFunction } from './$types';

	let { data }: { data: PageData } = $props();

	let siteId = $derived(page.params.siteId ?? '');
	let replying = $state<string | null>(null);
	let replyText = $state('');

	const tabs: Array<{ id: CommentStatus; label: () => string }> = [
		{ id: 'pending', label: m.cm_tab_pending },
		{ id: 'approved', label: m.cm_tab_approved },
		{ id: 'spam', label: m.cm_tab_spam },
		{ id: 'trash', label: m.cm_tab_trash }
	];

	let settingsHref = $derived(page.url.pathname.replace(/\/comments\/?$/, '/settings'));
	let total = $derived(data.counts[data.status]);
	let hasNext = $derived(data.page * data.pageSize < total);

	function tabHref(status: CommentStatus, pageNumber = 1): string {
		const params = new URLSearchParams({ status });
		if (pageNumber > 1) params.set('page', String(pageNumber));
		return `?${params}`;
	}

	const locale = getLocale();
	function formatDate(iso: string): string {
		const date = new Date(iso);
		if (Number.isNaN(date.getTime())) return iso;
		return new Intl.DateTimeFormat(locale, { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(date);
	}

	/** Une action refusée par le serveur s'affiche au lieu d'échouer en silence. */
	const report: SubmitFunction = () => async ({ result, update }) => {
		if (result.type === 'error') {
			ui.error(result.error instanceof Error ? result.error.message : m.cm_action_failed());
			return;
		}
		if (result.type === 'failure') {
			const message = result.data?.message;
			ui.error(typeof message === 'string' ? message : m.cm_action_failed());
			return;
		}
		if (result.type === 'success' && result.data && 'replied' in result.data) {
			replying = null;
			replyText = '';
			ui.success(m.cm_reply_sent());
		}
		await update();
	};

	const confirmDelete: SubmitFunction = (input) => {
		if (!confirm(m.cm_delete_confirm())) {
			input.cancel();
			return;
		}
		return report(input);
	};
</script>

<svelte:head>
	<title>{m.nav_comments()} — Lightframe</title>
</svelte:head>

<AppTopbar title={m.nav_comments()} description={m.cm_description()} {siteId} siteSlug={data.siteSlug} monoSite={data.monoSite} />

<div class="wrap">
	{#if !data.available}
		<p class="notice" role="status">{m.common_no_db()}</p>
	{:else if !data.enabled}
		<p class="notice notice-soft" role="status">
			{m.cm_disabled()}
			<a href={settingsHref}>{m.cm_open_settings()}</a>
		</p>
	{/if}

	<nav class="tabs" aria-label={m.cm_filter_label()}>
		{#each tabs as tab (tab.id)}
			<a class="tab" class:active={data.status === tab.id} aria-current={data.status === tab.id ? 'page' : undefined} href={tabHref(tab.id)}>
				{tab.label()}
				<span class="tab-count">{data.counts[tab.id]}</span>
			</a>
		{/each}
		{#if (data.status === 'spam' || data.status === 'trash') && total > 0}
			<form class="empty-form" method="POST" action="?/empty" use:enhance={confirmDelete}>
				<input type="hidden" name="status" value={data.status} />
				<button class="act act-danger" type="submit">
					<Trash2 size={14} />
					{data.status === 'spam' ? m.cm_empty_spam() : m.cm_empty_trash()}
				</button>
			</form>
		{/if}
	</nav>

	{#if data.comments.length === 0}
		<div class="empty">
			<MessageSquare size={26} />
			<p class="empty-title">{m.cm_empty_title()}</p>
			<p class="empty-text">{m.cm_empty_text()}</p>
		</div>
	{:else}
		<ul class="list">
			{#each data.comments as comment (comment.id)}
				<li class="card" class:pending={comment.status === 'pending'}>
					<div class="card-head">
						<div class="who">
							<p class="name">
								{comment.name}
								{#if comment.staff}<span class="badge badge-staff">{m.cm_staff()}</span>{/if}
							</p>
							<p class="when">{formatDate(comment.createdAt)}</p>
						</div>
						{#if comment.botCheck === 'unverified'}
							<span class="badge badge-unverified" title={m.cm_unverified_hint()}>{m.cm_unverified()}</span>
						{/if}
					</div>

					<p class="on">
						{#if comment.parentId}<CornerDownRight size={14} /> {m.cm_reply_in()}{:else}{m.cm_on_post()}{/if}
						{#if comment.postSlug}
							<a href={`/blog/${encodeURIComponent(comment.postSlug)}#comment-${comment.id}`} target="_blank" rel="noreferrer">{comment.postTitle}</a>
						{:else}
							<span>{m.cm_post_deleted()}</span>
						{/if}
					</p>

					<p class="message">{comment.content}</p>

					{#if comment.email}
						<div class="contacts">
							<a class="chip" href={`mailto:${comment.email}`}><Mail size={14} /> {comment.email}</a>
						</div>
					{/if}

					<div class="actions">
						{#if comment.status === 'pending'}
							<form method="POST" action="?/setStatus" use:enhance={report}>
								<input type="hidden" name="id" value={comment.id} />
								<input type="hidden" name="status" value="approved" />
								<button class="act act-primary" type="submit"><Check size={14} /> {m.cm_approve()}</button>
							</form>
						{/if}
						{#if comment.status === 'approved'}
							<form method="POST" action="?/setStatus" use:enhance={report}>
								<input type="hidden" name="id" value={comment.id} />
								<input type="hidden" name="status" value="pending" />
								<button class="act" type="submit">{m.cm_unapprove()}</button>
							</form>
						{/if}
						{#if comment.status === 'pending' || comment.status === 'approved'}
							<button class="act" type="button" onclick={() => ((replying = replying === comment.id ? null : comment.id), (replyText = ''))}>
								<CornerDownRight size={14} /> {m.cm_reply()}
							</button>
							<form method="POST" action="?/setStatus" use:enhance={report}>
								<input type="hidden" name="id" value={comment.id} />
								<input type="hidden" name="status" value="spam" />
								<button class="act act-muted" type="submit"><ShieldAlert size={14} /> {m.cm_spam()}</button>
							</form>
							<form method="POST" action="?/setStatus" use:enhance={report}>
								<input type="hidden" name="id" value={comment.id} />
								<input type="hidden" name="status" value="trash" />
								<button class="act act-muted" type="submit"><Trash2 size={14} /> {m.cm_trash()}</button>
							</form>
						{:else}
							<form method="POST" action="?/setStatus" use:enhance={report}>
								<input type="hidden" name="id" value={comment.id} />
								<input type="hidden" name="status" value="pending" />
								<button class="act" type="submit"><RotateCcw size={14} /> {comment.status === 'spam' ? m.cm_not_spam() : m.cm_restore()}</button>
							</form>
							<form method="POST" action="?/delete" use:enhance={confirmDelete}>
								<input type="hidden" name="id" value={comment.id} />
								<button class="act act-danger" type="submit"><Trash2 size={14} /> {m.cm_delete()}</button>
							</form>
						{/if}
					</div>

					{#if replying === comment.id}
						<form class="reply" method="POST" action="?/reply" use:enhance={report}>
							<input type="hidden" name="id" value={comment.id} />
							<label class="reply-label" for="reply-{comment.id}">{m.cm_reply_label({ name: comment.name })}</label>
							<textarea id="reply-{comment.id}" name="content" rows="4" maxlength="5000" required bind:value={replyText}></textarea>
							<p class="reply-help">{m.cm_reply_help()}</p>
							<div class="actions">
								<button class="act act-primary" type="submit" disabled={replyText.trim().length < 2}>{m.cm_reply_send()}</button>
								<button class="act" type="button" onclick={() => (replying = null)}>{m.common_cancel()}</button>
							</div>
						</form>
					{/if}
				</li>
			{/each}
		</ul>

		{#if data.page > 1 || hasNext}
			<nav class="pager" aria-label={m.cm_pages()}>
				{#if data.page > 1}<a class="act" href={tabHref(data.status, data.page - 1)}>{m.cm_previous()}</a>{/if}
				{#if hasNext}<a class="act" href={tabHref(data.status, data.page + 1)}>{m.cm_next()}</a>{/if}
			</nav>
		{/if}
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

	.notice-soft {
		border-color: var(--border, #e4e4e7);
		background: var(--surface-subtle, #fafafa);
		color: var(--text, #3f3f46);
	}

	.notice a {
		margin-left: 6px;
		color: var(--color-primary);
		font-weight: 600;
	}

	.tabs {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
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
		color: var(--text-secondary, #52525b);
		font: 500 13px/1 ui-sans-serif, system-ui, sans-serif;
		text-decoration: none;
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

	.empty-form {
		margin-left: auto;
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

	.card.pending {
		border-color: color-mix(in srgb, var(--color-primary) 35%, transparent);
	}

	.card-head {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: 16px;
		margin-bottom: 10px;
	}

	.name {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 8px;
		margin: 0;
		font-size: 16px;
		font-weight: 650;
		color: var(--text, #18181b);
	}

	.when {
		margin: 2px 0 0;
		font-size: 12.5px;
		color: var(--text-secondary, #a1a1aa);
	}

	.badge {
		flex-shrink: 0;
		padding: 4px 10px;
		border-radius: 999px;
		font-size: 11.5px;
		font-weight: 600;
	}

	.badge-staff {
		background: color-mix(in srgb, var(--color-primary) 12%, transparent);
		color: var(--color-primary-dark);
	}

	.badge-unverified {
		background: rgba(245, 158, 11, 0.14);
		color: #b45309;
	}

	.on {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 6px;
		margin: 0 0 12px;
		font-size: 13px;
		color: var(--text-secondary, #71717a);
	}

	.on a {
		color: var(--text, #18181b);
		font-weight: 600;
	}

	.message {
		margin: 0 0 16px;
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
		margin-bottom: 16px;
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
		text-decoration: none;
		cursor: pointer;
		transition: all 180ms ease;
	}

	.act:hover {
		background: var(--surface-subtle, #f4f4f5);
	}

	.act:disabled {
		opacity: 0.5;
		cursor: default;
	}

	.act-primary {
		border-color: var(--color-primary);
		background: var(--color-primary);
		color: var(--color-on-primary, #fff);
	}

	.act-primary:hover {
		background: var(--color-primary);
		filter: brightness(1.05);
	}

	.act-muted {
		color: var(--text-secondary, #71717a);
	}

	.act-danger {
		color: #b42318;
		border-color: rgba(180, 35, 24, 0.3);
	}

	.reply {
		display: flex;
		flex-direction: column;
		gap: 8px;
		margin-top: 16px;
		padding-top: 16px;
		border-top: 1px solid var(--border, #e4e4e7);
	}

	.reply-label {
		font-size: 13px;
		font-weight: 600;
	}

	.reply textarea {
		padding: 10px 12px;
		border: 1px solid var(--border, #e4e4e7);
		border-radius: 10px;
		background: var(--surface, #fff);
		color: var(--text, #18181b);
		font: inherit;
		font-size: 14px;
		resize: vertical;
	}

	.reply-help {
		margin: 0;
		font-size: 12.5px;
		color: var(--text-secondary, #71717a);
	}

	.pager {
		display: flex;
		justify-content: space-between;
		gap: 8px;
		margin-top: 24px;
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

		.empty-form {
			margin-left: 0;
		}
	}
</style>
