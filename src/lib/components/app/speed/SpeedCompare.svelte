<!--
  LIGHTFRAME - Vitesse : comparaison de deux mesures côte à côte (deux sites, ou la même page avant
  et après). Choix des deux côtés, affichage, et partage par un lien public vers une copie figée.
  B est jugé face à A ; un écart dans le bruit d'une mesure est dit équivalent.
-->
<script lang="ts">
	import { enhance, type SubmitFunction } from '$app/forms';
	import { Check, Copy, Monitor, Smartphone, Unlink } from '#lib/components/icons.js';
	import {
		SPEED_SHARE_DAYS,
		SPEED_STRATEGIES,
		speedClips,
		type SpeedAudit,
		type SpeedClip,
		type SpeedCompareOption,
		type SpeedComparison,
		type SpeedFilm,
		type SpeedShareSide,
		type SpeedShareSummary,
		type SpeedStrategy
	} from '#lib/types/speed.js';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/i18n.js';
	import SpeedCompareView from './SpeedCompareView.svelte';

	type Side = { key: string; audits: Partial<Record<SpeedStrategy, SpeedAudit>> } | null;

	let {
		siteId,
		options,
		a,
		b,
		comparison,
		canShare,
		shares,
		created
	}: {
		siteId: string;
		options: SpeedCompareOption[];
		a: Side;
		b: Side;
		comparison: Partial<Record<SpeedStrategy, SpeedComparison>>;
		canShare: boolean;
		shares: SpeedShareSummary[];
		/** Lien que le serveur vient de créer (résultat du formulaire), pour qui navigue sans JavaScript. */
		created: { id: string; url: string } | null;
	} = $props();

	const STRATEGY_LABELS: Record<SpeedStrategy, () => string> = { mobile: m.stats_device_mobile, desktop: m.stats_device_desktop };
	const GROUPS: Array<{ kind: SpeedCompareOption['kind']; label: () => string }> = [
		{ kind: 'page', label: m.nav_pages },
		{ kind: 'external', label: m.speed_external_group },
		{ kind: 'snapshot', label: m.speed_pinned_title }
	];

	const locale = getLocale();
	const dayFormat = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long', year: 'numeric' });

	let strategy = $state<SpeedStrategy>('mobile');
	let left = $derived(a?.audits[strategy] ?? null);
	let right = $derived(b?.audits[strategy] ?? null);
	let result = $derived(comparison[strategy] ?? null);
	let same = $derived(Boolean(a && b && a.key === b.key));

	function labelOf(key: string | undefined): string {
		return options.find((option) => option.key === key)?.label ?? '';
	}

	function shownSide(key: string, audit: SpeedAudit): SpeedShareSide {
		return { label: labelOf(key), measuredAt: audit.createdAt, lighthouseVersion: audit.lighthouseVersion, runs: audit.runs, scores: audit.scores };
	}

	// Films : relus dans le rapport gardé de chaque mesure.
	let films = $state<{ a: SpeedClip[]; b: SpeedClip[] } | null>(null);
	let filmLoading = $state(false);
	let filmKey = $derived(left && right && left.hasReport && right.hasReport ? `${left.id}|${right.id}` : null);
	// Films déjà relus, par mesure : changer d'appareil puis revenir ne relance aucune requête.
	// Volontairement hors de l'état réactif : le lire ne doit pas relancer le chargement.
	const filmCache = new Map<string, Promise<SpeedClip[]>>();

	async function fetchFilm(auditId: string): Promise<SpeedClip[]> {
		const response = await fetch(`/app/sites/${siteId}/speed/report/${auditId}`);
		if (!response.ok) return [];
		const body = (await response.json()) as { film: SpeedFilm };
		return speedClips(body.film);
	}

	function filmOf(auditId: string): Promise<SpeedClip[]> {
		const known = filmCache.get(auditId);
		if (known) return known;
		const pending = fetchFilm(auditId);
		filmCache.set(auditId, pending);
		// Un échec n'est pas gardé : la prochaine demande réessaie.
		pending.catch(() => filmCache.delete(auditId));
		return pending;
	}

	// Ne dépend que de `filmKey` : les deux mesures affichées. L'état écrit ici n'y est jamais lu.
	$effect(() => {
		const key = filmKey;
		films = null;
		filmLoading = key !== null;
		if (key === null) return;
		const [leftId, rightId] = key.split('|');
		let cancelled = false;
		Promise.all([filmOf(leftId), filmOf(rightId)])
			.then(([first, second]) => {
				if (cancelled) return;
				filmLoading = false;
				if (first.length > 0 && second.length > 0) films = { a: first, b: second };
			})
			.catch(() => {
				if (cancelled) return;
				filmLoading = false;
			});
		return () => {
			cancelled = true;
		};
	});

	// Partage : le lien n'existe qu'ici, juste après sa création ; le serveur n'en garde que l'empreinte.
	let sharing = $state(false);
	let shareError = $state('');
	// Le lien gardé ici porte sa paire A/B : il ne s'affiche jamais sous une autre comparaison.
	let pairKey = $derived(`${a?.key ?? ''}|${b?.key ?? ''}`);
	let kept = $state<{ id: string; url: string; pair: string } | null>(null);
	let shared = $derived(kept && kept.pair === pairKey ? kept : created);
	let copied = $state(false);
	let linkField = $state<HTMLInputElement | null>(null);
	let shareable = $derived(Boolean(a && b && !same && Object.keys(comparison).length > 0));

	const onShare: SubmitFunction = () => {
		sharing = true;
		shareError = '';
		return async ({ result, update }) => {
			sharing = false;
			if (result.type === 'success' && typeof result.data?.shareUrl === 'string' && typeof result.data.shareId === 'string') {
				kept = { id: result.data.shareId, url: result.data.shareUrl, pair: pairKey };
				copied = false;
				await update({ reset: false });
			} else if (result.type === 'failure' && typeof result.data?.message === 'string') {
				shareError = result.data.message;
			} else {
				await update({ reset: false });
			}
		};
	};

	const onUnshare: SubmitFunction = ({ formData }) => {
		const id = formData.get('id');
		return async ({ result, update }) => {
			if (result.type === 'success' && kept?.id === id) kept = null;
			await update({ reset: false });
		};
	};

	async function copyLink(): Promise<void> {
		if (!shared) return;
		try {
			await navigator.clipboard.writeText(shared.url);
			copied = true;
		} catch {
			// Presse-papiers refusé par le navigateur : le lien est sélectionné, prêt à être copié à la main.
			linkField?.select();
		}
	}
</script>

<section class="card">
	<div class="head">
		<div>
			<h2 class="card-title">{m.speed_compare_title()}</h2>
			<p class="meta">{m.speed_compare_hint()}</p>
		</div>
		<div class="devices" role="group" aria-label={m.speed_device()}>
			{#each SPEED_STRATEGIES as name (name)}
				<button type="button" class="chip" class:active={strategy === name} aria-pressed={strategy === name} onclick={() => (strategy = name)}>
					{#if name === 'mobile'}<Smartphone size={13} />{:else}<Monitor size={13} />{/if}
					{STRATEGY_LABELS[name]()}
				</button>
			{/each}
		</div>
	</div>

	{#if options.length < 2}
		<p class="state">{m.speed_compare_need_two()}</p>
	{:else}
		<form class="sides" method="GET" data-sveltekit-replacestate data-sveltekit-noscroll>
			<input type="hidden" name="compare" value="1" />
			{#each [{ name: 'a', label: m.speed_compare_a(), current: a?.key }, { name: 'b', label: m.speed_compare_b(), current: b?.key }] as side (side.name)}
				<label class="side">
					<span class="side-label side-{side.name}">{side.label}</span>
					<select name={side.name}>
						<option value="" selected={!side.current}>{m.speed_compare_choose()}</option>
						{#each GROUPS as group (group.kind)}
							{@const choices = options.filter((option) => option.kind === group.kind)}
							{#if choices.length}
								<optgroup label={group.label()}>
									{#each choices as option (option.key)}
										<option value={option.key} selected={option.key === side.current}>{option.label}</option>
									{/each}
								</optgroup>
							{/if}
						{/each}
					</select>
				</label>
			{/each}
			<button type="submit" class="submit">{m.speed_compare()}</button>
		</form>
	{/if}
</section>

{#if a && b}
	{#if same}
		<p class="notice" role="status">{m.speed_compare_same()}</p>
	{:else if !left || !right || !result}
		<p class="notice" role="status">{m.speed_compare_no_device()}</p>
	{:else}
		<SpeedCompareView a={shownSide(a.key, left)} b={shownSide(b.key, right)} comparison={result} {films} {filmLoading} />
	{/if}
{:else if options.length >= 2}
	<p class="notice" role="status">{m.speed_compare_empty()}</p>
{/if}

{#if canShare && (shareable || shares.length > 0)}
	<section class="card">
		<h2 class="card-title">{m.speed_share_title()}</h2>
		<p class="meta">{m.speed_share_hint({ days: SPEED_SHARE_DAYS })}</p>
		{#if shareable && a && b}
			<form class="share-form" method="POST" action="?/share" use:enhance={onShare}>
				<input type="hidden" name="a" value={a.key} />
				<input type="hidden" name="b" value={b.key} />
				<button type="submit" class="submit" disabled={sharing}>{m.speed_share_create()}</button>
			</form>
		{/if}
		{#if shareError}
			<p class="warning" role="alert">{shareError}</p>
		{/if}
		{#if shared}
			<div class="link" role="status">
				<p class="meta">{m.speed_share_created()}</p>
				<div class="link-row">
					<input bind:this={linkField} type="text" readonly value={shared.url} aria-label={m.speed_share_link_label()} onfocus={(event) => event.currentTarget.select()} />
					<button type="button" class="ghost" onclick={copyLink}>
						{#if copied}<Check size={13} />{m.speed_share_copied()}{:else}<Copy size={13} />{m.speed_share_copy()}{/if}
					</button>
				</div>
			</div>
		{/if}
		{#if shares.length > 0}
			<h3 class="list-title">{m.speed_share_list_title()}</h3>
			<ul class="shares">
				{#each shares as share (share.id)}
					<li>
						<div class="share-text">
							<p class="share-names"><span>{share.aLabel}</span><span>{share.bLabel}</span></p>
							<p class="meta">{m.speed_share_dates({ created: dayFormat.format(new Date(share.createdAt)), expires: dayFormat.format(new Date(share.expiresAt)) })}</p>
						</div>
						<form method="POST" action="?/unshare" use:enhance={onUnshare}>
							<input type="hidden" name="id" value={share.id} />
							<button type="submit" class="ghost" aria-label={m.speed_share_revoke_named({ a: share.aLabel, b: share.bLabel })}>
								<Unlink size={13} />{m.speed_share_revoke()}
							</button>
						</form>
					</li>
				{/each}
			</ul>
		{/if}
	</section>
{/if}

<style>
	.card {
		padding: 24px;
		min-width: 0;
		border-radius: 16px;
		border: 1px solid var(--color-border);
		background: var(--color-bg-primary);
	}

	.head {
		display: flex;
		flex-wrap: wrap;
		align-items: flex-start;
		justify-content: space-between;
		gap: 12px 24px;
	}

	.card-title {
		margin: 0;
		font-size: 15px;
		font-weight: 650;
		letter-spacing: -0.01em;
		color: var(--color-text-primary);
	}

	.meta,
	.state,
	.notice {
		margin: 6px 0 0;
		max-width: 720px;
		font-size: 13px;
		line-height: 1.55;
		color: var(--color-text-secondary);
	}

	.notice {
		margin: 6px 0 0;
		max-width: 720px;
		font-size: 13px;
		line-height: 1.55;
		color: var(--color-text-secondary);
	}

	.devices {
		display: flex;
		gap: 6px;
	}

	.chip {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		min-height: 32px;
		padding: 6px 13px;
		border-radius: 999px;
		border: 1px solid var(--color-border);
		background: transparent;
		color: var(--color-text-secondary);
		font: 600 12px/1 ui-sans-serif, system-ui, sans-serif;
		cursor: pointer;
	}

	.chip.active {
		background: var(--color-primary);
		border-color: var(--color-primary);
		color: var(--color-bg-primary);
	}

	.chip:focus-visible,
	.submit:focus-visible,
	.ghost:focus-visible,
	.side select:focus-visible,
	.link-row input:focus-visible {
		outline: 2px solid var(--color-border-focus);
		outline-offset: 2px;
	}

	.sides {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 16px;
		margin-top: 18px;
	}

	.side {
		display: flex;
		flex-direction: column;
		gap: 6px;
		min-width: 0;
	}

	.submit {
		grid-column: 1 / -1;
		justify-self: start;
		min-height: 44px;
		padding: 10px 20px;
		border: none;
		border-radius: 999px;
		background: var(--color-primary);
		color: var(--color-bg-primary);
		font: 600 13px/1 ui-sans-serif, system-ui, sans-serif;
		cursor: pointer;
	}

	.submit:hover {
		opacity: 0.9;
	}

	.side select {
		min-width: 0;
		padding: 9px 12px;
		border-radius: 10px;
		border: 1px solid var(--color-border);
		background: var(--color-bg-primary);
		color: var(--color-text-primary);
		font: 500 13px/1.2 ui-sans-serif, system-ui, sans-serif;
	}

	.side-label {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		font-size: 12px;
		font-weight: 650;
		color: var(--color-text-primary);
	}

	.side-label::before {
		content: '';
		width: 9px;
		height: 9px;
		border-radius: 3px;
		background: var(--color-text-muted);
	}

	.side-b::before {
		background: var(--color-primary);
	}

	.warning {
		margin: 12px 0 0;
		font-size: 13px;
		line-height: 1.5;
		color: var(--color-warning);
	}

	.ghost {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		min-height: 36px;
		padding: 8px 14px;
		border-radius: 999px;
		border: 1px solid var(--color-border);
		background: transparent;
		color: var(--color-text-primary);
		font: 600 12.5px/1 ui-sans-serif, system-ui, sans-serif;
		cursor: pointer;
	}

	.ghost:hover {
		background: var(--color-bg-secondary);
	}

	.submit:disabled {
		opacity: 0.6;
		cursor: default;
	}

	.share-form {
		margin-top: 16px;
	}

	.share-form .submit {
		grid-column: auto;
	}

	.link {
		margin-top: 16px;
		padding: 14px 16px;
		border-radius: 12px;
		border: 1px solid var(--color-border);
		background: var(--color-bg-secondary);
	}

	.link .meta {
		margin: 0 0 10px;
		color: var(--color-text-primary);
	}

	.link-row {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
	}

	.link-row input {
		flex: 1 1 280px;
		min-width: 0;
		padding: 9px 12px;
		border-radius: 10px;
		border: 1px solid var(--color-border);
		background: var(--color-bg-primary);
		color: var(--color-text-primary);
		font: 500 13px/1.2 ui-monospace, SFMono-Regular, Menlo, monospace;
	}

	.list-title {
		margin: 24px 0 0;
		font-size: 13px;
		font-weight: 650;
		color: var(--color-text-primary);
	}

	.shares {
		margin: 8px 0 0;
		padding: 0;
		list-style: none;
	}

	.shares li {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 10px 24px;
		padding: 12px 0;
		border-top: 1px solid var(--color-border);
	}

	.share-text {
		min-width: 0;
	}

	.share-names {
		display: flex;
		flex-wrap: wrap;
		gap: 2px 14px;
		margin: 0;
		font-size: 13px;
		font-weight: 600;
		color: var(--color-text-primary);
		overflow-wrap: anywhere;
	}

	.share-names span + span::before {
		content: '/';
		margin-right: 14px;
		color: var(--color-text-muted);
	}

	.share-text .meta {
		margin-top: 2px;
	}

	@media (max-width: 768px) {
		.sides {
			grid-template-columns: minmax(0, 1fr);
		}
	}
</style>
