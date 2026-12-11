<!--
  LIGHTFRAME — Commentaires laissés depuis l'aperçu.

  Chargé seulement en aperçu, pour un membre du site, hors du cadre du constructeur. Une pastille
  donne le nombre de fils ouverts ; le panneau les liste, on y répond et on les règle. « Commenter
  un élément » fait choisir un bloc d'un clic sur la page. Les blocs qui portent un fil ouvert
  sont repérés. Les fils réglés et l'effacement restent dans le constructeur.
-->
<script lang="ts">
	import { tick, untrack } from 'svelte';
	import ChatCircle from 'phosphor-svelte/lib/ChatCircleIcon';
	import Check from 'phosphor-svelte/lib/CheckIcon';
	import Close from 'phosphor-svelte/lib/XIcon';
	import type { Block } from '#lib/types/index.js';
	import { previewCommentsText, type PreviewCommentsTextKey } from '#lib/content-i18n/preview-comments-text.js';
	import {
		activeMentionAt,
		filterMentionableMembers,
		insertMention,
		splitCommentMentions,
		type ActiveMention,
		type MentionableMember
	} from '#lib/utils/comment-mentions.js';

	interface Comment {
		id: string;
		authorName: string;
		authorKind: 'member' | 'assistant' | 'reviewer';
		body: string;
		createdAt: string;
	}

	interface Thread extends Comment {
		blockId: string | null;
		resolvedAt: string | null;
		replies: Comment[];
	}

	interface Box {
		top: number;
		left: number;
		width: number;
		height: number;
	}

	let {
		pageId,
		blocks,
		lang,
		version,
		canResolve = true,
		guest = false,
		previewToken = null
	}: {
		pageId: string;
		/** Blocs affichés : un fil dont le bloc n'y est plus le dit. */
		blocks: Block[];
		lang: string;
		/** Avance quand la salle de la page annonce un changement : la liste est relue. */
		version: number;
		/** Seuls les membres connectés peuvent marquer un fil comme réglé. */
		canResolve?: boolean;
		/** Relecteur externe via lien d'aperçu : demande son nom et masque la résolution. */
		guest?: boolean;
		/** Jeton signé transmis dans l'URL quand l'aperçu tourne sans cookie tiers. */
		previewToken?: string | null;
	} = $props();

	const MAX_LENGTH = 2000;
	const REVIEWER_NAME_KEY = 'lf-reviewer-name';
	/** Place gardée au repère pour qu'il reste visible quand le haut du bloc a défilé. */
	const MARKER_SIZE = 30;

	const text = (key: PreviewCommentsTextKey, values?: Record<string, string | number>) =>
		previewCommentsText(lang, key, values);
	let dateFormat = $derived(new Intl.DateTimeFormat(lang, { dateStyle: 'medium', timeStyle: 'short' }));

	let threads = $state<Thread[]>([]);
	let members = $state<MentionableMember[]>([]);
	let reviewerName = $state('');
	let loadError = $state('');
	let actionError = $state('');
	let panelOpen = $state(false);
	let picking = $state(false);
	/** Cible de la remarque en cours : un bloc, ou la page entière (null). */
	let targetBlockId = $state<string | null>(null);
	let draft = $state('');
	let replies = $state<Record<string, string>>({});
	let busy = $state<string | null>(null);
	let focusedThreadId = $state<string | null>(null);
	let hoveredBlockId = $state<string | null>(null);
	let hoveredBox = $state<Box | null>(null);
	let targetBox = $state<Box | null>(null);
	let markers = $state<Array<{ blockId: string; count: number; box: Box }>>([]);
	let draftField = $state<HTMLTextAreaElement | null>(null);

	let mentionTarget = $state<string | null>(null);
	let activeMention = $state<ActiveMention | null>(null);
	let mentionIndex = $state(0);
	let mentionSuggestions = $derived(
		!guest && activeMention && members.length > 0 ? filterMentionableMembers(members, activeMention.query) : []
	);

	$effect(() => {
		if (!guest) return;
		try {
			const stored = localStorage.getItem(REVIEWER_NAME_KEY);
			if (stored && !reviewerName) reviewerName = stored;
		} catch {
			// Stockage indisponible (navigation privée stricte) : le champ reste utilisable.
		}
	});

	function rememberReviewerName(value: string) {
		reviewerName = value;
		try {
			if (value.trim()) localStorage.setItem(REVIEWER_NAME_KEY, value.trim());
		} catch {
			// Ignoré.
		}
	}

	function authHeaders(extra?: Record<string, string>): Record<string, string> {
		const headers: Record<string, string> = { ...extra };
		if (previewToken) headers['x-lf-preview-token'] = previewToken;
		return headers;
	}

	function updateMention(target: string, element: HTMLTextAreaElement) {
		if (guest || members.length === 0) return;
		const cursor = element.selectionStart ?? element.value.length;
		const found = activeMentionAt(element.value, cursor);
		if (found) {
			mentionTarget = target;
			activeMention = found;
			mentionIndex = 0;
		} else if (mentionTarget === target) {
			closeMention();
		}
	}

	function closeMention() {
		mentionTarget = null;
		activeMention = null;
		mentionIndex = 0;
	}

	async function applyMention(target: string, member: MentionableMember, element: HTMLTextAreaElement | null) {
		if (!activeMention) return;
		const current = target === 'new' ? draft : (replies[target.slice(6)] ?? '');
		const next = insertMention(current, activeMention, member.handle);
		if (target === 'new') draft = next.value;
		else replies[target.slice(6)] = next.value;
		closeMention();
		await tick();
		if (element) {
			element.focus();
			element.setSelectionRange(next.cursor, next.cursor);
		}
	}

	function onMentionKeydown(event: KeyboardEvent, target: string) {
		if (mentionTarget !== target || mentionSuggestions.length === 0) return;
		if (event.key === 'ArrowDown') {
			event.preventDefault();
			mentionIndex = (mentionIndex + 1) % mentionSuggestions.length;
		} else if (event.key === 'ArrowUp') {
			event.preventDefault();
			mentionIndex = (mentionIndex - 1 + mentionSuggestions.length) % mentionSuggestions.length;
		} else if (event.key === 'Enter' || event.key === 'Tab') {
			event.preventDefault();
			const chosen = mentionSuggestions[mentionIndex] ?? mentionSuggestions[0];
			if (chosen) void applyMention(target, chosen, event.currentTarget as HTMLTextAreaElement);
		} else if (event.key === 'Escape') {
			event.preventDefault();
			event.stopPropagation();
			closeMention();
		}
	}

	let openThreads = $derived(threads.filter((thread) => thread.resolvedAt === null));
	let openByBlock = $derived.by(() => {
		const counts = new Map<string, number>();
		for (const thread of openThreads) {
			if (thread.blockId) counts.set(thread.blockId, (counts.get(thread.blockId) ?? 0) + 1);
		}
		return counts;
	});

	function hasBlock(list: Block[], id: string): boolean {
		return list.some((block) => block.id === id || (block.children?.length ? hasBlock(block.children, id) : false));
	}

	function anchorOf(id: string): HTMLElement | null {
		return document.querySelector<HTMLElement>(`[data-lf-block="${CSS.escape(id)}"]`);
	}

	/** Boîte d'un bloc : l'enveloppe n'a pas de boîte, on mesure son contenu. */
	function measure(id: string): Box | null {
		const anchor = anchorOf(id);
		if (!anchor) return null;
		const range = document.createRange();
		range.selectNodeContents(anchor);
		const rect = range.getBoundingClientRect();
		if (rect.width === 0 && rect.height === 0) return null;
		return { top: rect.top, left: rect.left, width: rect.width, height: rect.height };
	}

	const sameBox = (a: Box | null, b: Box | null) =>
		a === b || (a !== null && b !== null && a.top === b.top && a.left === b.left && a.width === b.width && a.height === b.height);

	function isOwnUi(target: EventTarget | null): boolean {
		return target instanceof Element && Boolean(target.closest('.lfpc-ui'));
	}

	async function messageOf(response: Response, fallback: string): Promise<string> {
		const body = (await response.json().catch(() => null)) as { message?: string } | null;
		return body?.message ?? fallback;
	}

	/** Deux lectures peuvent se croiser : seule la dernière lancée est gardée. */
	let lastLoad = 0;

	async function load(id: string) {
		const run = ++lastLoad;
		try {
			const response = await fetch(`/api/pages/${encodeURIComponent(id)}/comments`, {
				headers: authHeaders()
			});
			if (!response.ok) throw new Error(await messageOf(response, text('unavailable')));
			const body = (await response.json()) as { threads: Thread[]; members?: MentionableMember[] };
			if (id !== pageId || run !== lastLoad) return;
			threads = body.threads;
			if (Array.isArray(body.members)) members = body.members;
			loadError = '';
		} catch (err) {
			if (id !== pageId || run !== lastLoad) return;
			loadError = err instanceof Error ? err.message : text('unavailable');
		}
	}

	$effect(() => {
		void version;
		const id = pageId;
		untrack(() => void load(id));
	});

	/** Envoie une écriture puis relit la liste : sans salle, rien d'autre ne l'annoncerait. */
	async function act(key: string, path: string, init: RequestInit): Promise<boolean> {
		if (busy) return false;
		busy = key;
		actionError = '';
		try {
			const response = await fetch(`/api/pages/${encodeURIComponent(pageId)}/comments${path}`, {
				...init,
				headers: authHeaders({ 'content-type': 'application/json' })
			});
			if (!response.ok) {
				actionError = await messageOf(response, text('failed'));
				return false;
			}
			await load(pageId);
			return true;
		} catch {
			actionError = text('failed');
			return false;
		} finally {
			busy = null;
		}
	}

	let canSubmitIdentity = $derived(!guest || reviewerName.trim().length > 0);

	async function sendNew(event: SubmitEvent) {
		event.preventDefault();
		if (!draft.trim() || !canSubmitIdentity) return;
		const payload = guest
			? { body: draft, block_id: targetBlockId, author_name: reviewerName.trim() }
			: { body: draft, block_id: targetBlockId };
		const sent = await act('new', '', { method: 'POST', body: JSON.stringify(payload) });
		if (sent) {
			draft = '';
			targetBlockId = null;
		}
	}

	async function sendReply(event: SubmitEvent, threadId: string) {
		event.preventDefault();
		const reply = replies[threadId] ?? '';
		if (!reply.trim() || !canSubmitIdentity) return;
		const payload = guest
			? { body: reply, thread_id: threadId, author_name: reviewerName.trim() }
			: { body: reply, thread_id: threadId };
		const sent = await act(`reply:${threadId}`, '', { method: 'POST', body: JSON.stringify(payload) });
		if (sent) replies[threadId] = '';
	}

	const resolve = (threadId: string) =>
		act(`state:${threadId}`, `/${encodeURIComponent(threadId)}`, { method: 'PATCH', body: JSON.stringify({ resolved: true }) });

	function showBlock(blockId: string) {
		const box = measure(blockId);
		if (!box) return;
		const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
		window.scrollTo({ top: window.scrollY + box.top - 96, behavior: reducedMotion ? 'auto' : 'smooth' });
	}

	async function openThreadsOf(blockId: string) {
		panelOpen = true;
		focusedThreadId = openThreads.find((thread) => thread.blockId === blockId)?.id ?? null;
		await tick();
		if (focusedThreadId) document.getElementById(`lfpc-thread-${focusedThreadId}`)?.scrollIntoView({ block: 'nearest' });
	}

	function startPicking() {
		picking = true;
		panelOpen = false;
	}

	function stopPicking() {
		picking = false;
		hoveredBlockId = null;
		panelOpen = true;
	}

	// Choix d'un bloc : le clic ne suit ni lien ni bouton de la page tant qu'on choisit.
	$effect(() => {
		if (!picking) return;
		const blockIdAt = (target: EventTarget | null) =>
			(target instanceof Element ? target.closest<HTMLElement>('[data-lf-block]') : null)?.dataset.lfBlock ?? null;

		function onMove(event: MouseEvent) {
			hoveredBlockId = isOwnUi(event.target) ? null : blockIdAt(event.target);
		}
		async function onClick(event: MouseEvent) {
			if (isOwnUi(event.target)) return;
			event.preventDefault();
			event.stopPropagation();
			const blockId = blockIdAt(event.target);
			if (!blockId) return;
			targetBlockId = blockId;
			stopPicking();
			await tick();
			draftField?.focus();
		}
		function onKey(event: KeyboardEvent) {
			if (event.key !== 'Escape') return;
			// L'écouteur du panneau, posé dès sa réouverture, ne doit pas recevoir ce même Échap.
			event.stopPropagation();
			stopPicking();
		}
		document.documentElement.classList.add('lfpc-picking');
		document.addEventListener('mousemove', onMove, true);
		document.addEventListener('click', onClick, true);
		document.addEventListener('keydown', onKey, true);
		return () => {
			document.documentElement.classList.remove('lfpc-picking');
			document.removeEventListener('mousemove', onMove, true);
			document.removeEventListener('click', onClick, true);
			document.removeEventListener('keydown', onKey, true);
		};
	});

	// Mesure continue : repères et contours suivent le défilement et les changements de contenu.
	$effect(() => {
		const counts = openByBlock;
		const hovered = hoveredBlockId;
		const target = panelOpen ? targetBlockId : null;
		if (counts.size === 0 && !hovered && !target) {
			markers = [];
			hoveredBox = targetBox = null;
			return;
		}
		let frame = 0;
		const measureAll = () => {
			const next: typeof markers = [];
			for (const [blockId, count] of counts) {
				const box = measure(blockId);
				if (box) next.push({ blockId, count, box });
			}
			const current = untrack(() => markers);
			const unchanged =
				next.length === current.length &&
				next.every((marker, index) => marker.blockId === current[index].blockId && marker.count === current[index].count && sameBox(marker.box, current[index].box));
			if (!unchanged) markers = next;
			const nextHovered = hovered ? measure(hovered) : null;
			if (!sameBox(nextHovered, untrack(() => hoveredBox))) hoveredBox = nextHovered;
			const nextTarget = target ? measure(target) : null;
			if (!sameBox(nextTarget, untrack(() => targetBox))) targetBox = nextTarget;
			frame = requestAnimationFrame(measureAll);
		};
		measureAll();
		return () => cancelAnimationFrame(frame);
	});

	// Le bloc visé a été retiré du brouillon pendant la saisie : la remarque vise la page.
	$effect(() => {
		if (targetBlockId && !hasBlock(blocks, targetBlockId)) targetBlockId = null;
	});

	// La liste est relue au retour sur l'onglet : sans salle, rien n'annonce les changements.
	$effect(() => {
		const id = pageId;
		function onVisible() {
			if (document.visibilityState === 'visible') void load(id);
		}
		document.addEventListener('visibilitychange', onVisible);
		return () => document.removeEventListener('visibilitychange', onVisible);
	});

	// Échap ferme le panneau, sauf pendant le choix d'un bloc, qui a sa propre sortie.
	$effect(() => {
		if (!panelOpen) return;
		function onKey(event: KeyboardEvent) {
			if (event.key === 'Escape') panelOpen = false;
		}
		document.addEventListener('keydown', onKey);
		return () => document.removeEventListener('keydown', onKey);
	});
</script>

{#snippet outline(box: Box, kind: 'hover' | 'target')}
	<div
		class="lfpc-ui lfpc-outline"
		class:lfpc-outline-target={kind === 'target'}
		style:top="{box.top}px"
		style:left="{box.left}px"
		style:width="{box.width}px"
		style:height="{box.height}px"
		aria-hidden="true"
	></div>
{/snippet}

{#snippet mentionMenu(target: string, fieldId: string)}
	{#if mentionTarget === target && mentionSuggestions.length > 0}
		<ul class="lfpc-mention-menu" role="listbox" aria-label={text('mentionSuggestions')}>
			{#each mentionSuggestions as member, index (member.id)}
				<li>
					<button
						type="button"
						class="lfpc-mention-opt"
						class:lfpc-mention-selected={index === mentionIndex}
						role="option"
						aria-selected={index === mentionIndex}
						onmousedown={(event) => {
							event.preventDefault();
							void applyMention(target, member, document.getElementById(fieldId) as HTMLTextAreaElement | null);
						}}
					>
						<span>{member.name}</span>
						<span class="lfpc-mention-handle">@{member.handle}</span>
					</button>
				</li>
			{/each}
		</ul>
	{/if}
{/snippet}

{#snippet message(comment: Comment)}
	<div class="lfpc-message">
		<div class="lfpc-meta">
			<span class="lfpc-author">{comment.authorName}</span>
			{#if comment.authorKind === 'assistant'}<span class="lfpc-tag">{text('assistant')}</span>{/if}
			{#if comment.authorKind === 'reviewer'}<span class="lfpc-tag">{text('reviewer')}</span>{/if}
			<time datetime={comment.createdAt}>{dateFormat.format(new Date(comment.createdAt))}</time>
		</div>
		<p class="lfpc-body">
			{#each splitCommentMentions(comment.body) as segment, idx (idx)}
				{#if segment.isMention}<span class="lfpc-mention">{segment.text}</span>{:else}{segment.text}{/if}
			{/each}
		</p>
	</div>
{/snippet}

{#if picking && hoveredBox}{@render outline(hoveredBox, 'hover')}{/if}
{#if targetBox}{@render outline(targetBox, 'target')}{/if}

{#each markers as marker (marker.blockId)}
	{#if !picking && marker.box.top + marker.box.height > MARKER_SIZE + 16}
		<button
			type="button"
			class="lfpc-ui lfpc-marker"
			style:top="{Math.max(marker.box.top + 8, 8)}px"
			style:left="{marker.box.left + marker.box.width - MARKER_SIZE - 8}px"
			aria-label={text('openCount', { count: marker.count })}
			onclick={() => openThreadsOf(marker.blockId)}
		>
			{marker.count}
		</button>
	{/if}
{/each}

{#if picking}
	<div class="lfpc-ui lfpc-hint" role="status">
		<span>{text('pickHint')}</span>
		<button type="button" onclick={stopPicking}>{text('cancel')}</button>
	</div>
{/if}

{#if !panelOpen && !picking}
	<button type="button" class="lfpc-ui lfpc-pill" aria-label={text('openCount', { count: openThreads.length })} onclick={() => (panelOpen = true)}>
		<ChatCircle size={18} />
		<span>{text('title')}</span>
		{#if openThreads.length > 0}<span class="lfpc-count">{openThreads.length}</span>{/if}
	</button>
{/if}

{#if panelOpen}
	<aside class="lfpc-ui lfpc-panel" aria-label={text('title')}>
		<header class="lfpc-head">
			<h2>{text('title')}{#if openThreads.length > 0}<span class="lfpc-count">{openThreads.length}</span>{/if}</h2>
			<button type="button" class="lfpc-icon" aria-label={text('close')} title={text('close')} onclick={() => (panelOpen = false)}>
				<Close size={16} />
			</button>
		</header>

		<form class="lfpc-new" onsubmit={sendNew}>
			<div class="lfpc-target">
				<span>{targetBlockId ? text('onBlock') : text('onPage')}</span>
				{#if targetBlockId}
					<button type="button" class="lfpc-link" onclick={() => (targetBlockId = null)}>{text('onPage')}</button>
				{/if}
				<button type="button" class="lfpc-link" onclick={startPicking}>{text('pick')}</button>
			</div>
			{#if guest}
				<label class="lfpc-sr" for="lfpc-reviewer-name">{text('reviewerName')}</label>
				<input
					id="lfpc-reviewer-name"
					type="text"
					class="lfpc-name-input"
					maxlength="80"
					placeholder={text('reviewerNamePlaceholder')}
					value={reviewerName}
					oninput={(event) => rememberReviewerName(event.currentTarget.value)}
				/>
			{/if}
			<label class="lfpc-sr" for="lfpc-draft">{text('placeholder')}</label>
			<div class="lfpc-field-wrap">
				<textarea
					id="lfpc-draft"
					rows="3"
					maxlength={MAX_LENGTH}
					placeholder={text('placeholder')}
					bind:value={draft}
					bind:this={draftField}
					oninput={(event) => updateMention('new', event.currentTarget)}
					onclick={(event) => updateMention('new', event.currentTarget)}
					onkeydown={(event) => onMentionKeydown(event, 'new')}
					onblur={() => { if (mentionTarget === 'new') closeMention(); }}
				></textarea>
				{@render mentionMenu('new', 'lfpc-draft')}
			</div>
			<button type="submit" class="lfpc-send" disabled={busy !== null || !draft.trim() || !canSubmitIdentity}>{text('send')}</button>
		</form>

		{#if actionError}<p class="lfpc-error" role="alert">{actionError}</p>{/if}
		{#if loadError}<p class="lfpc-error" role="alert">{loadError}</p>{/if}

		{#if openThreads.length === 0 && !loadError}
			<p class="lfpc-empty">{text('none')}</p>
		{:else}
			<ul class="lfpc-threads">
				{#each openThreads as thread (thread.id)}
					<li id="lfpc-thread-{thread.id}" class="lfpc-thread" class:lfpc-thread-current={thread.id === focusedThreadId}>
						<div class="lfpc-thread-head">
							{#if thread.blockId === null}
								<span class="lfpc-where">{text('onPage')}</span>
							{:else if hasBlock(blocks, thread.blockId)}
								<button type="button" class="lfpc-link" onclick={() => thread.blockId && showBlock(thread.blockId)}>{text('show')}</button>
							{:else}
								<span class="lfpc-where">{text('gone')}</span>
							{/if}
							{#if canResolve}
								<button
									type="button"
									class="lfpc-icon"
									aria-label={text('resolve')}
									title={text('resolve')}
									disabled={busy !== null}
									onclick={() => resolve(thread.id)}
								>
									<Check size={15} />
								</button>
							{/if}
						</div>
						{@render message(thread)}
						{#each thread.replies as reply (reply.id)}
							<div class="lfpc-reply">{@render message(reply)}</div>
						{/each}
						<form class="lfpc-reply-form" onsubmit={(event) => sendReply(event, thread.id)}>
							<label class="lfpc-sr" for="lfpc-reply-{thread.id}">{text('reply')}</label>
							<div class="lfpc-field-wrap">
								<textarea
									id="lfpc-reply-{thread.id}"
									rows="1"
									maxlength={MAX_LENGTH}
									placeholder={text('reply')}
									bind:value={replies[thread.id]}
									oninput={(event) => updateMention(`reply:${thread.id}`, event.currentTarget)}
									onclick={(event) => updateMention(`reply:${thread.id}`, event.currentTarget)}
									onkeydown={(event) => onMentionKeydown(event, `reply:${thread.id}`)}
									onblur={() => { if (mentionTarget === `reply:${thread.id}`) closeMention(); }}
								></textarea>
								{@render mentionMenu(`reply:${thread.id}`, `lfpc-reply-${thread.id}`)}
							</div>
							<button type="submit" class="lfpc-send" disabled={busy !== null || !(replies[thread.id] ?? '').trim() || !canSubmitIdentity}>{text('reply')}</button>
						</form>
					</li>
				{/each}
			</ul>
		{/if}
	</aside>
{/if}

<style>
	/* Couleurs propres au panneau : il ne suit ni le thème du site ni celui de l'administration. */
	.lfpc-ui {
		font: 400 13px/1.45 ui-sans-serif, system-ui, sans-serif;
		color: #f4f1ea;
		box-sizing: border-box;
	}
	.lfpc-ui :global(*) {
		box-sizing: border-box;
	}
	.lfpc-name-input {
		width: 100%;
		padding: 7px 10px;
		border: 1px solid rgba(255, 255, 255, 0.16);
		border-radius: 8px;
		background: rgba(255, 255, 255, 0.06);
		color: #f4f1ea;
		font: inherit;
		font-size: 12px;
	}
	.lfpc-name-input::placeholder {
		color: rgba(244, 241, 234, 0.52);
	}
	.lfpc-field-wrap {
		position: relative;
		width: 100%;
		flex: 1;
	}
	.lfpc-mention {
		padding: 0 4px;
		border-radius: 4px;
		background: rgba(255, 90, 31, 0.22);
		color: #ffb194;
		font-weight: 600;
	}
	.lfpc-mention-menu {
		position: absolute;
		left: 0;
		right: 0;
		top: calc(100% + 4px);
		z-index: 30;
		list-style: none;
		margin: 0;
		padding: 4px;
		border: 1px solid rgba(255, 255, 255, 0.14);
		border-radius: 8px;
		background: #1b1a18;
		box-shadow: 0 12px 28px rgba(0, 0, 0, 0.45);
		display: flex;
		flex-direction: column;
		gap: 2px;
	}
	.lfpc-mention-opt {
		width: 100%;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
		padding: 6px 8px;
		border: 0;
		border-radius: 6px;
		background: transparent;
		color: #f4f1ea;
		font: inherit;
		font-size: 12px;
		text-align: left;
		cursor: pointer;
	}
	.lfpc-mention-opt:hover,
	.lfpc-mention-selected {
		background: rgba(255, 255, 255, 0.1);
	}
	.lfpc-mention-handle {
		font-size: 11px;
		color: rgba(244, 241, 234, 0.6);
	}
	:global(html.lfpc-picking),
	:global(html.lfpc-picking *) {
		cursor: crosshair !important;
	}

	.lfpc-outline {
		position: fixed;
		z-index: 940;
		pointer-events: none;
		border: 2px solid #ff5a1f;
		border-radius: 4px;
		background: rgba(255, 90, 31, 0.08);
	}
	.lfpc-outline-target {
		border-style: dashed;
		background: none;
	}

	.lfpc-marker {
		position: fixed;
		z-index: 945;
		width: 30px;
		height: 30px;
		padding: 0;
		border: 2px solid #fff;
		border-radius: 50% 50% 50% 4px;
		background: #ff5a1f;
		color: #fff;
		font-weight: 700;
		font-size: 13px;
		line-height: 1;
		cursor: pointer;
		box-shadow: 0 4px 14px rgba(0, 0, 0, 0.3);
	}

	.lfpc-pill,
	.lfpc-hint {
		position: fixed;
		z-index: 950;
		display: inline-flex;
		align-items: center;
		gap: 8px;
		background: rgba(17, 17, 16, 0.92);
		border: 1px solid rgba(255, 255, 255, 0.1);
		border-radius: 999px;
		backdrop-filter: blur(16px);
		box-shadow:
			0 1px 2px rgba(0, 0, 0, 0.1),
			0 8px 28px rgba(0, 0, 0, 0.22);
		font-weight: 500;
		line-height: 1;
	}
	.lfpc-pill {
		right: 20px;
		bottom: 76px;
		min-height: 44px;
		padding: 0 16px;
		cursor: pointer;
	}
	.lfpc-hint {
		left: 50%;
		top: 20px;
		transform: translateX(-50%);
		max-width: calc(100vw - 32px);
		padding: 8px 8px 8px 16px;
	}
	.lfpc-hint button {
		padding: 8px 12px;
		border: 0;
		border-radius: 999px;
		background: rgba(244, 241, 234, 0.14);
		color: inherit;
		font: inherit;
		cursor: pointer;
	}
	.lfpc-count {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		min-width: 20px;
		height: 20px;
		margin-left: 6px;
		padding: 0 6px;
		border-radius: 999px;
		background: #ff5a1f;
		color: #fff;
		font-size: 12px;
		font-weight: 700;
		line-height: 1;
	}
	.lfpc-pill .lfpc-count {
		margin-left: 0;
	}

	.lfpc-panel {
		position: fixed;
		z-index: 960;
		top: 16px;
		right: 16px;
		max-height: calc(100vh - 32px);
		max-height: calc(100dvh - 32px);
		width: min(360px, calc(100vw - 32px));
		display: flex;
		flex-direction: column;
		gap: 12px;
		padding: 16px;
		overflow-y: auto;
		background: rgba(17, 17, 16, 0.96);
		border: 1px solid rgba(255, 255, 255, 0.1);
		border-radius: 16px;
		backdrop-filter: blur(16px);
		box-shadow: 0 16px 48px rgba(0, 0, 0, 0.35);
	}
	.lfpc-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
	}
	.lfpc-head h2 {
		margin: 0;
		font: 600 15px/1.2 ui-sans-serif, system-ui, sans-serif;
		color: inherit;
	}
	.lfpc-icon {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		position: relative;
		width: 32px;
		height: 32px;
		padding: 0;
		border: 0;
		border-radius: 8px;
		background: rgba(244, 241, 234, 0.1);
		color: inherit;
		cursor: pointer;
	}
	/* Zone de toucher de 44 px autour d'un bouton dessiné en 32 px. */
	.lfpc-icon::after {
		content: '';
		position: absolute;
		inset: -6px;
	}
	.lfpc-icon:disabled,
	.lfpc-send:disabled {
		opacity: 0.45;
		cursor: default;
	}

	.lfpc-new,
	.lfpc-reply-form {
		display: flex;
		flex-direction: column;
		gap: 8px;
	}
	.lfpc-target,
	.lfpc-thread-head {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: 4px 12px;
		color: rgba(244, 241, 234, 0.7);
		font-size: 12px;
	}
	.lfpc-thread-head {
		justify-content: space-between;
	}
	.lfpc-link {
		padding: 0;
		border: 0;
		background: none;
		color: #ffb08f;
		font: inherit;
		text-decoration: underline;
		text-underline-offset: 2px;
		cursor: pointer;
	}
	.lfpc-panel textarea {
		width: 100%;
		padding: 8px 10px;
		border: 1px solid rgba(255, 255, 255, 0.16);
		border-radius: 8px;
		background: rgba(255, 255, 255, 0.06);
		color: inherit;
		font: inherit;
		resize: vertical;
	}
	.lfpc-panel textarea::placeholder {
		color: rgba(244, 241, 234, 0.5);
	}
	.lfpc-send {
		align-self: flex-end;
		padding: 8px 14px;
		border: 0;
		border-radius: 8px;
		background: #f4f1ea;
		color: #111110;
		font: 600 13px/1 ui-sans-serif, system-ui, sans-serif;
		cursor: pointer;
	}

	.lfpc-threads {
		display: flex;
		flex-direction: column;
		gap: 10px;
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.lfpc-thread {
		display: flex;
		flex-direction: column;
		gap: 8px;
		padding: 12px;
		border: 1px solid rgba(255, 255, 255, 0.1);
		border-radius: 12px;
		background: rgba(255, 255, 255, 0.04);
	}
	.lfpc-thread-current {
		border-color: #ff5a1f;
	}
	.lfpc-reply {
		padding-left: 10px;
		border-left: 2px solid rgba(255, 255, 255, 0.14);
	}
	.lfpc-meta {
		display: flex;
		align-items: baseline;
		flex-wrap: wrap;
		gap: 2px 8px;
		font-size: 12px;
		color: rgba(244, 241, 234, 0.6);
	}
	.lfpc-author {
		font-weight: 600;
		color: #f4f1ea;
	}
	.lfpc-tag {
		padding: 1px 6px;
		border-radius: 999px;
		background: rgba(255, 90, 31, 0.22);
		color: #ffb08f;
		font-size: 11px;
	}
	.lfpc-body {
		margin: 2px 0 0;
		color: inherit;
		white-space: pre-wrap;
		overflow-wrap: anywhere;
	}
	.lfpc-empty,
	.lfpc-error {
		margin: 0;
		color: rgba(244, 241, 234, 0.7);
	}
	.lfpc-error {
		color: #ffb4a8;
	}
	.lfpc-sr {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip-path: inset(50%);
		white-space: nowrap;
	}

	.lfpc-ui:is(button):focus-visible,
	.lfpc-ui :global(:is(button, textarea):focus-visible) {
		outline: 2px solid #ffb08f;
		outline-offset: 2px;
	}

	@media (max-width: 480px) {
		.lfpc-pill span:not(.lfpc-count) {
			display: none;
		}
	}
</style>
