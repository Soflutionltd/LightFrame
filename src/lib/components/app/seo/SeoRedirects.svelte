<!--
  LIGHTFRAME — Redirections du site : une ligne par redirection, problèmes signalés et corrigés
  en un clic quand c'est sûr, recherche, ajout d'une ou de plusieurs redirections, annulation
  d'une suppression.
-->
<script lang="ts">
	import { enhance, type SubmitFunction } from '$app/forms';
	import { ArrowRight, Check, CircleCheck, Clock, Info, Plus, Search, Trash2, TriangleAlert, X } from '#lib/components/icons.js';
	import { normalizeTarget, validateRedirect, type Redirect } from '#lib/db/redirects.js';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/i18n.js';
	import {
		checkCandidate,
		detectRedirectIssues,
		parseBulkRedirects,
		type RedirectIssue,
		type RedirectRow,
		type SitePage
	} from '#lib/utils/redirect-issues.js';

	let {
		redirects,
		livePages,
		canManage,
		from = $bindable(''),
		notFoundCount = 0,
		onshownotfound
	}: {
		redirects: Redirect[];
		livePages: SitePage[];
		canManage: boolean;
		from?: string;
		notFoundCount?: number;
		onshownotfound?: () => void;
	} = $props();

	const UNDO_DELAY_MS = 12_000;

	let to = $state('');
	let status = $state<'301' | '302'>('301');
	let saving = $state(false);
	let addError = $state<string | null>(null);
	let query = $state('');
	let onlyIssues = $state(false);
	let bulkOpen = $state(false);
	let bulkText = $state('');
	let bulkStatus = $state<'301' | '302'>('301');
	let bulkSaving = $state(false);
	let bulkResult = $state<{ added: number; refused: Array<{ from: string; message: string }> } | null>(null);
	let notice = $state<{ text: string; tone: 'ok' | 'error'; undo: Redirect | null } | null>(null);
	let noticeTimer: ReturnType<typeof setTimeout> | undefined;

	let livePaths = $derived(livePages.map((entry) => entry.path));
	let labelByPath = $derived(new Map(livePages.map((entry) => [entry.path, entry.label])));
	let issues = $derived(detectRedirectIssues(redirects, livePaths));
	let issueCount = $derived(issues.size);
	/** Le filtre retombe de lui-même quand il n'y a plus rien à vérifier. */
	let filterIssues = $derived(onlyIssues && issueCount > 0);

	/** Adresse lisible : les caractères accentués apparaissent tels quels. */
	function readable(address: string): string {
		try {
			return decodeURI(address);
		} catch {
			return address;
		}
	}

	let shown = $derived.by(() => {
		const needle = query.trim().toLowerCase();
		return redirects.filter((redirect) => {
			if (filterIssues && !issues.has(redirect.id)) return false;
			if (!needle) return true;
			const haystack = `${readable(redirect.from_path)} ${readable(redirect.to_path)} ${labelByPath.get(redirect.to_path) ?? ''}`.toLowerCase();
			return haystack.includes(needle);
		});
	});

	function showNotice(text: string, tone: 'ok' | 'error', undo: Redirect | null = null) {
		clearTimeout(noticeTimer);
		notice = { text, tone, undo };
		noticeTimer = setTimeout(() => (notice = null), UNDO_DELAY_MS);
	}

	$effect(() => () => clearTimeout(noticeTimer));

	function formatDate(iso: string): string {
		return new Intl.DateTimeFormat(getLocale(), { day: '2-digit', month: 'short', year: 'numeric' }).format(new Date(iso));
	}

	function issueLabel(issue: RedirectIssue): string {
		switch (issue.code) {
			case 'loop':
				return m.seo_issue_loop();
			case 'chain':
				return m.seo_issue_chain();
			case 'duplicate':
				return m.seo_issue_duplicate();
			case 'shadowed':
				return m.seo_issue_shadowed();
			case 'missing_target':
				return m.seo_issue_missing_target();
			case 'trailing_slash':
				return m.seo_issue_trailing_slash();
			case 'uppercase':
				return m.seo_issue_uppercase();
		}
	}

	function issueHelp(issue: RedirectIssue): string {
		const fixTo = issue.fix?.kind === 'retarget' ? readable(issue.fix.to) : '';
		const trail = (issue.path ?? []).map(readable).join(' → ');
		switch (issue.code) {
			case 'loop':
				return m.seo_issue_loop_help({ path: trail });
			case 'chain':
				return m.seo_issue_chain_help({ path: trail, to: fixTo });
			case 'duplicate':
				return m.seo_issue_duplicate_help();
			case 'shadowed':
				return m.seo_issue_shadowed_help();
			case 'missing_target':
				return m.seo_issue_missing_target_help();
			case 'trailing_slash':
				return m.seo_issue_trailing_slash_help({ to: fixTo });
			case 'uppercase':
				return m.seo_issue_uppercase_help({ to: fixTo });
		}
	}

	/** Une redirection qui masque une page ou crée une boucle ne doit pas être ajoutée. */
	const blocking = (issue: RedirectIssue) => issue.code === 'loop' || issue.code === 'shadowed';

	/** Avant l'ajout, une redirection masquée n'existe pas encore : on dit pourquoi elle serait refusée. */
	const candidateHelp = (issue: RedirectIssue) => (issue.code === 'shadowed' ? m.seo_err_shadowed() : issueHelp(issue));

	type CandidateCheck =
		| { tone: 'ok' | 'info'; text: string }
		| { tone: 'warn' | 'error'; text: string; fixTo?: string };

	/** Départ fictif quand seule la destination est remplie : il ne peut correspondre à aucune adresse. */
	const NO_SOURCE = '/\u0000';

	function candidateCheck(rawFrom: string, rawTo: string, rows: readonly RedirectRow[]): CandidateCheck | null {
		if (!rawTo.trim()) return null;
		let normalized: { from: string; to: string };
		try {
			normalized = rawFrom.trim() ? validateRedirect(rawFrom, rawTo) : { from: NO_SOURCE, to: normalizeTarget(rawTo) };
		} catch (cause) {
			return { tone: 'error', text: cause instanceof Error ? cause.message : m.seo_redirect_refused() };
		}
		const target = normalized.to;
		const result = checkCandidate({ from: normalized.from, to: rawTo.trim() }, rows, livePaths);
		const first = result.issues[0];
		if (first) {
			return {
				tone: blocking(first) ? 'error' : 'warn',
				text: candidateHelp(first),
				fixTo: first.fix?.kind === 'retarget' ? first.fix.to : undefined
			};
		}
		if (result.replaces) return { tone: 'info', text: m.seo_check_replaces({ to: readable(result.replaces.to_path) }) };
		if (!target.startsWith('/')) return { tone: 'info', text: m.seo_check_external() };
		const label = labelByPath.get(target.split(/[?#]/)[0]);
		return label ? { tone: 'ok', text: m.seo_check_page({ label }) } : null;
	}

	let check = $derived(candidateCheck(from, to, redirects));

	const submitAdd: SubmitFunction = () => {
		saving = true;
		addError = null;
		return async ({ result, update }) => {
			saving = false;
			await update({ reset: false });
			if (result.type === 'success') {
				showNotice(m.seo_added({ path: readable(from.trim()) }), 'ok');
				from = '';
				to = '';
			} else if (result.type === 'failure') {
				addError = String(result.data?.message ?? m.seo_redirect_refused());
			}
		};
	};

	const submitDelete: SubmitFunction = () => {
		return async ({ result, update }) => {
			await update();
			if (result.type === 'success' && result.data?.deleted) {
				const deleted = result.data.deleted as Redirect;
				showNotice(m.seo_deleted({ path: readable(deleted.from_path) }), 'ok', deleted);
			} else if (result.type === 'failure') {
				showNotice(String(result.data?.message ?? m.seo_redirect_refused()), 'error');
			}
		};
	};

	const submitFix: SubmitFunction = () => {
		return async ({ result, update }) => {
			await update();
			if (result.type === 'success') {
				const deleted = (result.data?.deleted as Redirect | undefined) ?? null;
				showNotice(deleted ? m.seo_deleted({ path: readable(deleted.from_path) }) : m.seo_fixed(), 'ok', deleted);
			} else if (result.type === 'failure') {
				showNotice(String(result.data?.message ?? m.seo_redirect_refused()), 'error');
			}
		};
	};

	const submitRestore: SubmitFunction = () => {
		return async ({ result, update }) => {
			await update();
			if (result.type === 'success') showNotice(m.seo_restored(), 'ok');
			else if (result.type === 'failure') showNotice(String(result.data?.message ?? m.seo_redirect_refused()), 'error');
		};
	};

	/** Aperçu du collage : chaque ligne est vérifiée contre les redirections existantes et les lignes au-dessus. */
	type PreviewLine =
		| { line: number; from: string; to: string; tone: 'ok' | 'warn'; text: string | null; fixTo?: string }
		| { line: number; from: string; to: string; tone: 'error'; text: string }
		| { line: number; raw: string; tone: 'error'; text: string };

	let preview = $derived.by((): PreviewLine[] => {
		const rows: RedirectRow[] = [...redirects];
		const seen = new Map<string, number>();
		return parseBulkRedirects(bulkText).map((entry): PreviewLine => {
			if ('error' in entry) return { line: entry.line, raw: entry.raw, tone: 'error', text: m.seo_bulk_format() };
			let normalized: { from: string; to: string };
			try {
				normalized = validateRedirect(entry.from, entry.to);
			} catch (cause) {
				return { ...entry, tone: 'error', text: cause instanceof Error ? cause.message : m.seo_redirect_refused() };
			}
			const result = checkCandidate(normalized, rows, livePaths);
			const earlier = seen.get(normalized.from);
			seen.set(normalized.from, entry.line);
			rows.push({ id: `bulk-${entry.line}`, from_path: normalized.from, to_path: normalized.to, hits: 0 });
			const first = result.issues[0];
			if (first && blocking(first)) return { ...normalized, line: entry.line, tone: 'error', text: candidateHelp(first) };
			if (first) return { ...normalized, line: entry.line, tone: 'warn', text: issueLabel(first), fixTo: first.fix?.kind === 'retarget' ? first.fix.to : undefined };
			if (earlier) return { ...normalized, line: entry.line, tone: 'warn', text: m.seo_bulk_same_line({ line: earlier }) };
			if (result.replaces) return { ...normalized, line: entry.line, tone: 'warn', text: m.seo_check_replaces({ to: readable(result.replaces.to_path) }) };
			return { ...normalized, line: entry.line, tone: 'ok', text: null };
		});
	});

	let accepted = $derived(preview.filter((entry): entry is Extract<PreviewLine, { tone: 'ok' | 'warn' }> => entry.tone !== 'error'));
	let fixable = $derived(accepted.filter((entry) => entry.fixTo));

	/** Applique dans le texte collé les corrections sûres de l'aperçu (fin de chaîne, barre finale, majuscules). */
	function applyBulkFixes() {
		const fixes = new Map(fixable.map((entry) => [entry.line, entry]));
		bulkText = bulkText
			.split(/\r?\n/)
			.map((text, index) => {
				const entry = fixes.get(index + 1);
				return entry?.fixTo ? `${entry.from} ${entry.fixTo}` : text;
			})
			.join('\n');
	}

	const submitBulk: SubmitFunction = () => {
		bulkSaving = true;
		return async ({ result, update }) => {
			bulkSaving = false;
			await update({ reset: false });
			if (result.type === 'success') {
				bulkResult = {
					added: Number(result.data?.added ?? 0),
					refused: (result.data?.refused as Array<{ from: string; message: string }> | undefined) ?? []
				};
				bulkText = '';
			} else if (result.type === 'failure') {
				bulkResult = { added: 0, refused: [{ from: '', message: String(result.data?.message ?? m.seo_redirect_refused()) }] };
			}
		};
	};

	/** Arrivée depuis une adresse introuvable : l'ancienne adresse est remplie, reste la destination. */
	function focusWhenPrefilled(node: HTMLInputElement) {
		if (from) node.focus();
	}
</script>

<section class="panel" aria-labelledby="redirects-title">
	<header class="intro">
		<h2 id="redirects-title">{m.seo_tab_redirects()}</h2>
		<p class="lead">{m.seo_redirects_tagline()}</p>
		<details class="help">
			<summary><Info size={15} /> {m.seo_redirects_help_toggle()}</summary>
			<div class="help-body">
				<p>{m.seo_redirects_help_links()}</p>
				<p>{m.seo_redirects_help_seo()}</p>
				<p>{m.seo_redirects_help_auto()}</p>
			</div>
		</details>
	</header>

	{#if canManage}
		<div class="card">
			<form class="add" method="POST" action="?/addRedirect" use:enhance={submitAdd}>
				<label class="field">
					<span>{m.seo_old_address()}</span>
					<input name="from" bind:value={from} placeholder={m.seo_ph_old()} required spellcheck="false" autocomplete="off" />
				</label>
				<span class="arrow" aria-hidden="true"><ArrowRight size={16} /></span>
				<label class="field">
					<span>{m.seo_new_address()}</span>
					<input
						name="to"
						bind:value={to}
						{@attach focusWhenPrefilled}
						list="redirect-pages"
						placeholder={m.seo_ph_new()}
						required
						spellcheck="false"
						autocomplete="off"
						aria-describedby="redirect-check"
					/>
				</label>
				<label class="field field-status">
					<span>{m.seo_type()}</span>
					<select name="status" bind:value={status} aria-describedby="redirect-type-hint">
						<option value="301">{m.seo_permanent()}</option>
						<option value="302">{m.seo_temporary()}</option>
					</select>
				</label>
				<button class="primary" type="submit" disabled={saving || check?.tone === 'error'}>
					<Plus size={15} /> {m.seo_add()}
				</button>
			</form>
			<datalist id="redirect-pages">
				{#each livePages as entry (entry.path)}
					<option value={entry.path}>{entry.label}</option>
				{/each}
			</datalist>

			<div id="redirect-check" class="check-line" aria-live="polite">
				{#if addError}
					<p class="check tone-error" role="alert"><TriangleAlert size={15} /> {addError}</p>
				{:else if check}
					<p class="check tone-{check.tone}">
						{#if check.tone === 'ok'}<CircleCheck size={15} />{:else if check.tone === 'info'}<Info size={15} />{:else}<TriangleAlert size={15} />{/if}
						<span>{check.text}</span>
						{#if 'fixTo' in check && check.fixTo}
							{@const fixTo = check.fixTo}
							<button type="button" class="link-btn" title={readable(fixTo)} onclick={() => (to = fixTo)}>{m.seo_fix_action()}</button>
						{/if}
					</p>
				{:else}
					<p class="check tone-muted">{m.seo_pick_hint()}</p>
				{/if}
			</div>
			<p id="redirect-type-hint" class="type-hint">{status === '302' ? m.seo_temporary_hint() : m.seo_permanent_hint()}</p>

			<div class="card-foot">
				<button type="button" class="ghost" aria-expanded={bulkOpen} aria-controls="redirect-bulk" onclick={() => (bulkOpen = !bulkOpen)}>
					{bulkOpen ? m.common_close() : m.seo_bulk_open()}
				</button>
			</div>

			{#if bulkOpen}
				<form id="redirect-bulk" class="bulk" method="POST" action="?/addRedirects" use:enhance={submitBulk}>
					<h3>{m.seo_bulk_title()}</h3>
					<p class="muted">{m.seo_bulk_hint()}</p>
					<textarea
						bind:value={bulkText}
						rows="6"
						spellcheck="false"
						aria-label={m.seo_bulk_title()}
						placeholder={m.seo_bulk_placeholder()}
						oninput={() => (bulkResult = null)}
					></textarea>

					{#if preview.length}
						<h4>{m.seo_bulk_preview()}</h4>
						<ul class="preview">
							{#each preview as entry (entry.line)}
								<li class="preview-row tone-{entry.tone}">
									<span class="line-no">{entry.line}</span>
									{#if 'raw' in entry}
										<span class="addr" title={entry.raw}>{entry.raw}</span>
									{:else}
										<span class="addr" title={readable(entry.from)}>{readable(entry.from)}</span>
										<ArrowRight size={13} />
										<span class="addr" title={readable(entry.to)}>{readable(entry.to)}</span>
									{/if}
									<span class="preview-state">
										{#if entry.tone === 'ok'}
											<Check size={14} /><span class="sr-only">{m.seo_bulk_ok()}</span>
										{:else}
											<TriangleAlert size={14} />
											<span>{entry.text}</span>
										{/if}
									</span>
								</li>
							{/each}
						</ul>
						<input type="hidden" name="lines" value={JSON.stringify(accepted.map((entry) => ({ from: entry.from, to: entry.to })))} />
						<div class="bulk-actions">
							<label class="field field-inline">
								<span>{m.seo_type()}</span>
								<select name="status" bind:value={bulkStatus}>
									<option value="301">{m.seo_permanent()}</option>
									<option value="302">{m.seo_temporary()}</option>
								</select>
							</label>
							{#if fixable.length}
								<button type="button" class="ghost" onclick={applyBulkFixes}>{m.seo_bulk_fix_all({ count: fixable.length })}</button>
							{/if}
							<button class="primary" type="submit" disabled={bulkSaving || accepted.length === 0}>
								<Plus size={15} /> {m.seo_bulk_submit({ count: accepted.length })}
							</button>
						</div>
					{/if}

					{#if bulkResult}
						<div class="bulk-result" role="status">
							{#if bulkResult.added}<p class="tone-ok"><CircleCheck size={15} /> {m.seo_bulk_done({ count: bulkResult.added })}</p>{/if}
							{#if bulkResult.refused.length}
								<p class="tone-error"><TriangleAlert size={15} /> {m.seo_bulk_refused({ count: bulkResult.refused.length })}</p>
								<ul class="refused">
									{#each bulkResult.refused as refusal, index (index)}
										<li>{#if refusal.from}<code>{readable(refusal.from)}</code> : {/if}{refusal.message}</li>
									{/each}
								</ul>
							{/if}
						</div>
					{/if}
				</form>
			{/if}
		</div>
	{:else}
		<p class="muted">{m.seo_redirects_readonly()}</p>
	{/if}

	{#if redirects.length === 0}
		<div class="empty">
			<h3>{m.seo_redirects_empty_title()}</h3>
			<p>{m.seo_redirects_empty()}</p>
			{#if notFoundCount > 0 && onshownotfound}
				<button type="button" class="ghost" onclick={onshownotfound}>{m.seo_redirects_empty_notfound({ count: notFoundCount })}</button>
			{/if}
		</div>
	{:else}
		<div class="toolbar">
			<label class="search">
				<Search size={15} />
				<input type="search" bind:value={query} placeholder={m.seo_search_redirects()} aria-label={m.seo_search_redirects()} />
			</label>
			{#if issueCount > 0}
				<button type="button" class="filter" class:active={filterIssues} aria-pressed={filterIssues} onclick={() => (onlyIssues = !filterIssues)}>
					<TriangleAlert size={14} />
					{m.seo_issues_filter({ count: issueCount })}
				</button>
			{/if}
		</div>

		{#if shown.length === 0}
			<p class="muted">{query.trim() ? m.seo_search_empty({ query: query.trim() }) : m.seo_issues_none()}</p>
		{:else}
			<ul class="list">
				{#each shown as redirect (redirect.id)}
					{@const issue = issues.get(redirect.id)?.[0]}
					{@const targetLabel = labelByPath.get(redirect.to_path)}
					<li class="row" class:has-issue={issue}>
						<div class="paths">
							<span class="addr" title={readable(redirect.from_path)}>{readable(redirect.from_path)}</span>
							<span class="row-arrow" aria-label={m.seo_goes_to()}><ArrowRight size={14} /></span>
							<span class="addr target" title={targetLabel ? `${targetLabel} · ${readable(redirect.to_path)}` : readable(redirect.to_path)}>{readable(redirect.to_path)}</span>
						</div>
						<div class="meta">
							{#if issue}
								<span class="tip">
									<button type="button" class="badge badge-issue" aria-describedby="tip-{redirect.id}">
										<TriangleAlert size={13} /> {issueLabel(issue)}
									</button>
									<span class="bubble" role="tooltip" id="tip-{redirect.id}">{issueHelp(issue)}</span>
								</span>
								{#if canManage && issue.fix}
									<form method="POST" action="?/fixRedirect" use:enhance={submitFix}>
										<input type="hidden" name="id" value={redirect.id} />
										<input type="hidden" name="code" value={issue.code} />
										<button class="fix-btn" type="submit" aria-label={m.seo_fix_aria({ path: readable(redirect.from_path) })}>
											{issue.fix.kind === 'delete' ? m.common_delete() : m.seo_fix_action()}
										</button>
									</form>
								{/if}
							{/if}
							{#if redirect.status_code === 302}
								<span class="tip">
									<button type="button" class="badge" aria-label={m.seo_temporary()} aria-describedby="tmp-{redirect.id}">
										<Clock size={13} />
									</button>
									<span class="bubble" role="tooltip" id="tmp-{redirect.id}">{m.seo_temporary_hint()}</span>
								</span>
							{/if}
							<span class="usage">
								{redirect.last_hit_at
									? m.seo_redirect_hits({ count: redirect.hits, date: formatDate(redirect.last_hit_at) })
									: m.seo_no_visits()}{#if redirect.source === 'auto'}{' · '}{m.seo_auto_note()}{/if}
							</span>
							{#if canManage}
								<form method="POST" action="?/deleteRedirect" use:enhance={submitDelete}>
									<input type="hidden" name="id" value={redirect.id} />
									<button
										class="icon-btn"
										type="submit"
										aria-label={m.seo_delete_redirect({ path: readable(redirect.from_path) })}
										title={m.common_delete()}
									>
										<Trash2 size={15} />
									</button>
								</form>
							{/if}
						</div>
					</li>
				{/each}
			</ul>
		{/if}
	{/if}

	{#if notice}
		<div class="notice tone-{notice.tone}" role="status">
			<span>{notice.text}</span>
			{#if notice.undo}
				<form method="POST" action="?/restoreRedirect" use:enhance={submitRestore}>
					<input type="hidden" name="redirect" value={JSON.stringify(notice.undo)} />
					<button type="submit" class="link-btn">{m.seo_undo()}</button>
				</form>
			{/if}
			<button type="button" class="icon-btn" aria-label={m.common_close()} onclick={() => (notice = null)}><X size={14} /></button>
		</div>
	{/if}
</section>

<style>
	.panel {
		display: grid;
		gap: 20px;
	}

	h2 {
		margin: 0;
		font-size: 17px;
		font-weight: 650;
		letter-spacing: -0.01em;
		color: var(--color-text-primary);
	}

	h3 {
		margin: 0;
		font-size: 15px;
		font-weight: 650;
		color: var(--color-text-primary);
	}

	h4 {
		margin: 4px 0 0;
		font-size: 12.5px;
		font-weight: 600;
		color: var(--color-text-secondary);
	}

	.intro {
		display: grid;
		gap: 8px;
	}

	.lead {
		margin: 0;
		max-width: 62ch;
		font-size: 14px;
		line-height: 1.6;
		color: var(--color-text-secondary);
	}

	.help summary {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		font-size: 13px;
		font-weight: 550;
		color: var(--color-text-primary);
		cursor: pointer;
		list-style: none;
	}

	.help summary::-webkit-details-marker {
		display: none;
	}

	.help summary:focus-visible {
		outline: 2px solid var(--color-border-focus);
		outline-offset: 2px;
		border-radius: 6px;
	}

	.help-body {
		display: grid;
		gap: 8px;
		max-width: 66ch;
		margin-top: 10px;
		padding: 14px 16px;
		border-radius: 12px;
		background: var(--color-bg-tertiary);
	}

	.help-body p {
		margin: 0;
		font-size: 13.5px;
		line-height: 1.6;
		color: var(--color-text-secondary);
	}

	.card {
		display: grid;
		gap: 10px;
		padding: 20px;
		border: 1px solid var(--color-border);
		border-radius: 16px;
		background: var(--color-bg-primary);
	}

	.add {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr) auto auto;
		align-items: end;
		gap: 12px;
	}

	.field {
		display: grid;
		gap: 6px;
		min-width: 0;
	}

	.field span {
		font-size: 12.5px;
		font-weight: 550;
		color: var(--color-text-secondary);
	}

	.field-inline {
		display: inline-flex;
		align-items: center;
		gap: 8px;
	}

	.field-inline select {
		width: auto;
	}

	input,
	select,
	textarea {
		width: 100%;
		padding: 10px 12px;
		border: 1px solid var(--color-border);
		border-radius: 12px;
		background: var(--color-bg-secondary);
		color: var(--color-text-primary);
		font: 14px/1.3 ui-sans-serif, system-ui, sans-serif;
		transition: all 180ms ease;
	}

	textarea {
		resize: vertical;
		font: 13px/1.5 ui-monospace, SFMono-Regular, Menlo, monospace;
	}

	input:focus,
	select:focus,
	textarea:focus {
		outline: none;
		border-color: var(--color-border-focus);
		box-shadow: 0 0 0 3px var(--color-border-focus);
	}

	.arrow {
		display: inline-flex;
		padding-bottom: 12px;
		color: var(--color-text-muted);
	}

	.primary {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		padding: 11px 18px;
		border: none;
		border-radius: 12px;
		background: var(--color-text-primary);
		color: var(--color-bg-primary);
		font: 600 14px/1 ui-sans-serif, system-ui, sans-serif;
		white-space: nowrap;
		cursor: pointer;
		transition: all 200ms ease-out;
	}

	.primary:hover:not(:disabled) {
		transform: translateY(-1px);
		opacity: 0.92;
	}

	.primary:disabled {
		opacity: 0.5;
		cursor: not-allowed;
	}

	.ghost,
	.filter,
	.fix-btn {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		padding: 7px 12px;
		border: 1px solid var(--color-border);
		border-radius: 10px;
		background: transparent;
		color: var(--color-text-primary);
		font: 550 13px/1 ui-sans-serif, system-ui, sans-serif;
		white-space: nowrap;
		cursor: pointer;
		transition: all 180ms ease;
	}

	.ghost:hover,
	.filter:hover,
	.fix-btn:hover {
		background: var(--color-bg-tertiary);
	}

	.filter.active {
		border-color: var(--color-warning);
		background: var(--color-warning-bg);
	}

	.link-btn {
		padding: 0;
		border: none;
		background: none;
		color: var(--color-text-primary);
		font: 600 13px/1.4 ui-sans-serif, system-ui, sans-serif;
		text-decoration: underline;
		text-underline-offset: 3px;
		cursor: pointer;
	}

	.primary:focus-visible,
	.ghost:focus-visible,
	.filter:focus-visible,
	.fix-btn:focus-visible,
	.link-btn:focus-visible,
	.icon-btn:focus-visible,
	.badge:focus-visible {
		outline: 2px solid var(--color-border-focus);
		outline-offset: 2px;
	}

	.check-line {
		min-height: 20px;
	}

	.check {
		display: grid;
		grid-template-columns: auto minmax(0, 1fr);
		align-items: start;
		gap: 4px 8px;
		margin: 0;
		font-size: 13px;
		line-height: 1.5;
	}

	.check :global(svg) {
		margin-top: 2px;
	}

	.check .link-btn {
		grid-column: 2;
		justify-self: start;
	}

	.tone-ok {
		color: var(--color-success);
	}

	.tone-info,
	.tone-muted {
		color: var(--color-text-secondary);
	}

	.tone-warn {
		color: var(--color-warning);
	}

	.tone-error {
		color: var(--color-error);
	}

	.type-hint,
	.muted {
		margin: 0;
		font-size: 13px;
		line-height: 1.5;
		color: var(--color-text-secondary);
	}

	.card-foot {
		display: flex;
		justify-content: flex-end;
	}

	.bulk {
		display: grid;
		gap: 10px;
		padding-top: 14px;
		border-top: 1px solid var(--color-border);
	}

	.preview {
		display: grid;
		max-height: 280px;
		margin: 0;
		padding: 0;
		overflow: auto;
		list-style: none;
		border: 1px solid var(--color-border);
		border-radius: 12px;
	}

	.preview-row {
		display: grid;
		grid-template-columns: 28px minmax(0, 1fr) auto minmax(0, 1fr) minmax(0, 1.2fr);
		align-items: center;
		gap: 8px;
		padding: 8px 12px;
		font-size: 13px;
		color: var(--color-text-primary);
	}

	.preview-row:has(> .addr:only-of-type) {
		grid-template-columns: 28px minmax(0, 2fr) minmax(0, 1.2fr);
	}

	.preview-row + .preview-row {
		border-top: 1px solid var(--color-border);
	}

	.line-no {
		color: var(--color-text-muted);
		font-variant-numeric: tabular-nums;
	}

	.preview-state {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		min-width: 0;
		font-size: 12.5px;
	}

	.preview-state :global(svg) {
		flex-shrink: 0;
	}

	.preview-row.tone-ok .preview-state {
		color: var(--color-success);
	}

	.preview-row.tone-warn .preview-state {
		color: var(--color-warning);
	}

	.preview-row.tone-error .preview-state {
		color: var(--color-error);
	}

	.bulk-actions {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: flex-end;
		gap: 10px;
	}

	.bulk-result {
		display: grid;
		gap: 6px;
		font-size: 13px;
	}

	.bulk-result p {
		display: flex;
		align-items: center;
		gap: 6px;
		margin: 0;
	}

	.refused {
		margin: 0;
		padding-left: 20px;
		color: var(--color-text-secondary);
	}

	.empty {
		display: grid;
		justify-items: start;
		gap: 8px;
		padding: 28px;
		border: 1px dashed var(--color-border);
		border-radius: 16px;
	}

	.empty p {
		margin: 0;
		max-width: 62ch;
		font-size: 14px;
		line-height: 1.6;
		color: var(--color-text-secondary);
	}

	.toolbar {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 10px;
	}

	.search {
		position: relative;
		display: flex;
		align-items: center;
		flex: 1 1 260px;
		max-width: 360px;
		color: var(--color-text-muted);
	}

	.search :global(svg) {
		position: absolute;
		left: 12px;
		pointer-events: none;
	}

	.search input {
		padding-left: 34px;
	}

	.list {
		list-style: none;
		margin: 0;
		padding: 0;
		border: 1px solid var(--color-border);
		border-radius: 16px;
		background: var(--color-bg-primary);
	}

	.row {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		align-items: center;
		gap: 10px 20px;
		padding: 12px 20px;
	}

	.row + .row {
		border-top: 1px solid var(--color-border);
	}

	.paths {
		display: grid;
		grid-template-columns: minmax(0, max-content) auto minmax(0, max-content);
		justify-content: start;
		align-items: center;
		gap: 8px;
		min-width: 0;
		color: var(--color-text-muted);
	}

	.row-arrow {
		display: inline-flex;
	}

	.addr {
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		font: 13px/1.4 ui-monospace, SFMono-Regular, Menlo, monospace;
		color: var(--color-text-primary);
	}

	.addr.target {
		color: var(--color-text-secondary);
	}

	.meta {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: flex-end;
		gap: 8px;
		font-size: 12.5px;
		color: var(--color-text-secondary);
	}

	.usage {
		white-space: nowrap;
	}

	.tip {
		position: relative;
		display: inline-flex;
	}

	.badge {
		display: inline-flex;
		align-items: center;
		gap: 5px;
		padding: 4px 9px;
		border: none;
		border-radius: 999px;
		background: var(--color-bg-tertiary);
		color: var(--color-text-secondary);
		font: 600 12px/1.2 ui-sans-serif, system-ui, sans-serif;
		cursor: help;
	}

	.badge-issue {
		background: var(--color-warning-bg);
		color: var(--color-warning);
	}

	.bubble {
		position: absolute;
		right: 0;
		bottom: calc(100% + 8px);
		z-index: 5;
		width: max-content;
		max-width: 300px;
		padding: 10px 12px;
		border: 1px solid var(--color-border);
		border-radius: 10px;
		background: var(--color-bg-primary);
		box-shadow: var(--shadow-lg);
		color: var(--color-text-primary);
		font-size: 12.5px;
		font-weight: 450;
		line-height: 1.5;
		white-space: normal;
		opacity: 0;
		visibility: hidden;
		transform: translateY(4px);
		transition:
			opacity 150ms ease,
			transform 150ms ease,
			visibility 150ms;
		pointer-events: none;
	}

	.tip:hover .bubble,
	.tip:focus-within .bubble {
		opacity: 1;
		visibility: visible;
		transform: translateY(0);
	}

	.icon-btn {
		display: inline-flex;
		padding: 7px;
		border: 1px solid transparent;
		border-radius: 10px;
		background: transparent;
		color: var(--color-text-muted);
		cursor: pointer;
		transition: all 180ms ease;
	}

	.icon-btn:hover {
		border-color: var(--color-border);
		background: var(--color-error-bg);
		color: var(--color-error);
	}

	.notice {
		position: sticky;
		bottom: 16px;
		display: flex;
		align-items: center;
		gap: 12px;
		justify-self: start;
		max-width: 100%;
		padding: 10px 10px 10px 16px;
		border: 1px solid var(--color-border);
		border-radius: 12px;
		background: var(--color-bg-primary);
		box-shadow: var(--shadow-lg);
		font-size: 13.5px;
		color: var(--color-text-primary);
	}

	.notice.tone-error {
		color: var(--color-error);
	}

	.notice form {
		display: inline-flex;
	}

	.notice .icon-btn:hover {
		background: var(--color-bg-tertiary);
		color: var(--color-text-primary);
	}

	.sr-only {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip: rect(0 0 0 0);
		white-space: nowrap;
	}

	@media (max-width: 760px) {
		.add {
			grid-template-columns: minmax(0, 1fr);
		}

		.arrow {
			display: none;
		}

		.row {
			grid-template-columns: minmax(0, 1fr);
		}

		.meta {
			justify-content: flex-start;
		}

		.bubble {
			right: auto;
			left: 0;
		}

		.preview-row {
			grid-template-columns: 24px minmax(0, 1fr) auto minmax(0, 1fr);
		}

		.preview-state {
			grid-column: 2 / -1;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.bubble,
		.primary {
			transition: none;
		}
	}
</style>
