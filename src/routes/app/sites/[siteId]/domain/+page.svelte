<!--
  LIGHTFRAME - Domaine : relier un nom de domaine au site, suivre la connexion étape par étape,
  puis surveiller le domaine en ligne (disponibilité, expiration, serveurs de noms, MX).
  Hors flotte : le domaine sur lequel le site est servi et ses contrôles en direct, en lecture seule.
-->
<script lang="ts">
	import { page } from '$app/state';
	import { enhance } from '$app/forms';
	import { AppTopbar } from '#lib/components/app/index.js';
	import { Check, CircleAlert, Copy, Globe, Loader2, RefreshCw, TriangleAlert, Upload } from '#lib/components/icons.js';
	import { domainIssueText, domainIssuesText } from '#lib/domain-issues.js';
	import { localized, providerById } from '#lib/domain-providers.js';
	import { getLocale } from '#lib/i18n.js';
	import { m } from '#lib/paraglide/messages.js';
	import type { DnsRecord, DomainHealthCheck, HealthLevel } from '#lib/types/domains.js';
	import type { ActionData, PageData, SubmitFunction } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	let siteId = $derived(page.params.siteId ?? '');
	let available = $derived(data.available ? data : null);
	/** Instance hors flotte : domaine servi et contrôles en direct, sans rien pouvoir changer d'ici. */
	let outside = $derived(!data.available && 'outside' in data ? data.outside : null);
	let domain = $derived(available?.domain ?? null);
	let capabilities = $derived(available?.capabilities ?? null);
	let watch = $derived(domain?.watch ?? {});
	/** Méthode CNAME : racine du domaine, prestataire reconnu et sort de la racine. */
	let dns = $derived(domain?.state.dns ?? null);
	let provider = $derived(providerById(dns?.provider));
	let root = $derived(domain?.state.cname?.root ?? null);

	let method = $state<'nameservers' | 'cname'>('nameservers');
	let busy = $state<string | null>(null);
	let copied = $state<string | null>(null);

	const MAIL_HINT = /^(_dmarc|.*_domainkey|_mta-sts|_smtp\._tls|autodiscover|autoconfig|mail|smtp|imap|pop)\b/;

	let mailRecords = $derived(
		(domain?.state.records ?? []).filter(
			(record) => record.type === 'MX' || (record.type === 'TXT' && /v=spf1|v=dkim1|v=dmarc1/i.test(record.content)) || MAIL_HINT.test(record.name)
		)
	);
	let hasDkim = $derived((domain?.state.records ?? []).some((record) => /_domainkey\./.test(record.name)));

	const locale = getLocale();
	const dateFormat = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long', year: 'numeric' });
	const timeFormat = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
	const listFormat = new Intl.ListFormat(locale, { type: 'conjunction' });
	const exampleRoot = m.domain_ph_root();

	function daysUntil(iso: string): number {
		return Math.floor((new Date(iso).getTime() - Date.now()) / 86_400_000);
	}

	/** Nom tel que le demandent les prestataires : la partie avant le domaine, @ pour la racine. */
	function relativeName(host: string): string {
		const apex = dns?.apex;
		if (!apex) return host;
		if (host === apex) return '@';
		return host.endsWith(`.${apex}`) ? host.slice(0, -(apex.length + 1)) : host;
	}

	function recordValue(record: DnsRecord): string {
		return record.priority !== undefined ? `${record.priority} ${record.content}` : record.content;
	}

	async function copy(value: string) {
		await navigator.clipboard.writeText(value);
		copied = value;
		setTimeout(() => {
			if (copied === value) copied = null;
		}, 1500);
	}

	const LEVEL_RANK: Record<HealthLevel, number> = { ok: 0, warning: 1, error: 2 };

	function worstLevel(checks: DomainHealthCheck[]): HealthLevel {
		return checks.reduce<HealthLevel>((worst, check) => (LEVEL_RANK[check.level] > LEVEL_RANK[worst] ? check.level : worst), 'ok');
	}

	function levelText(level: HealthLevel): string {
		if (level === 'error') return m.domain_level_error();
		return level === 'warning' ? m.domain_level_warning() : m.domain_level_ok();
	}

	function checkTitle(check: DomainHealthCheck): string {
		switch (check.kind) {
			case 'dns':
				return m.domain_check_dns();
			case 'https':
				return m.domain_check_https();
			case 'www':
				return m.domain_check_www();
			case 'expiry':
				return m.domain_expiry();
		}
	}

	function checkText(check: DomainHealthCheck): string {
		switch (check.code) {
			case 'dns_ok':
				return check.params.alias ? m.domain_dns_ok_alias({ alias: check.params.alias }) : m.domain_dns_ok();
			case 'dns_none':
				return m.domain_dns_none();
			case 'dns_unknown':
				return m.domain_dns_unknown();
			case 'https_ok':
				return m.domain_https_ok({ ms: check.params.ms });
			case 'https_status':
				return m.domain_https_status({ status: check.params.status });
			case 'https_timeout':
				return m.domain_https_timeout();
			case 'https_down':
				return m.domain_https_down();
			case 'www_redirect':
				return m.domain_www_redirect(check.params);
			case 'www_missing':
				return m.domain_www_missing(check.params);
			case 'www_duplicate':
				return m.domain_www_duplicate(check.params);
			case 'www_elsewhere':
				return m.domain_www_elsewhere(check.params);
			case 'www_down':
				return m.domain_www_down(check.params);
			case 'www_unknown':
				return m.domain_www_unknown(check.params);
			case 'expiry_ok': {
				const date = dateFormat.format(new Date(check.params.date));
				return check.params.registrar ? m.domain_expiry_until_at({ date, registrar: check.params.registrar }) : m.domain_expiry_until({ date });
			}
			case 'expiry_soon':
				return m.domain_expiry_soon({ date: dateFormat.format(new Date(check.params.date)) });
			case 'expiry_past':
				return m.domain_expiry_past({ date: dateFormat.format(new Date(check.params.date)) });
			case 'expiry_unknown':
				return check.params.issue ? domainIssueText(check.params.issue, locale) : m.domain_expiry_unknown();
			case 'expiry_platform':
				return m.domain_expiry_platform();
		}
	}

	function track(name: string): SubmitFunction {
		return () => {
			busy = name;
			return async ({ update }) => {
				await update({ reset: false });
				busy = null;
			};
		};
	}
</script>

<svelte:head>
	<title>{m.nav_domain()} — Lightframe</title>
</svelte:head>

<AppTopbar title={m.nav_domain()} description={outside ? m.domain_outside_description() : m.domain_description()} {siteId} siteSlug={data.siteSlug} monoSite={data.monoSite} />

<div class="wrap">
	{#if outside}
		{#if form?.message}
			<p class="notice" role="alert">{form.message}</p>
		{/if}
		{#if outside.hostname && outside.health}
			{@const hostname = outside.hostname}
			{#snippet outsideHero(level: HealthLevel | null, checkedAt: string | null)}
				<section class="hero hero-{level ?? 'pending'}" aria-label={m.domain_state_aria()}>
					<div class="hero-icon">
						{#if level === 'ok'}<Check size={26} />{:else if level === 'warning'}<TriangleAlert size={26} />{:else if level === 'error'}<CircleAlert
								size={26}
							/>{:else}<Globe size={26} />{/if}
					</div>
					<div class="hero-text">
						<h2 class="hero-title">{hostname}</h2>
						<p class="hero-meta">
							{outside.source === 'site' ? m.domain_outside_source_site() : m.domain_outside_source_request()}
							{#if checkedAt}{m.domain_outside_checked({ date: timeFormat.format(new Date(checkedAt)) })}{:else}{m.domain_checking()}{/if}
						</p>
					</div>
					<div class="hero-actions">
						<a class="secondary" href="https://{hostname}" target="_blank" rel="noopener">{m.domain_view_site()}</a>
						<form method="POST" action="?/recheck" use:enhance={track('recheck')}>
							<button type="submit" class="primary" disabled={busy !== null || !checkedAt}>
								{#if busy === 'recheck' || !checkedAt}<span class="spin"><Loader2 size={15} /></span> {m.domain_checking()}{:else}<RefreshCw
										size={15}
									/> {m.domain_recheck()}{/if}
							</button>
						</form>
					</div>
				</section>
			{/snippet}
			{#await outside.health}
				{@render outsideHero(null, null)}
			{:then health}
				{@render outsideHero(worstLevel(health.checks), health.checkedAt)}
				<section class="card">
					<h2 class="card-title">{m.domain_state_aria()}</h2>
					<ul class="checks">
						{#each health.checks as check (check.kind)}
							<li class="check">
								<span class="check-icon check-{check.level}" aria-hidden="true">
									{#if check.level === 'ok'}<Check size={13} />{:else if check.level === 'warning'}<TriangleAlert size={13} />{:else}<CircleAlert
											size={13}
										/>{/if}
								</span>
								<div>
									<p class="check-title">{checkTitle(check)} <span class="level level-{check.level}">{levelText(check.level)}</span></p>
									<p class="check-text">{checkText(check)}</p>
									{#if check.code === 'dns_ok'}
										<p class="check-detail mono">{check.params.addresses.join(', ')}</p>
									{/if}
								</div>
							</li>
						{/each}
					</ul>
				</section>
			{:catch}
				<p class="notice" role="alert">{m.domain_outside_failed()}</p>
			{/await}
		{:else}
			<p class="notice notice-info" role="status">{m.domain_outside_no_host({ host: outside.requestHost })}</p>
		{/if}
		<p class="notice notice-info" role="note">{m.domain_outside_manage()}</p>
	{:else if !available}
		<p class="notice notice-info" role="status">{data.available ? '' : data.reason}</p>
	{:else}
		{#if form?.message}
			<p class="notice" role="alert">{form.message}</p>
		{/if}
		{#if available.capabilitiesError}
			<p class="notice" role="alert">{m.domain_central_unreachable({ error: available.capabilitiesError })}</p>
		{/if}
		{#if domain?.lastError}
			<p class="notice" role="status">{m.domain_last_error({ error: domainIssuesText(domain.lastError, locale) })}</p>
		{/if}

		{#if !domain}
			{#if capabilities && !capabilities.nameservers}
				<p class="notice notice-info" role="status">{m.domain_not_enabled()}</p>
			{:else if capabilities}
				<section class="card">
					<h2 class="card-title">{m.domain_connect_title()}</h2>
					<p class="card-text">{m.domain_connect_text()}</p>
					<form method="POST" action="?/connect" use:enhance={track('connect')} class="connect">
						<label class="field">
							<span class="field-label">{m.domain_name()}</span>
							<input
								name="hostname"
								type="text"
								inputmode="url"
								autocomplete="off"
								autocapitalize="off"
								spellcheck="false"
								placeholder={exampleRoot}
								required
							/>
						</label>

						<fieldset class="methods">
							<legend class="field-label">{m.domain_method()}</legend>
							<label class="method" class:selected={method === 'nameservers'}>
								<input type="radio" name="method" value="nameservers" bind:group={method} />
								<span>
									<span class="method-title">{m.domain_method_ns()} <span class="badge badge-info">{m.domain_recommended()}</span></span>
									<span class="method-text">{m.domain_method_ns_text({ root: exampleRoot })}</span>
								</span>
							</label>
							{#if capabilities.cname}
								<label class="method" class:selected={method === 'cname'}>
									<input type="radio" name="method" value="cname" bind:group={method} />
									<span>
										<span class="method-title">{m.domain_method_cname()}</span>
										<span class="method-text">{m.domain_method_cname_text({ root: exampleRoot })}</span>
									</span>
								</label>
							{/if}
						</fieldset>

						<button type="submit" class="primary" disabled={busy !== null}>
							{#if busy === 'connect'}<span class="spin"><Loader2 size={15} /></span> {m.domain_connecting()}{:else}<Globe size={15} /> {m.domain_connect()}{/if}
						</button>
					</form>
				</section>
			{/if}
		{:else}
			<section class="hero hero-{domain.phase === 'live' ? 'ok' : 'warning'}" aria-label={m.domain_state_aria()}>
				<div class="hero-icon">
					{#if domain.phase === 'live'}<Check size={26} />{:else}<Globe size={26} />{/if}
				</div>
				<div class="hero-text">
					<h2 class="hero-title">
						{#if domain.phase === 'live'}
							{m.domain_live({ host: domain.hostname })}
						{:else if domain.phase === 'ready_to_switch'}
							{m.domain_ready({ host: domain.hostname })}
						{:else if domain.phase === 'awaiting_cname'}
							{m.domain_awaiting_cname()}
						{:else}
							{m.domain_awaiting_ns()}
						{/if}
					</h2>
					<p class="hero-meta">
						{domain.method === 'nameservers' ? m.domain_via_ns() : m.domain_via_cname()}
						{#if domain.checkedAt}{m.domain_checked({ date: timeFormat.format(new Date(domain.checkedAt)) })}{/if}
					</p>
				</div>
				{#if domain.phase === 'live'}
					<a class="secondary" href="https://{domain.hostname}" target="_blank" rel="noopener">{m.domain_view_site()}</a>
				{:else}
					<form method="POST" action="?/refresh" use:enhance={track('refresh')}>
						<button type="submit" class="primary" disabled={busy !== null}>
							{#if busy === 'refresh'}<span class="spin"><Loader2 size={15} /></span> {m.domain_checking()}{:else}{m.domain_check_now()}{/if}
						</button>
					</form>
				{/if}
			</section>

			{#if domain.phase === 'awaiting_nameservers' && domain.state.zone}
				<section class="card">
					<h2 class="card-title">{m.domain_step_records()}</h2>
					<p class="card-text">{m.domain_step_records_text({ zone: domain.state.zone.name })}</p>
					{#if !hasDkim}
						<p class="notice notice-warning" role="status">{m.domain_no_dkim()}</p>
					{/if}
					{#if domain.state.records.length}
						<div class="table-wrap">
							<table>
								<thead>
									<tr><th scope="col">{m.domain_col_type()}</th><th scope="col">{m.domain_col_name()}</th><th scope="col">{m.domain_col_value()}</th></tr>
								</thead>
								<tbody>
									{#each domain.state.records as record (record.id ?? `${record.type}${record.name}${record.content}`)}
										<tr class:mail={mailRecords.includes(record)}>
											<td class="mono">{record.type}</td>
											<td class="mono wrap-anywhere">{record.name}</td>
											<td class="mono wrap-anywhere">{recordValue(record)}</td>
										</tr>
									{/each}
								</tbody>
							</table>
						</div>
					{:else}
						<p class="state">{m.domain_no_records()}</p>
					{/if}

					<form method="POST" action="?/import" enctype="multipart/form-data" use:enhance={track('import')} class="import">
						<label class="field">
							<span class="field-label">{m.domain_zone_file()}</span>
							<input name="zonefile" type="file" accept=".txt,.zone,.bind,text/plain" />
						</label>
						<label class="field">
							<span class="field-label">{m.domain_zone_paste()}</span>
							<textarea name="zonetext" rows="4" spellcheck="false" placeholder="{exampleRoot}. 3600 IN MX 1 mx1.mail.ovh.net."></textarea>
						</label>
						<button type="submit" class="secondary" disabled={busy !== null}>
							{#if busy === 'import'}<span class="spin"><Loader2 size={14} /></span> {m.domain_importing()}{:else}<Upload size={14} /> {m.domain_import()}{/if}
						</button>
					</form>
				</section>

				<section class="card">
					<h2 class="card-title">{m.domain_step_ns()}</h2>
					<p class="card-text">{m.domain_step_ns_text()}</p>
					<div class="ns">
						{#if domain.state.zone.originalNameServers.length}
							<div>
								<p class="subtitle">{m.domain_to_remove()}</p>
								<ul class="ns-list">
									{#each domain.state.zone.originalNameServers as server (server)}<li class="mono muted">{server}</li>{/each}
								</ul>
							</div>
						{/if}
						<div>
							<p class="subtitle">{m.domain_to_add()}</p>
							<ul class="ns-list">
								{#each domain.state.zone.nameServers as server (server)}
									<li>
										<span class="mono">{server}</span>
										<button type="button" class="icon-button" onclick={() => copy(server)} aria-label={m.domain_copy({ value: server })}>
											{#if copied === server}<Check size={13} />{:else}<Copy size={13} />{/if}
										</button>
									</li>
								{/each}
							</ul>
						</div>
					</div>
				</section>
			{/if}

			{#if domain.phase === 'ready_to_switch'}
				<section class="card">
					<h2 class="card-title">{m.domain_replace_title()}</h2>
					<p class="card-text">{m.domain_replace_text({ host: domain.hostname })}</p>
					<div class="table-wrap">
						<table>
							<thead>
								<tr><th scope="col">{m.domain_col_name()}</th><th scope="col">{m.domain_col_type()}</th><th scope="col">{m.domain_col_current()}</th></tr>
							</thead>
							<tbody>
								{#each domain.state.targets.filter((target) => !target.attached) as target (target.hostname)}
									{#each target.conflicts as record (record.id)}
										<tr>
											<td class="mono wrap-anywhere">{record.name}</td>
											<td class="mono">{record.type}</td>
											<td class="mono wrap-anywhere">{record.content}</td>
										</tr>
									{/each}
								{/each}
							</tbody>
						</table>
					</div>
					<form method="POST" action="?/switch" use:enhance={track('switch')} class="confirm">
						<label class="checkbox">
							<input type="checkbox" name="confirm" required />
							<span>{m.domain_replace_confirm({ hosts: listFormat.format(domain.state.targets.map((target) => target.hostname)) })}</span>
						</label>
						<button type="submit" class="primary" disabled={busy !== null}>
							{#if busy === 'switch'}<span class="spin"><Loader2 size={15} /></span> {m.domain_switching()}{:else}{m.domain_go_live()}{/if}
						</button>
					</form>
				</section>
			{/if}

			{#if domain.phase === 'awaiting_cname' && domain.state.cname}
				{@const cname = domain.state.cname}
				<section class="card">
					<h2 class="card-title">{m.domain_add_at_host()}</h2>
					{#if provider}
						<p class="card-text">{m.domain_guide_provider({ provider: provider.name })}</p>
						<p class="path mono">{localized(provider, 'dnsPath', locale, dns?.apex ?? '')}</p>
						<p class="guide-link">
							<a href={localized(provider, 'docs', locale, '')} target="_blank" rel="noopener">{m.domain_guide_docs({ provider: provider.name })}</a>
						</p>
					{:else}
						<p class="card-text">{m.domain_guide_generic({ domain: dns?.apex ?? domain.hostname })}</p>
					{/if}
					<div class="table-wrap">
						<table>
							<thead>
								<tr>
									<th scope="col">{m.domain_col_type()}</th><th scope="col">{m.domain_col_name()}</th><th scope="col">{m.domain_col_value()}</th><th
										><span class="sr-only">{m.domain_copy_col()}</span></th
									>
								</tr>
							</thead>
							<tbody>
								<tr>
									<td class="mono">CNAME</td>
									<td class="mono wrap-anywhere">{relativeName(domain.hostname)}</td>
									<td class="mono wrap-anywhere">{cname.target}</td>
									<td>
										<button type="button" class="icon-button" onclick={() => copy(cname.target)} aria-label={m.domain_copy_value()}>
											{#if copied === cname.target}<Check size={13} />{:else}<Copy size={13} />{/if}
										</button>
									</td>
								</tr>
								{#if root?.mode === 'alias'}
									<tr>
										<td class="mono">{provider?.aliasType ?? 'ALIAS'}</td>
										<td class="mono">@</td>
										<td class="mono wrap-anywhere">{cname.target}</td>
										<td>
											<button type="button" class="icon-button" onclick={() => copy(cname.target)} aria-label={m.domain_copy_value()}>
												{#if copied === cname.target}<Check size={13} />{:else}<Copy size={13} />{/if}
											</button>
										</td>
									</tr>
								{/if}
								{#each cname.verification as record (record.name + record.value)}
									<tr>
										<td class="mono">{record.type}</td>
										<td class="mono wrap-anywhere">{relativeName(record.name)}</td>
										<td class="mono wrap-anywhere">{record.value}</td>
										<td>
											<button type="button" class="icon-button" onclick={() => copy(record.value)} aria-label={m.domain_copy_value()}>
												{#if copied === record.value}<Check size={13} />{:else}<Copy size={13} />{/if}
											</button>
										</td>
									</tr>
								{/each}
							</tbody>
						</table>
					</div>
					{#if root?.mode === 'alias'}
						<p class="hint">{m.domain_root_alias({ root: root.hostname })}</p>
					{/if}
					<p class="hint">
						{m.domain_cname_hint({ status: cname.sslStatus === 'active' ? m.domain_cert_active() : m.domain_cert_pending() })}
					</p>
				</section>
			{/if}

			{#if domain.method === 'cname' && root?.mode === 'redirect'}
				<section class="card">
					<h2 class="card-title">{m.domain_root_title({ root: root.hostname })}</h2>
					<p class="card-text">{m.domain_root_redirect({ root: root.hostname })}</p>
					{#if provider}
						<p class="path mono">{localized(provider, 'redirectPath', locale, root.hostname)}</p>
						<p class="guide-link">
							<a href={localized(provider, 'redirectDocs', locale, '')} target="_blank" rel="noopener">{m.domain_guide_docs({ provider: provider.name })}</a>
						</p>
					{/if}
					{#if provider?.redirectHttps === false}
						<p class="notice notice-warning" role="note">{m.domain_root_no_https({ provider: provider.name, root: root.hostname })}</p>
					{:else if provider?.redirectHttps !== true}
						<p class="hint">{m.domain_root_check_https({ root: root.hostname })}</p>
					{/if}
				</section>
			{/if}

			{#if domain.phase === 'live'}
				<section class="card">
					<h2 class="card-title">{m.domain_monitoring()}</h2>
					<ul class="checks">
						<li class="check">
							<span class="check-icon check-{watch.probe && !watch.probe.ok ? 'warning' : 'ok'}" aria-hidden="true">
								{#if watch.probe && !watch.probe.ok}<TriangleAlert size={13} />{:else}<Check size={13} />{/if}
							</span>
							<div>
								<p class="check-title">{m.domain_uptime()}</p>
								<p class="check-text">
									{#if !watch.probe}
										{m.domain_uptime_first()}
									{:else if watch.probe.ok}
										{m.domain_uptime_ok({ ms: watch.probe.ms })}
									{:else}
										{m.domain_uptime_down({ reason: watch.probe.error ?? m.domain_http_status({ status: String(watch.probe.status) }) })}
									{/if}
								</p>
							</div>
						</li>
						<li class="check">
							<span
								class="check-icon check-{watch.expiresAt && daysUntil(watch.expiresAt) <= 30 ? 'warning' : watch.rdapError ? 'warning' : 'ok'}"
								aria-hidden="true"
							>
								{#if (watch.expiresAt && daysUntil(watch.expiresAt) <= 30) || watch.rdapError}<TriangleAlert size={13} />{:else}<Check size={13} />{/if}
							</span>
							<div>
								<p class="check-title">{m.domain_expiry()}</p>
								<p class="check-text">
									{#if watch.expiresAt}
										{watch.registrar
											? m.domain_expiry_on_at({ date: dateFormat.format(new Date(watch.expiresAt)), registrar: watch.registrar })
											: m.domain_expiry_on({ date: dateFormat.format(new Date(watch.expiresAt)) })}
									{:else if watch.rdapError}
										{domainIssueText(watch.rdapError, locale)}
									{:else}
										{m.domain_expiry_pending()}
									{/if}
								</p>
							</div>
						</li>
						{#if domain.method === 'nameservers'}
							<li class="check">
								<span class="check-icon check-ok" aria-hidden="true"><Check size={13} /></span>
								<div>
									<p class="check-title">{m.domain_nameservers()}</p>
									<p class="check-text">
										{m.domain_alert_change({ value: watch.nameServers?.length ? watch.nameServers.join(', ') : m.domain_reread() })}
									</p>
								</div>
							</li>
						{/if}
						<li class="check">
							<span class="check-icon check-ok" aria-hidden="true"><Check size={13} /></span>
							<div>
								<p class="check-title">{m.domain_mx()}</p>
								<p class="check-text">
									{m.domain_alert_change({
										value: watch.mx
											? watch.mx.length
												? watch.mx.map((server) => server.replace(/^\d+\s+/, '')).join(', ')
												: m.domain_no_mx()
											: m.domain_reread()
									})}
								</p>
							</div>
						</li>
					</ul>
					<p class="hint">{m.domain_alerts_hint()}</p>
				</section>
			{/if}

			<section class="card card-danger">
				<h2 class="card-title">{m.domain_disconnect_title({ host: domain.hostname })}</h2>
				<p class="card-text">
					{m.domain_disconnect_text()}
					{#if domain.replaced.length}{m.domain_disconnect_restore()}{/if}
					{#if domain.method === 'nameservers' && domain.phase !== 'awaiting_nameservers'}{m.domain_disconnect_dns()}{/if}
				</p>
				<form method="POST" action="?/disconnect" use:enhance={track('disconnect')} class="confirm">
					<label class="checkbox">
						<input type="checkbox" name="confirm" required />
						<span>{m.domain_disconnect_confirm({ host: domain.hostname })}</span>
					</label>
					<button type="submit" class="danger" disabled={busy !== null}>
						{#if busy === 'disconnect'}<span class="spin"><Loader2 size={14} /></span> {m.domain_disconnecting()}{:else}{m.domain_disconnect()}{/if}
					</button>
				</form>
			</section>
		{/if}
	{/if}
</div>

<style>
	.wrap {
		display: flex;
		flex-direction: column;
		gap: 16px;
		padding: 32px 40px 64px;
		max-width: 1080px;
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

	.hero-error .hero-icon {
		color: var(--color-error);
		background: color-mix(in srgb, var(--color-error) 12%, transparent);
	}

	.hero-pending .hero-icon {
		color: var(--color-text-secondary);
		background: var(--color-bg-tertiary);
	}

	.hero-actions {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 8px;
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
		overflow-wrap: anywhere;
	}

	.hero-meta {
		margin: 0;
		font-size: 13px;
		line-height: 1.5;
		color: var(--color-text-secondary);
	}

	.card {
		padding: 24px;
		min-width: 0;
		border-radius: 16px;
		border: 1px solid var(--color-border);
		background: var(--color-bg-primary);
	}

	.card-danger {
		border-color: color-mix(in srgb, var(--color-error) 30%, var(--color-border));
	}

	.card-title {
		margin: 0 0 16px;
		font-size: 15px;
		font-weight: 650;
		letter-spacing: -0.01em;
		color: var(--color-text-primary);
		overflow-wrap: anywhere;
	}

	.card-text {
		margin: -8px 0 16px;
		max-width: 760px;
		font-size: 13px;
		line-height: 1.6;
		color: var(--color-text-secondary);
	}

	.connect,
	.import,
	.confirm {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 16px;
		max-width: 680px;
	}

	.table-wrap + .confirm {
		margin-top: 20px;
	}

	.import {
		margin-top: 20px;
		padding-top: 20px;
		border-top: 1px solid var(--color-border);
	}

	.field {
		display: flex;
		flex-direction: column;
		gap: 6px;
		width: 100%;
	}

	.field-label {
		font-size: 12.5px;
		font-weight: 600;
		color: var(--color-text-primary);
	}

	.field input[type='text'],
	.field textarea {
		width: 100%;
		padding: 10px 12px;
		border-radius: 10px;
		border: 1px solid var(--color-border);
		background: var(--color-bg-primary);
		color: var(--color-text-primary);
		font: 400 14px/1.4 ui-sans-serif, system-ui, sans-serif;
	}

	.field textarea {
		font: 400 12.5px/1.5 ui-monospace, monospace;
		resize: vertical;
	}

	.field input[type='file'] {
		font-size: 13px;
		color: var(--color-text-secondary);
	}

	.field input:focus-visible,
	.field textarea:focus-visible {
		outline: 2px solid var(--color-border-focus);
		outline-offset: 1px;
	}

	.methods {
		display: flex;
		flex-direction: column;
		gap: 8px;
		width: 100%;
		margin: 0;
		padding: 0;
		border: none;
	}

	.methods legend {
		margin-bottom: 6px;
	}

	.method {
		display: flex;
		align-items: flex-start;
		gap: 12px;
		padding: 14px 16px;
		border-radius: 12px;
		border: 1px solid var(--color-border);
		cursor: pointer;
		transition: border-color 180ms ease, background 180ms ease;
	}

	.method.selected {
		border-color: var(--color-primary);
		background: color-mix(in srgb, var(--color-primary) 5%, transparent);
	}

	.method input {
		margin-top: 3px;
		accent-color: var(--color-primary);
	}

	.method-title {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 8px;
		font-size: 13.5px;
		font-weight: 600;
		color: var(--color-text-primary);
	}

	.method-text {
		display: block;
		margin-top: 4px;
		font-size: 12.5px;
		line-height: 1.55;
		color: var(--color-text-secondary);
	}

	.checkbox {
		display: flex;
		align-items: flex-start;
		gap: 10px;
		font-size: 13px;
		line-height: 1.5;
		color: var(--color-text-primary);
		cursor: pointer;
	}

	.checkbox input {
		margin-top: 3px;
		accent-color: var(--color-primary);
	}

	.primary,
	.secondary,
	.danger {
		display: inline-flex;
		align-items: center;
		gap: 8px;
		border-radius: 999px;
		font: 600 13px/1 ui-sans-serif, system-ui, sans-serif;
		text-decoration: none;
		cursor: pointer;
		transition: opacity 180ms ease, transform 180ms ease, background 180ms ease;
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

	.danger {
		padding: 9px 16px;
		border: 1px solid color-mix(in srgb, var(--color-error) 40%, transparent);
		background: transparent;
		color: var(--color-error);
	}

	.primary:hover:not(:disabled) {
		opacity: 0.9;
	}

	.secondary:hover:not(:disabled) {
		background: var(--color-bg-tertiary);
	}

	.danger:hover:not(:disabled) {
		background: color-mix(in srgb, var(--color-error) 8%, transparent);
	}

	.primary:active:not(:disabled),
	.secondary:active:not(:disabled),
	.danger:active:not(:disabled) {
		transform: scale(0.98);
	}

	.primary:disabled,
	.secondary:disabled,
	.danger:disabled {
		opacity: 0.5;
		cursor: not-allowed;
	}

	.primary:focus-visible,
	.secondary:focus-visible,
	.danger:focus-visible,
	.icon-button:focus-visible {
		outline: 2px solid var(--color-border-focus);
		outline-offset: 2px;
	}

	.icon-button {
		display: inline-grid;
		place-items: center;
		width: 26px;
		height: 26px;
		border: 1px solid var(--color-border);
		border-radius: 8px;
		background: var(--color-bg-primary);
		color: var(--color-text-secondary);
		cursor: pointer;
	}

	.icon-button:hover {
		color: var(--color-text-primary);
		background: var(--color-bg-tertiary);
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

	.notice-warning {
		margin-bottom: 16px;
		border-color: color-mix(in srgb, var(--color-warning) 35%, transparent);
		background: color-mix(in srgb, var(--color-warning) 8%, transparent);
		color: var(--color-text-primary);
		font-size: 13px;
	}

	.state,
	.hint {
		margin: 0;
		font-size: 13px;
		line-height: 1.6;
		color: var(--color-text-secondary);
	}

	.hint {
		margin-top: 12px;
		font-size: 12.5px;
	}

	.subtitle {
		margin: 0 0 8px;
		font-size: 12.5px;
		font-weight: 600;
		color: var(--color-text-secondary);
	}

	.ns {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
		gap: 16px 32px;
	}

	.ns-list {
		display: flex;
		flex-direction: column;
		gap: 8px;
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.ns-list li {
		display: flex;
		align-items: center;
		gap: 10px;
	}

	.muted {
		color: var(--color-text-muted);
		text-decoration: line-through;
	}

	.badge {
		flex: none;
		padding: 3px 9px;
		border-radius: 999px;
		font-size: 11.5px;
		font-weight: 600;
		white-space: nowrap;
	}

	.badge-info {
		color: var(--color-text-secondary);
		background: var(--color-bg-tertiary);
	}

	.checks {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
		gap: 12px;
		margin: 0;
		padding: 0;
		list-style: none;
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

	.check-warning {
		color: var(--color-warning);
		background: color-mix(in srgb, var(--color-warning) 16%, transparent);
	}

	.check-error {
		color: var(--color-error);
		background: color-mix(in srgb, var(--color-error) 12%, transparent);
	}

	.level {
		margin-left: 6px;
		padding: 2px 8px;
		border-radius: 999px;
		font-size: 11px;
		font-weight: 600;
		vertical-align: 1px;
		white-space: nowrap;
	}

	.level-ok {
		color: var(--color-success);
		background: color-mix(in srgb, var(--color-success) 12%, transparent);
	}

	.level-warning {
		color: var(--color-warning);
		background: color-mix(in srgb, var(--color-warning) 14%, transparent);
	}

	.level-error {
		color: var(--color-error);
		background: color-mix(in srgb, var(--color-error) 10%, transparent);
	}

	.check-detail {
		margin: 6px 0 0;
		color: var(--color-text-muted);
		overflow-wrap: anywhere;
	}

	.check-title {
		margin: 0;
		font-size: 13.5px;
		font-weight: 600;
		color: var(--color-text-primary);
	}

	.check-text {
		margin: 4px 0 0;
		font-size: 12.5px;
		line-height: 1.55;
		color: var(--color-text-secondary);
		overflow-wrap: anywhere;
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

	tr.mail td {
		background: color-mix(in srgb, var(--color-primary) 5%, transparent);
	}

	.mono {
		font-family: ui-monospace, monospace;
		font-size: 12px;
	}

	.path {
		margin: 0 0 8px;
		padding: 10px 12px;
		border-radius: 10px;
		background: var(--color-bg-secondary);
		color: var(--color-text-primary);
		line-height: 1.6;
		overflow-wrap: anywhere;
	}

	.guide-link {
		margin: 0 0 16px;
		font-size: 13px;
	}

	.guide-link a {
		color: var(--color-text-primary);
		text-decoration: underline;
		text-underline-offset: 2px;
	}

	.wrap-anywhere {
		overflow-wrap: anywhere;
	}

	.sr-only {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip: rect(0 0 0 0);
		white-space: nowrap;
	}

	@media (max-width: 768px) {
		.wrap {
			padding: 24px 16px 48px;
		}

		.hero,
		.card {
			padding: 20px 16px;
		}

		.hero form,
		.hero .primary,
		.hero .secondary,
		.hero-actions {
			width: 100%;
			justify-content: center;
		}
	}
</style>
