<!--
  LIGHTFRAME - Sécurité : état des protections, constats du contrôle horaire, attaques arrêtées
  par Cloudflare, sondes des robots, journal des connexions et appareils connectés.
-->
<script lang="ts">
	import { page } from '$app/state';
	import { enhance } from '$app/forms';
	import { AppTopbar } from '#lib/components/app/index.js';
	import HubLinksCard from '#lib/components/app/HubLinksCard.svelte';
	import { Check, Loader2, LogOut, ShieldCheck, TriangleAlert } from '#lib/components/icons.js';
	import {
		FIREWALL_ACTIONS,
		FIREWALL_SOURCES,
		PROBE_LABELS,
		SECURITY_EVENTS,
		type SecurityEventGroup
	} from '#lib/types/security.js';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/i18n.js';
	import type { ActionData, PageData, SubmitFunction } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	let siteId = $derived(page.params.siteId ?? '');
	let available = $derived(data.available ? data : null);

	const GROUPS: Array<{ id: SecurityEventGroup | 'all'; label: () => string }> = [
		{ id: 'all', label: m.sec_group_all },
		{ id: 'login', label: m.sec_group_login },
		{ id: 'account', label: m.sec_group_account },
		{ id: 'access', label: m.sec_group_access },
		{ id: 'files', label: m.sec_group_files },
		{ id: 'alerts', label: m.sec_group_alerts }
	];

	let group = $state<SecurityEventGroup | 'all'>('all');
	let scanning = $state(false);
	let revoking = $state(false);

	let journal = $derived(
		(available?.events ?? []).filter((event) => group === 'all' || SECURITY_EVENTS[event.kind].group === group)
	);

	let findings = $derived(available?.scan?.findings ?? []);
	let alertFindings = $derived(findings.filter((finding) => finding.level !== 'info'));
	let status = $derived.by((): 'ok' | 'warning' | 'critical' => {
		if (findings.some((finding) => finding.level === 'critical')) return 'critical';
		if (alertFindings.length || available?.protections.some((check) => check.status !== 'ok')) return 'warning';
		return 'ok';
	});
	let protectionsOk = $derived(available?.protections.filter((check) => check.status === 'ok').length ?? 0);

	function count(...kinds: string[]): number {
		return kinds.reduce((sum, kind) => sum + (available?.counts[kind] ?? 0), 0);
	}

	const locale = getLocale();
	const numberFormat = new Intl.NumberFormat(locale);
	const regionNames = new Intl.DisplayNames([locale], { type: 'region' });
	const SLOT = '\u0000';
	const firewallSetup = m.sec_firewall_setup({ token: SLOT, zone: SLOT }).split(SLOT);

	function country(code: string | null): string {
		if (!code) return '-';
		try {
			return regionNames.of(code) ?? code;
		} catch {
			return code;
		}
	}

	function formatDate(iso: string): string {
		return new Intl.DateTimeFormat(locale, {
			day: 'numeric',
			month: 'short',
			hour: '2-digit',
			minute: '2-digit'
		}).format(new Date(iso));
	}

	function device(userAgent: string | null): string {
		if (!userAgent) return m.sec_unknown_device();
		const browser = /Edg\//.test(userAgent)
			? 'Edge'
			: /Firefox\//.test(userAgent)
				? 'Firefox'
				: /Chrome\//.test(userAgent)
					? 'Chrome'
					: /Safari\//.test(userAgent)
						? 'Safari'
						: null;
		const system = /iPhone|iPad/.test(userAgent)
			? 'iOS'
			: /Android/.test(userAgent)
				? 'Android'
				: /Mac OS X/.test(userAgent)
					? 'macOS'
					: /Windows/.test(userAgent)
						? 'Windows'
						: /Linux/.test(userAgent)
							? 'Linux'
							: null;
		// Robot ou script (curl, scanner) : son nom tel quel en dit plus qu'une supposition.
		if (!browser && !system) return userAgent.slice(0, 40);
		return [browser ?? m.sec_browser(), system].filter(Boolean).join(', ');
	}

	function share(value: number, total: number): number {
		return total > 0 ? Math.max(2, Math.round((value / total) * 100)) : 0;
	}

	const onScan: SubmitFunction = () => {
		scanning = true;
		return async ({ update }) => {
			await update({ reset: false });
			scanning = false;
		};
	};

	const onRevoke: SubmitFunction = () => {
		revoking = true;
		return async ({ update }) => {
			await update({ reset: false });
			revoking = false;
		};
	};
</script>

<svelte:head>
	<title>{m.nav_security()} — Lightframe</title>
</svelte:head>

<AppTopbar
	title={m.nav_security()}
	description={m.sec_description()}
	{siteId}
	siteSlug={data.siteSlug}
	monoSite={data.monoSite}
/>

<div class="wrap">
	{#if !available}
		<p class="notice" role="status">
			{m.sec_no_db()}
		</p>
	{:else}
		<section class="hero hero-{status}" aria-label={m.sec_state_aria()}>
			<div class="hero-icon">
				{#if status === 'ok'}<ShieldCheck size={26} />{:else}<TriangleAlert size={26} />{/if}
			</div>
			<div class="hero-text">
				<h2 class="hero-title">
					{#if status === 'critical'}
						{m.sec_action_required()}
					{:else if alertFindings.length}
						{m.sec_points_to_check({ count: alertFindings.length })}
					{:else if status === 'warning'}
						{m.sec_protected_incomplete()}
					{:else}
						{m.sec_protected_ok()}
					{/if}
				</h2>
				<p class="hero-meta">
					{m.sec_protections_active({ count: protectionsOk, total: available.protections.length })}
					{#if available.scan}
						{(available.scan.source === 'manual' ? m.sec_last_scan_manual : m.sec_last_scan)({ date: formatDate(available.scan.createdAt) })}
					{:else}
						{m.sec_no_scan()}
					{/if}
				</p>
			</div>
			<form method="POST" action="?/scan" use:enhance={onScan}>
				<button type="submit" class="primary" disabled={scanning}>
					{#if scanning}
						<span class="spin"><Loader2 size={15} /></span>
						{m.sec_scanning()}
					{:else}
						<ShieldCheck size={15} />
						{m.sec_run_scan()}
					{/if}
				</button>
			</form>
		</section>

		{#if form?.message}
			<p class="notice" role="alert">{form.message}</p>
		{:else if form?.scanned}
			<p class="notice notice-info" role="status">{m.sec_scan_done()}</p>
		{:else if form?.revoked}
			<p class="notice notice-info" role="status">{m.sec_others_revoked()}</p>
		{/if}

		<nav class="ranges" aria-label={m.sec_period()}>
			{#each available.ranges as range (range)}
				<a
					class="range"
					class:active={available.days === range}
					aria-current={available.days === range ? 'page' : undefined}
					href="?days={range}"
					data-sveltekit-noscroll
					data-sveltekit-replacestate
				>
					{range === 180 ? m.sec_range_6m() : m.sec_range_days({ count: range })}
				</a>
			{/each}
		</nav>

		<section class="kpis" aria-label={m.sec_kpis_aria()}>
			<div class="kpi">
				<span class="kpi-value">
					{available.firewall.report ? numberFormat.format(available.firewall.report.total) : '-'}
				</span>
				<span class="kpi-label">{m.sec_kpi_firewall()}</span>
			</div>
			{#if available.probes}
				<div class="kpi">
					<span class="kpi-value">{numberFormat.format(available.probes.total)}</span>
					<span class="kpi-label">{m.sec_kpi_probes()}</span>
				</div>
			{/if}
			<div class="kpi">
				<span class="kpi-value">{numberFormat.format(count('login_failed', 'twofa_failed'))}</span>
				<span class="kpi-label">{m.sec_kpi_refused_logins()}</span>
			</div>
			<div class="kpi">
				<span class="kpi-value">{numberFormat.format(count('login_locked', 'rate_limited'))}</span>
				<span class="kpi-label">{m.sec_kpi_bursts()}</span>
			</div>
			<div class="kpi">
				<span class="kpi-value">{numberFormat.format(count('upload_refused', 'access_denied'))}</span>
				<span class="kpi-label">{m.sec_kpi_refused_files()}</span>
			</div>
		</section>

		<section class="card">
			<h2 class="card-title">{m.sec_findings_title()}</h2>
			{#if !available.scan}
				<p class="state">{m.sec_findings_none_yet()}</p>
			{:else if findings.length === 0}
				<p class="state state-ok"><Check size={15} /> {m.sec_findings_none()}</p>
			{:else}
				<ul class="findings">
					{#each findings as finding (finding.key)}
						<li class="finding">
							<span class="badge badge-{finding.level}">
								{finding.level === 'critical' ? m.sec_level_critical() : finding.level === 'warning' ? m.sec_level_warning() : m.sec_level_info()}
							</span>
							<div>
								<p class="finding-title">{finding.title}</p>
								<p class="finding-text">{finding.detail}</p>
							</div>
						</li>
					{/each}
				</ul>
			{/if}
		</section>

		<section class="card">
			<h2 class="card-title">{m.sec_protections()}</h2>
			<ul class="checks">
				{#each available.protections as check (check.id)}
					<li class="check">
						<span class="check-icon check-{check.status}" aria-hidden="true">
							{#if check.status === 'ok'}<Check size={13} />{:else}<TriangleAlert size={13} />{/if}
						</span>
						<div>
							<p class="check-title">
								{check.label}
								<span class="sr-only">{check.status === 'ok' ? m.sec_check_active() : m.sec_check_incomplete()}</span>
							</p>
							<p class="check-text">{check.detail}</p>
						</div>
					</li>
				{/each}
			</ul>
		</section>

		<section class="card">
			<div class="card-head">
				<h2 class="card-title">{m.sec_kpi_firewall()}</h2>
				{#if available.firewall.report}
					<span class="meta">{m.sec_last_days({ count: available.firewallDays })}</span>
				{/if}
			</div>
			{#if available.firewall.error}
				<p class="notice" role="alert">{available.firewall.error}</p>
			{:else if !available.firewall.report}
				<p class="state">
					{firewallSetup[0]}<code>CF_SECURITY_TOKEN</code>{firewallSetup[1]}<code>CF_ZONE_ID</code>{firewallSetup[2]}
				</p>
			{:else if available.firewall.report.total === 0}
				<p class="state state-ok"><Check size={15} /> {m.sec_firewall_none()}</p>
			{:else}
				{@const report = available.firewall.report}
				{#if report.truncated}
					<p class="hint">{m.sec_truncated({ count: numberFormat.format(report.total) })}</p>
				{/if}
				<div class="breakdowns">
					{#each [
						{ id: 'action', title: m.sec_col_response(), rows: report.byAction, label: (key: string) => FIREWALL_ACTIONS[key]?.() ?? key },
						{ id: 'source', title: m.sec_col_protection(), rows: report.bySource, label: (key: string) => FIREWALL_SOURCES[key]?.() ?? key },
						{ id: 'country', title: m.sec_col_origin_country(), rows: report.byCountry, label: country },
						{ id: 'path', title: m.sec_col_target(), rows: report.byPath, label: (key: string) => key }
					] as breakdown (breakdown.id)}
						<div class="breakdown">
							<h3 class="subtitle">{breakdown.title}</h3>
							<ul class="bars">
								{#each breakdown.rows as row (row.key)}
									<li>
										<span class="bar-label" title={row.key}>{breakdown.label(row.key)}</span>
										<span class="bar-value">{numberFormat.format(row.count)}</span>
										<span class="bar" style="width: {share(row.count, report.total)}%"></span>
									</li>
								{/each}
							</ul>
						</div>
					{/each}
				</div>
				<h3 class="subtitle">{m.sec_recent()}</h3>
				<div class="table-wrap">
					<table>
						<thead>
							<tr><th>{m.sec_col_date()}</th><th>{m.sec_col_response()}</th><th>{m.sec_col_protection()}</th><th>{m.sec_col_country()}</th><th>{m.sec_col_target()}</th></tr>
						</thead>
						<tbody>
							{#each report.recent as event, index (index)}
								<tr>
									<td class="nowrap">{formatDate(event.datetime)}</td>
									<td>{FIREWALL_ACTIONS[event.action]?.() ?? event.action}</td>
									<td>{FIREWALL_SOURCES[event.source]?.() ?? event.source}</td>
									<td>{country(event.country)}</td>
									<td class="path" title={event.path}>{event.method} {event.path}</td>
								</tr>
							{/each}
						</tbody>
					</table>
				</div>
			{/if}
		</section>

		{#if available.probes}
			<section class="card">
				<h2 class="card-title">{m.sec_probes_title()}</h2>
				<p class="card-text">{m.sec_probes_text()}</p>
				{#if available.probes.total === 0}
					<p class="state state-ok"><Check size={15} /> {m.sec_probes_none()}</p>
				{:else}
					<ul class="tags">
						{#each available.probes.byCategory as row (row.category)}
							<li class="tag">{PROBE_LABELS[row.category]()} <strong>{numberFormat.format(row.hits)}</strong></li>
						{/each}
					</ul>
					<div class="table-wrap">
						<table>
							<thead>
								<tr><th>{m.sec_col_target()}</th><th>{m.sec_col_type()}</th><th>{m.sec_col_attempts()}</th><th>{m.sec_col_last()}</th><th>{m.sec_col_country()}</th></tr>
							</thead>
							<tbody>
								{#each available.probes.topPaths as probe (probe.path)}
									<tr>
										<td class="path" title={probe.path}>{probe.path}</td>
										<td>{PROBE_LABELS[probe.category]()}</td>
										<td class="num">{numberFormat.format(probe.hits)}</td>
										<td class="nowrap">{formatDate(probe.lastSeen)}</td>
										<td>{country(probe.lastCountry)}</td>
									</tr>
								{/each}
							</tbody>
						</table>
					</div>
				{/if}
			</section>
		{/if}

		<section class="card">
			<div class="card-head">
				<h2 class="card-title">{m.sec_journal()}</h2>
				<div class="filters" role="group" aria-label={m.sec_event_type_aria()}>
					{#each GROUPS as item (item.id)}
						<button
							type="button"
							class="filter"
							class:active={group === item.id}
							aria-pressed={group === item.id}
							onclick={() => (group = item.id)}
						>
							{item.label()}
						</button>
					{/each}
				</div>
			</div>
			{#if journal.length === 0}
				<p class="state">{m.sec_journal_none()}</p>
			{:else}
				<div class="table-wrap">
					<table>
						<thead>
							<tr><th>{m.sec_col_date()}</th><th>{m.sec_col_event()}</th><th>{m.sec_col_account()}</th><th>{m.sec_col_ip()}</th><th>{m.sec_col_country()}</th><th>{m.sec_col_device()}</th></tr>
						</thead>
						<tbody>
							{#each journal as event (event.id)}
								<tr>
									<td class="nowrap">{formatDate(event.createdAt)}</td>
									<td>
										<span class="event">
											<span class="dot dot-{event.severity}" aria-hidden="true"></span>
											{SECURITY_EVENTS[event.kind].label()}
										</span>
									</td>
									<td class="email">{event.email ?? '-'}</td>
									<td class="mono">{event.ip ?? '-'}</td>
									<td>{country(event.country)}</td>
									<td class="nowrap">{event.userAgent ? device(event.userAgent) : '-'}</td>
								</tr>
							{/each}
						</tbody>
					</table>
				</div>
				{#if available.events.length >= 500}
					<p class="hint">{m.sec_journal_capped()}</p>
				{/if}
			{/if}
			<p class="footnote">{m.sec_journal_retention()}</p>
		</section>

		<section class="card">
			<div class="card-head">
				<h2 class="card-title">{m.sec_devices_title()}</h2>
				{#if available.sessions.length > 1}
					<form method="POST" action="?/revokeOthers" use:enhance={onRevoke}>
						<button type="submit" class="secondary" disabled={revoking}>
							{#if revoking}<span class="spin"><Loader2 size={14} /></span>{:else}<LogOut size={14} />{/if}
							{m.sec_revoke_others()}
						</button>
					</form>
				{/if}
			</div>
			<ul class="sessions">
				{#each available.sessions as session (session.id)}
					<li class="session">
						<div>
							<p class="session-title">
								{device(session.userAgent)}
								{#if session.current}<span class="badge badge-info">{m.sec_this_device()}</span>{/if}
							</p>
							<p class="session-text">
								{m.sec_session_text({ ip: session.ipAddress ?? m.sec_unknown_address(), date: formatDate(session.updatedAt) })}
							</p>
						</div>
					</li>
				{/each}
			</ul>
		</section>

		<HubLinksCard {siteId} initialLinks={available.hubLinks} />
	{/if}
</div>

<style>
	.wrap {
		display: flex;
		flex-direction: column;
		gap: 16px;
		padding: 32px 24px 64px;
		/* Pleine largeur, alignée sur la barre du haut ; plafonnée et centrée sur les très grands écrans. */
		width: 100%;
		max-width: 1680px;
		margin: 0 auto;
	}

	.hero {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 16px 20px;
		padding: 24px;
		border-radius: var(--radius-xl);
		border: 1px solid var(--glass-border);
		background: var(--glass-bg);
		box-shadow: inset 0 1px 0 var(--glass-highlight);
	}

	.hero-icon {
		display: grid;
		place-items: center;
		flex: none;
		width: 52px;
		height: 52px;
		border-radius: 16px;
	}

	.hero-ok .hero-icon {
		color: var(--color-success);
		background: color-mix(in srgb, var(--color-success) 12%, transparent);
	}

	.hero-warning .hero-icon {
		color: var(--color-warning);
		background: color-mix(in srgb, var(--color-warning) 14%, transparent);
	}

	.hero-critical .hero-icon {
		color: var(--color-error);
		background: color-mix(in srgb, var(--color-error) 12%, transparent);
	}

	.hero-text {
		flex: 1 1 280px;
		min-width: 0;
	}

	.hero-title {
		margin: 0 0 4px;
		font-size: 18px;
		font-weight: 650;
		letter-spacing: -0.02em;
		color: var(--color-text-primary);
	}

	.hero-meta {
		margin: 0;
		font-size: 13px;
		line-height: 1.5;
		color: var(--color-text-secondary);
	}

	.primary,
	.secondary {
		display: inline-flex;
		align-items: center;
		gap: 8px;
		border-radius: 999px;
		font: 600 13px/1 ui-sans-serif, system-ui, sans-serif;
		cursor: pointer;
		transition:
			opacity 180ms ease,
			transform 180ms ease,
			background 180ms ease;
	}

	.primary {
		padding: 10px 18px;
		border: none;
		background: var(--color-primary);
		color: var(--color-bg-primary);
	}

	.secondary {
		padding: 8px 14px;
		border: 1px solid var(--color-border);
		background: var(--color-bg-primary);
		color: var(--color-text-primary);
	}

	.primary:hover:not(:disabled) {
		opacity: 0.9;
	}

	.secondary:hover:not(:disabled) {
		background: var(--color-bg-tertiary);
	}

	.primary:active:not(:disabled),
	.secondary:active:not(:disabled) {
		transform: scale(0.98);
	}

	.primary:disabled,
	.secondary:disabled {
		opacity: 0.5;
		cursor: not-allowed;
	}

	.primary:focus-visible,
	.secondary:focus-visible,
	.range:focus-visible,
	.filter:focus-visible {
		outline: 2px solid var(--color-border-focus);
		outline-offset: 2px;
	}

	.spin {
		display: inline-flex;
		animation: spin 900ms linear infinite;
	}

	@keyframes spin {
		to {
			transform: rotate(360deg);
		}
	}

	.notice {
		margin: 0;
		padding: 14px 18px;
		border-radius: 12px;
		border: 1px solid rgba(180, 35, 24, 0.25);
		background: rgba(180, 35, 24, 0.06);
		color: var(--color-error);
		font-size: 14px;
		line-height: 1.6;
	}

	.notice-info {
		border-color: var(--color-border);
		background: var(--color-info-bg);
		color: var(--color-text-primary);
		font-size: 13px;
	}

	.ranges,
	.filters {
		display: inline-flex;
		flex-wrap: wrap;
		align-self: flex-start;
		gap: 4px;
		padding: 4px;
		border-radius: 999px;
		border: 1px solid var(--color-border);
		background: var(--color-bg-primary);
	}

	.range,
	.filter {
		padding: 7px 14px;
		border: none;
		border-radius: 999px;
		background: transparent;
		color: var(--color-text-secondary);
		font: 500 12.5px/1 ui-sans-serif, system-ui, sans-serif;
		text-decoration: none;
		cursor: pointer;
		transition:
			background 180ms ease,
			color 180ms ease;
	}

	.range:hover,
	.filter:hover {
		background: var(--color-bg-tertiary);
		color: var(--color-text-primary);
	}

	.range.active,
	.filter.active {
		background: var(--color-text-primary);
		color: var(--color-bg-primary);
	}

	.kpis {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
		gap: 12px;
	}

	.kpi {
		display: flex;
		flex-direction: column;
		gap: 6px;
		padding: 18px 20px;
		border-radius: 16px;
		border: 1px solid var(--color-border);
		background: var(--color-bg-primary);
	}

	.kpi-value {
		font-size: 26px;
		font-weight: 700;
		letter-spacing: -0.02em;
		font-variant-numeric: tabular-nums;
		color: var(--color-text-primary);
	}

	.kpi-label {
		font-size: 12.5px;
		font-weight: 500;
		color: var(--color-text-secondary);
	}

	.card {
		padding: 24px;
		min-width: 0;
		border-radius: 16px;
		border: 1px solid var(--color-border);
		background: var(--color-bg-primary);
	}

	.card-head {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		margin-bottom: 16px;
	}

	.card-title {
		margin: 0;
		font-size: 15px;
		font-weight: 650;
		letter-spacing: -0.01em;
		color: var(--color-text-primary);
	}

	.card > .card-title {
		margin-bottom: 16px;
	}

	.card-text {
		margin: -8px 0 16px;
		max-width: 760px;
		font-size: 13px;
		line-height: 1.6;
		color: var(--color-text-secondary);
	}

	.meta {
		font-size: 12.5px;
		color: var(--color-text-muted);
	}

	.state {
		margin: 0;
		max-width: 820px;
		font-size: 13.5px;
		line-height: 1.6;
		color: var(--color-text-secondary);
	}

	.state-ok {
		display: flex;
		align-items: center;
		gap: 8px;
		color: var(--color-success);
	}

	.state code {
		padding: 1px 6px;
		border-radius: 6px;
		background: var(--color-bg-tertiary);
		font-size: 12px;
		color: var(--color-text-primary);
		overflow-wrap: anywhere;
	}

	.hint,
	.footnote {
		margin: 12px 0 0;
		font-size: 12.5px;
		line-height: 1.6;
		color: var(--color-text-secondary);
	}

	.findings,
	.checks,
	.sessions,
	.bars,
	.tags {
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.finding,
	.session {
		display: flex;
		align-items: flex-start;
		gap: 12px;
		padding: 12px 0;
		border-bottom: 1px solid var(--color-border);
	}

	.finding:last-child,
	.session:last-child {
		border-bottom: none;
	}

	.finding-title,
	.check-title,
	.session-title {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 8px;
		margin: 0;
		font-size: 13.5px;
		font-weight: 600;
		color: var(--color-text-primary);
	}

	.finding-text,
	.check-text,
	.session-text {
		margin: 4px 0 0;
		max-width: 820px;
		font-size: 12.5px;
		line-height: 1.55;
		color: var(--color-text-secondary);
		overflow-wrap: anywhere;
	}

	.badge {
		flex: none;
		padding: 3px 9px;
		border-radius: 999px;
		font-size: 11.5px;
		font-weight: 600;
		white-space: nowrap;
	}

	.badge-critical {
		color: var(--color-error);
		background: color-mix(in srgb, var(--color-error) 12%, transparent);
	}

	.badge-warning {
		color: var(--color-warning);
		background: color-mix(in srgb, var(--color-warning) 14%, transparent);
	}

	.badge-info {
		color: var(--color-text-secondary);
		background: var(--color-bg-tertiary);
	}

	.checks {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(320px, 1fr));
		gap: 12px;
	}

	.check {
		display: flex;
		align-items: flex-start;
		gap: 12px;
		padding: 14px 16px;
		border-radius: 12px;
		border: 1px solid var(--color-border);
	}

	.check-icon {
		display: grid;
		place-items: center;
		flex: none;
		width: 24px;
		height: 24px;
		border-radius: 50%;
	}

	.check-ok {
		color: var(--color-success);
		background: color-mix(in srgb, var(--color-success) 14%, transparent);
	}

	.check-warning,
	.check-critical {
		color: var(--color-warning);
		background: color-mix(in srgb, var(--color-warning) 16%, transparent);
	}

	.sr-only {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip: rect(0 0 0 0);
		white-space: nowrap;
	}

	.breakdowns {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
		gap: 16px 24px;
		margin-bottom: 8px;
	}

	.subtitle {
		margin: 8px 0 10px;
		font-size: 13px;
		font-weight: 600;
		color: var(--color-text-primary);
	}

	.bars li {
		position: relative;
		display: flex;
		justify-content: space-between;
		gap: 12px;
		padding: 7px 10px;
		margin-bottom: 4px;
		border-radius: 8px;
		overflow: hidden;
		font-size: 12.5px;
	}

	.bar {
		position: absolute;
		inset: 0 auto 0 0;
		border-radius: 8px;
		background: color-mix(in srgb, var(--color-primary) 12%, transparent);
		pointer-events: none;
	}

	.bar-label {
		position: relative;
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		color: var(--color-text-primary);
	}

	.bar-value {
		position: relative;
		font-weight: 600;
		font-variant-numeric: tabular-nums;
		color: var(--color-text-secondary);
	}

	.tags {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
		margin-bottom: 16px;
	}

	.tag {
		padding: 6px 12px;
		border-radius: 999px;
		border: 1px solid var(--color-border);
		font-size: 12.5px;
		color: var(--color-text-secondary);
	}

	.tag strong {
		margin-left: 4px;
		color: var(--color-text-primary);
		font-variant-numeric: tabular-nums;
	}

	.table-wrap {
		overflow-x: auto;
		margin: 0 -4px;
	}

	table {
		width: 100%;
		border-collapse: collapse;
		font-size: 12.5px;
	}

	th {
		padding: 8px 10px;
		border-bottom: 1px solid var(--color-border);
		font-weight: 600;
		text-align: left;
		color: var(--color-text-secondary);
		white-space: nowrap;
	}

	td {
		padding: 9px 10px;
		border-bottom: 1px solid var(--color-border);
		color: var(--color-text-primary);
		vertical-align: top;
	}

	tbody tr:last-child td {
		border-bottom: none;
	}

	.nowrap {
		white-space: nowrap;
	}

	.num {
		font-variant-numeric: tabular-nums;
	}

	.mono {
		font-family: ui-monospace, monospace;
		font-size: 12px;
		white-space: nowrap;
	}

	.path {
		max-width: 360px;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		font-family: ui-monospace, monospace;
		font-size: 12px;
	}

	.email {
		max-width: 220px;
		overflow-wrap: anywhere;
	}

	.event {
		display: inline-flex;
		align-items: center;
		gap: 8px;
	}

	.dot {
		display: inline-block;
		flex: none;
		width: 8px;
		height: 8px;
		border-radius: 50%;
	}

	.dot-info {
		background: var(--color-text-muted);
	}

	.dot-warning {
		background: var(--color-warning);
	}

	.dot-critical {
		background: var(--color-error);
	}

	@media (max-width: 768px) {
		.wrap {
			padding: 24px 16px 48px;
		}

		.hero {
			padding: 20px;
		}

		.hero form,
		.hero .primary {
			width: 100%;
			justify-content: center;
		}

		.card {
			padding: 20px 16px;
		}

		.checks {
			grid-template-columns: 1fr;
		}
	}
</style>
