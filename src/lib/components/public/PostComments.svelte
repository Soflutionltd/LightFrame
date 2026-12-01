<!--
  LIGHTFRAME — Commentaires sous un article.
  Commentaires approuvés (réponses sous leur commentaire) et formulaire. Fonctionne sans
  JavaScript : POST vers l'action `?/comment` de la fiche ; `use:enhance` évite le rechargement.
  Le texte d'un commentaire est rendu comme du texte, jamais comme du HTML.
-->
<script lang="ts">
	import { enhance } from '$app/forms';
	import { page } from '$app/state';
	import type { Attachment } from 'svelte/attachments';
	import { loadTurnstile } from '#lib/utils/turnstile-client.js';
	import { publicText, siteLocale } from '#lib/content-i18n/public-text.js';
	import type { CommentInput, PostCommentsView, PublicComment } from '#lib/utils/comments.js';

	let { comments }: { comments: PostCommentsView } = $props();

	const locale = siteLocale();
	let lang = $derived(locale().lang);

	interface CommentResult {
		ok: boolean;
		errors?: Partial<Record<keyof CommentInput, string>>;
		values?: CommentInput;
		message?: string;
	}

	let result = $derived((page.form as { comment?: CommentResult } | null)?.comment ?? null);
	let sent = $derived(result?.ok === true);
	let errors = $derived(result?.errors ?? {});
	let values = $derived(result?.values ?? { name: '', email: '', content: '' });
	let submitting = $state(false);
	let replyTo = $state<PublicComment | null>(null);
	let formEl = $state<HTMLFormElement>();

	let siteKey = $derived((page.data as { turnstileSiteKey?: string | null }).turnstileSiteKey ?? null);
	let widgetId: string | undefined;

	function turnstileWidget(key: string): Attachment<HTMLDivElement> {
		return (el) => {
			let cancelled = false;
			loadTurnstile()
				.then((turnstile) => {
					if (cancelled) return;
					widgetId = turnstile.render(el, { sitekey: key, action: 'comment', theme: 'auto', size: 'flexible', appearance: 'interaction-only' });
				})
				.catch(() => {});
			return () => {
				cancelled = true;
				if (widgetId) window.turnstile?.remove(widgetId);
				widgetId = undefined;
			};
		};
	}

	function reply(comment: PublicComment) {
		replyTo = comment;
		formEl?.scrollIntoView({ behavior: 'smooth', block: 'start' });
		formEl?.querySelector<HTMLTextAreaElement>('textarea')?.focus({ preventScroll: true });
	}

	let heading = $derived(
		comments.count === 0
			? publicText(lang, 'comments')
			: comments.count === 1
				? publicText(lang, 'commentsOne')
				: publicText(lang, 'commentsCount', { n: comments.count })
	);
</script>

{#snippet item(comment: PublicComment, isReply: boolean)}
	<article class="lf-comment" class:reply={isReply} id="comment-{comment.id}">
		<header class="lf-comment-head">
			<span class="lf-comment-author">{comment.name}</span>
			{#if comment.staff}<span class="lf-comment-staff">{publicText(lang, 'commentStaff')}</span>{/if}
			<time datetime={comment.dateIso}>{comment.dateLabel}</time>
		</header>
		<p class="lf-comment-text">{comment.content}</p>
		{#if !isReply}
			<button type="button" class="lf-comment-reply" onclick={() => reply(comment)}>{publicText(lang, 'commentReply')}</button>
		{/if}
	</article>
{/snippet}

<section class="lf-comments" aria-labelledby="lf-comments-title">
	<h2 id="lf-comments-title" class="lf-comments-title">{heading}</h2>

	{#if comments.threads.length === 0}
		<p class="lf-comments-empty">{publicText(lang, 'commentsNone')}</p>
	{:else}
		<ol class="lf-comments-list">
			{#each comments.threads as thread (thread.id)}
				<li>
					{@render item(thread, false)}
					{#if thread.replies.length > 0}
						<ol class="lf-comments-replies">
							{#each thread.replies as replyItem (replyItem.id)}
								<li>{@render item(replyItem, true)}</li>
							{/each}
						</ol>
					{/if}
				</li>
			{/each}
		</ol>
	{/if}

	{#if sent}
		<p class="lf-comments-done" role="status">{publicText(lang, 'commentPending')}</p>
	{:else}
		<form
			bind:this={formEl}
			class="lf-comments-form"
			method="POST"
			action="?/comment"
			use:enhance={() => {
				submitting = true;
				return async ({ update }) => {
					await update({ reset: false });
					submitting = false;
					if (widgetId) window.turnstile?.reset(widgetId);
				};
			}}
		>
			<h3 class="lf-comments-form-title">{publicText(lang, 'commentLeave')}</h3>
			<p class="lf-comments-note">{publicText(lang, 'commentModeration')}</p>
			{#if result && result.ok === false && result.message}
				<p class="lf-comments-alert" role="alert">{result.message}</p>
			{/if}
			<input type="hidden" name="post_id" value={comments.postId} />
			{#if replyTo}
				<input type="hidden" name="parent_id" value={replyTo.id} />
				<p class="lf-comments-replying">
					{publicText(lang, 'commentReplyTo', { name: replyTo.name })}
					<button type="button" class="lf-comment-reply" onclick={() => (replyTo = null)}>{publicText(lang, 'commentCancelReply')}</button>
				</p>
			{/if}

			<!-- Piège à robots : invisible et hors tabulation, doit rester vide. -->
			<div class="lf-hp" aria-hidden="true">
				<label for="lf-comment-website">{publicText(lang, 'honeypot')}</label>
				<input id="lf-comment-website" name="website" type="text" tabindex="-1" autocomplete="off" />
			</div>

			<div class="lf-comments-row">
				<label class="lf-field">
					<span>{publicText(lang, 'commentName')}</span>
					<input name="name" type="text" required maxlength="80" autocomplete="name" value={values.name} aria-invalid={errors.name ? 'true' : undefined} />
					{#if errors.name}<span class="lf-field-error">{errors.name}</span>{/if}
				</label>
				<label class="lf-field">
					<span>{publicText(lang, 'commentEmail')}</span>
					<input name="email" type="email" required maxlength="200" autocomplete="email" value={values.email} aria-invalid={errors.email ? 'true' : undefined} />
					{#if errors.email}<span class="lf-field-error">{errors.email}</span>{/if}
				</label>
			</div>
			<label class="lf-field">
				<span>{publicText(lang, 'commentContent')}</span>
				<textarea name="content" rows="5" required maxlength="5000" aria-invalid={errors.content ? 'true' : undefined}>{values.content}</textarea>
				{#if errors.content}<span class="lf-field-error">{errors.content}</span>{/if}
			</label>
			{#if siteKey}
				<div class="lf-turnstile" {@attach turnstileWidget(siteKey)}></div>
			{/if}
			<button type="submit" class="lf-comments-submit" disabled={submitting}>
				{submitting ? publicText(lang, 'sending') : publicText(lang, 'commentSubmit')}
			</button>
		</form>
	{/if}
</section>

<style>
	.lf-comments {
		max-width: 760px;
		margin: 0 auto;
		padding: 48px 24px 72px;
		color: var(--site-text, inherit);
	}

	.lf-comments-title {
		margin: 0 0 1.5rem;
		font-size: 1.5rem;
		font-weight: 700;
		letter-spacing: -0.01em;
	}

	.lf-comments-empty,
	.lf-comments-note {
		margin: 0 0 1.5rem;
		font-size: 0.9375rem;
		color: var(--site-muted, #6b7280);
	}

	.lf-comments-list,
	.lf-comments-replies {
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.lf-comments-list > li {
		padding: 1.25rem 0;
		border-top: 1px solid color-mix(in srgb, currentColor 12%, transparent);
	}

	.lf-comments-replies {
		margin-top: 1rem;
		padding-left: 1.25rem;
		border-left: 2px solid color-mix(in srgb, currentColor 12%, transparent);
	}

	.lf-comments-replies > li + li {
		margin-top: 1rem;
	}

	.lf-comment-head {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: 0.25rem 0.625rem;
		margin-bottom: 0.375rem;
	}

	.lf-comment-author {
		font-weight: 600;
	}

	.lf-comment-staff {
		padding: 0.125rem 0.5rem;
		border-radius: 999px;
		background: color-mix(in srgb, currentColor 8%, transparent);
		font-size: 0.75rem;
		font-weight: 600;
	}

	.lf-comment-head time {
		font-size: 0.8125rem;
		color: var(--site-muted, #6b7280);
	}

	.lf-comment-text {
		margin: 0;
		font-size: 1rem;
		line-height: 1.65;
		white-space: pre-line;
		overflow-wrap: anywhere;
	}

	.lf-comment-reply {
		margin-top: 0.5rem;
		padding: 0;
		border: 0;
		background: none;
		color: inherit;
		font: inherit;
		font-size: 0.875rem;
		font-weight: 600;
		text-decoration: underline;
		text-underline-offset: 0.2em;
		cursor: pointer;
	}

	.lf-comments-form {
		display: flex;
		flex-direction: column;
		gap: 1rem;
		margin-top: 2.5rem;
		padding-top: 2rem;
		border-top: 1px solid color-mix(in srgb, currentColor 12%, transparent);
	}

	.lf-comments-form-title {
		margin: 0;
		font-size: 1.25rem;
		font-weight: 700;
	}

	.lf-comments-form .lf-comments-note {
		margin: -0.5rem 0 0;
	}

	.lf-comments-row {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(14rem, 1fr));
		gap: 1rem;
	}

	.lf-field {
		display: flex;
		flex-direction: column;
		gap: 0.375rem;
		font-size: 0.875rem;
		font-weight: 600;
	}

	.lf-field input,
	.lf-field textarea {
		min-height: 2.75rem;
		padding: 0.625rem 0.875rem;
		border: 1px solid color-mix(in srgb, currentColor 22%, transparent);
		border-radius: var(--site-radius, 10px);
		background: transparent;
		color: inherit;
		font: inherit;
		font-size: 1rem;
		font-weight: 400;
	}

	.lf-field textarea {
		resize: vertical;
	}

	.lf-field input:focus-visible,
	.lf-field textarea:focus-visible,
	.lf-comments-submit:focus-visible,
	.lf-comment-reply:focus-visible {
		outline: 2px solid currentColor;
		outline-offset: 2px;
	}

	.lf-field-error,
	.lf-comments-alert {
		font-size: 0.8125rem;
		font-weight: 500;
		color: #b91c1c;
	}

	.lf-comments-alert {
		margin: 0;
	}

	.lf-comments-replying {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: 0.75rem;
		margin: 0;
		font-size: 0.9375rem;
	}

	.lf-comments-replying .lf-comment-reply {
		margin: 0;
	}

	.lf-comments-submit {
		align-self: flex-start;
		min-height: 2.75rem;
		padding: 0.625rem 1.25rem;
		border: 0;
		border-radius: var(--site-radius, 10px);
		background: var(--site-primary, #111827);
		color: var(--site-bg, #ffffff);
		font: inherit;
		font-size: 0.9375rem;
		font-weight: 600;
		cursor: pointer;
	}

	.lf-comments-submit:disabled {
		opacity: 0.6;
		cursor: default;
	}

	.lf-comments-done {
		margin: 2rem 0 0;
		padding: 1rem 1.25rem;
		border-radius: var(--site-radius, 10px);
		background: color-mix(in srgb, currentColor 6%, transparent);
	}

	.lf-hp {
		position: absolute;
		left: -10000px;
		width: 1px;
		height: 1px;
		overflow: hidden;
	}

	.lf-turnstile:empty {
		display: none;
	}
</style>
