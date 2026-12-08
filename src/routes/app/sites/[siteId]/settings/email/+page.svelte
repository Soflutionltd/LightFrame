<!--
  LIGHTFRAME — Réglages > E-mails : compte Resend connecté (bouton « Connecter Resend ») ou serveur
  SMTP, utilisés pour tous les e-mails de l'instance (codes de connexion, invitations, demandes,
  commentaires, alertes).
-->
<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { replaceState } from '$app/navigation';
	import { page } from '$app/state';
	import { enhance } from '$app/forms';
	import { AppTopbar } from '#lib/components/app/index.js';
	import { CircleCheck, ExternalLink, Loader2, Mail, RefreshCw, Save, Trash2, TriangleAlert } from '#lib/components/icons.js';
	import { ui } from '#lib/stores/ui.svelte.js';
	import { m } from '#lib/paraglide/messages.js';
	import type { PageData, SubmitFunction } from './$types';

	let { data }: { data: PageData } = $props();

	let siteId = $derived(page.params.siteId ?? '');
	const initial = untrack(() => data.smtp);
	let host = $state(initial?.host ?? '');
	let port = $state(String(initial?.port ?? 587));
	let security = $state<'tls' | 'starttls'>(initial?.security ?? 'starttls');
	let username = $state(initial?.username ?? '');
	let fromEmail = $state(initial?.fromEmail ?? '');
	let fromName = $state(initial?.fromName ?? '');
	let busy = $state<'save' | 'test' | 'remove' | 'resendCheck' | 'resendDisconnect' | null>(null);
	let connection = $derived(data.connection);
	let domain = $derived(connection?.domain ?? null);
	let ready = $derived(Boolean(connection && !connection.revoked && domain?.status === 'verified'));

	// Retour de Resend : le serveur rouvre cette page avec ?resend=connected, denied ou error.
	onMount(() => {
		const outcome = page.url.searchParams.get('resend');
		if (!outcome) return;
		if (outcome === 'connected') ui.success(m.resend_connected_toast());
		else ui.error(outcome === 'denied' ? m.resend_err_denied() : m.resend_err_callback());
		const clean = new URL(page.url.href);
		clean.searchParams.delete('resend');
		replaceState(clean, page.state);
	});

	function statusLabel(status: string): string {
		if (status === 'verified') return m.resend_status_verified();
		if (status === 'failed' || status === 'partially_failed') return m.resend_status_failed();
		return m.resend_status_pending();
	}

	/** Le port suit la sécurité choisie tant qu'on n'a pas saisi un port à soi. */
	function pickSecurity(next: 'tls' | 'starttls') {
		if ((security === 'tls' && port === '465') || (security === 'starttls' && port === '587')) port = next === 'tls' ? '465' : '587';
		security = next;
	}

	function submit(kind: 'save' | 'test' | 'remove' | 'resendCheck' | 'resendDisconnect'): SubmitFunction {
		return () => {
			busy = kind;
			return async ({ result, update }) => {
				busy = null;
				if (result.type === 'failure') {
					ui.error(typeof result.data?.message === 'string' ? result.data.message : m.smtp_test_failed());
					return;
				}
				if (result.type === 'error') {
					ui.error(result.error instanceof Error ? result.error.message : m.smtp_test_failed());
					return;
				}
				if (kind === 'save') ui.success(m.smtp_saved());
				if (kind === 'remove') ui.success(m.smtp_removed());
				if (kind === 'resendCheck') ui.success(m.resend_checked());
				if (kind === 'resendDisconnect') ui.success(m.resend_disconnected());
				if (kind === 'test' && result.type === 'success' && result.data && 'tested' in result.data) ui.success(m.smtp_test_sent({ email: String(result.data.tested) }));
				await update({ reset: false });
			};
		};
	}
</script>

<svelte:head>
	<title>{m.smtp_title()} — Lightframe</title>
</svelte:head>

<AppTopbar title={m.smtp_title()} description={m.smtp_description()} {siteId} siteSlug={data.siteSlug} monoSite={data.monoSite} />

<div class="wrap">
	<p class="status" class:ok={Boolean(data.smtp)}>
		<Mail size={16} />
		{#if data.smtp}
			{m.smtp_status_smtp({ host: data.smtp.host })}
		{:else if ready && domain}
			{m.smtp_status_resend_connect({ domain: domain.name })}
		{:else if data.resend}
			{m.smtp_status_resend()}
		{:else}
			{m.smtp_status_none()}
		{/if}
	</p>

	<section class="card resend" aria-labelledby="resend-title">
		<div class="card-head">
			<h2 id="resend-title">{m.resend_title()}</h2>
			<span class="badge">{m.resend_badge()}</span>
		</div>

		{#if !connection || connection.revoked}
			<p class="help first">{connection?.revoked ? m.resend_revoked() : m.resend_intro()}</p>
			{#if data.plannedDomain}
				<p class="note">{m.resend_planned({ domain: data.plannedDomain })}</p>
			{:else}
				<p class="note warn"><TriangleAlert size={15} /> {m.resend_no_domain()}</p>
			{/if}
			<!-- Formulaire classique : la réponse est une redirection vers Resend. -->
			<form method="POST" action="?/resendConnect" class="actions">
				<button type="submit" class="btn primary" disabled={busy !== null}>
					<ExternalLink size={15} />
					{connection?.revoked ? m.resend_reconnect() : m.resend_connect()}
				</button>
			</form>
		{:else}
			{#if ready && domain}
				<p class="note ok"><CircleCheck size={15} /> {m.resend_ready({ domain: domain.name })}</p>
			{:else if domain}
				<p class="note">
					<span class="pill" class:fail={domain.status === 'failed' || domain.status === 'partially_failed'}>{statusLabel(domain.status)}</span>
					{domain.dns === 'written' ? m.resend_dns_written({ domain: domain.name }) : m.resend_dns_provider({ domain: domain.name })}
				</p>
				{#if domain.records.length}
					<details class="records">
						<summary>{m.resend_records()}</summary>
						<table>
							<tbody>
								{#each domain.records as record (`${record.type}:${record.name}`)}
									<tr>
										<td>{record.type}</td>
										<td class="mono">{record.name}</td>
										<td class="mono value">{record.priority !== undefined ? `${record.priority} ` : ''}{record.value}</td>
										<td>{statusLabel(record.status)}</td>
									</tr>
								{/each}
							</tbody>
						</table>
					</details>
				{/if}
			{:else}
				<p class="note">{m.resend_connected_no_domain()}</p>
			{/if}
			{#if connection.lastError}
				<p class="note warn"><TriangleAlert size={15} /> {m.resend_last_error({ error: connection.lastError })}</p>
			{/if}
			<div class="row-actions">
				{#if domain && !ready && domain.dns === 'provider'}
					<a class="btn primary" href={`https://resend.com/domains/${encodeURIComponent(domain.id)}`} target="_blank" rel="noopener noreferrer">
						<ExternalLink size={15} />
						{m.resend_open_domain()}
					</a>
				{/if}
				{#if !ready}
					<form method="POST" action="?/resendCheck" use:enhance={submit('resendCheck')}>
						<button type="submit" class="btn" disabled={busy !== null}>
							{#if busy === 'resendCheck'}<Loader2 size={15} class="spin" />{:else}<RefreshCw size={15} />{/if}
							{domain ? m.resend_check() : m.resend_declare()}
						</button>
					</form>
				{:else if !data.smtp}
					<form method="POST" action="?/test" use:enhance={submit('test')}>
						<button type="submit" class="btn" disabled={busy !== null}>
							{#if busy === 'test'}<Loader2 size={15} class="spin" />{:else}<Mail size={15} />{/if}
							{m.smtp_test()}
						</button>
					</form>
				{/if}
				<form
					method="POST"
					action="?/resendDisconnect"
					use:enhance={(input) => {
						if (!confirm(m.resend_disconnect_confirm())) {
							input.cancel();
							return;
						}
						return submit('resendDisconnect')(input);
					}}
				>
					<button type="submit" class="btn danger" disabled={busy !== null}><Trash2 size={15} /> {m.resend_disconnect()}</button>
				</form>
			</div>
		{/if}
	</section>

	<h2 class="section-title">{m.smtp_section_title()}</h2>

	<form method="POST" action="?/save" class="card" use:enhance={submit('save')}>
		<div class="grid">
			<label class="field wide">
				<span class="label">{m.smtp_host()}</span>
				<input name="host" bind:value={host} required placeholder="smtp.exemple.fr" autocomplete="off" spellcheck="false" />
			</label>
			<fieldset class="field">
				<legend class="label">{m.smtp_security()}</legend>
				<div class="segmented">
					<label class:active={security === 'starttls'}>
						<input type="radio" name="security" value="starttls" checked={security === 'starttls'} onchange={() => pickSecurity('starttls')} />
						STARTTLS
					</label>
					<label class:active={security === 'tls'}>
						<input type="radio" name="security" value="tls" checked={security === 'tls'} onchange={() => pickSecurity('tls')} />
						TLS
					</label>
				</div>
			</fieldset>
			<label class="field">
				<span class="label">{m.smtp_port()}</span>
				<input name="port" bind:value={port} required inputmode="numeric" pattern="[0-9]*" />
			</label>
			<label class="field">
				<span class="label">{m.smtp_username()}</span>
				<input name="username" bind:value={username} required autocomplete="off" spellcheck="false" />
			</label>
			<label class="field">
				<span class="label">{m.smtp_password()}</span>
				<input name="password" type="password" autocomplete="new-password" placeholder={data.smtp?.hasPassword ? m.smtp_password_kept() : ''} required={!data.smtp?.hasPassword} />
			</label>
			<label class="field">
				<span class="label">{m.smtp_from_email()}</span>
				<input name="fromEmail" type="email" bind:value={fromEmail} required placeholder="noreply@exemple.fr" />
			</label>
			<label class="field">
				<span class="label">{m.smtp_from_name()}</span>
				<input name="fromName" bind:value={fromName} maxlength="80" placeholder={data.siteName} />
			</label>
		</div>
		<p class="help">{m.smtp_help()}</p>
		<div class="actions">
			<button type="submit" class="btn primary" disabled={busy !== null}>
				{#if busy === 'save'}<Loader2 size={15} class="spin" />{:else}<Save size={15} />{/if}
				{m.smtp_save()}
			</button>
		</div>
	</form>

	{#if data.smtp}
		<div class="row-actions">
			<form method="POST" action="?/test" use:enhance={submit('test')}>
				<button type="submit" class="btn" disabled={busy !== null}>
					{#if busy === 'test'}<Loader2 size={15} class="spin" />{:else}<Mail size={15} />{/if}
					{m.smtp_test()}
				</button>
			</form>
			<form
				method="POST"
				action="?/remove"
				use:enhance={(input) => {
					if (!confirm(m.smtp_remove_confirm())) {
						input.cancel();
						return;
					}
					return submit('remove')(input);
				}}
			>
				<button type="submit" class="btn danger" disabled={busy !== null}><Trash2 size={15} /> {m.smtp_remove()}</button>
			</form>
		</div>
	{/if}
</div>

<style>
	.wrap {
		max-width: 820px;
		padding: 32px 40px 64px;
	}

	.status {
		display: flex;
		align-items: center;
		gap: 8px;
		margin: 0 0 20px;
		padding: 12px 16px;
		border: 1px solid var(--color-border);
		border-radius: 12px;
		font-size: 14px;
		color: var(--color-text-secondary);
	}

	.status.ok {
		color: var(--color-text-primary);
	}

	.resend {
		margin-bottom: 28px;
	}

	.card-head {
		display: flex;
		align-items: center;
		gap: 10px;
	}

	.card-head h2,
	.section-title {
		margin: 0;
		font-size: 15px;
		font-weight: 600;
	}

	.section-title {
		margin: 0 0 12px;
	}

	.badge,
	.pill {
		padding: 2px 8px;
		border-radius: 999px;
		font-size: 11.5px;
		font-weight: 600;
		background: color-mix(in srgb, var(--color-primary) 12%, transparent);
		color: var(--color-primary);
	}

	.pill {
		margin-right: 6px;
	}

	.pill.fail {
		background: color-mix(in srgb, var(--color-error) 12%, transparent);
		color: var(--color-error);
	}

	.help.first {
		margin-top: 10px;
	}

	.note {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: 6px;
		margin: 12px 0 0;
		font-size: 13.5px;
		line-height: 1.55;
	}

	.note.ok {
		color: var(--color-success, var(--color-text-primary));
	}

	.note.warn {
		color: var(--color-error);
	}

	.records {
		margin-top: 12px;
		font-size: 12.5px;
	}

	.records summary {
		cursor: pointer;
		color: var(--color-text-secondary);
	}

	.records table {
		width: 100%;
		margin-top: 8px;
		border-collapse: collapse;
		table-layout: fixed;
	}

	.records td {
		padding: 6px 8px 6px 0;
		border-top: 1px solid var(--color-border);
		vertical-align: top;
	}

	.records .mono {
		font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
		overflow-wrap: anywhere;
	}

	.records .value {
		width: 45%;
	}

	a.btn {
		text-decoration: none;
	}

	.card {
		padding: 24px;
		border: 1px solid var(--color-border);
		border-radius: 16px;
		background: var(--color-bg-primary);
	}

	.grid {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 16px;
	}

	.wide {
		grid-column: 1 / -1;
	}

	.field {
		display: flex;
		flex-direction: column;
		gap: 6px;
		margin: 0;
		padding: 0;
		border: 0;
		min-width: 0;
	}

	.label {
		font-size: 13px;
		font-weight: 600;
	}

	.field input:not([type='radio']) {
		padding: 10px 12px;
		border: 1px solid var(--color-border);
		border-radius: 10px;
		background: var(--color-bg-primary);
		color: var(--color-text-primary);
		font: inherit;
		font-size: 14px;
	}

	.segmented {
		display: flex;
		gap: 6px;
	}

	.segmented label {
		flex: 1;
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 6px;
		padding: 10px 12px;
		border: 1px solid var(--color-border);
		border-radius: 10px;
		font-size: 13px;
		font-weight: 600;
		cursor: pointer;
	}

	.segmented label.active {
		border-color: var(--color-primary);
		color: var(--color-primary);
	}

	.segmented input {
		position: absolute;
		opacity: 0;
		pointer-events: none;
	}

	.help {
		margin: 16px 0 0;
		font-size: 12.5px;
		line-height: 1.55;
		color: var(--color-text-secondary);
	}

	.actions,
	.row-actions {
		display: flex;
		flex-wrap: wrap;
		gap: 10px;
		margin-top: 16px;
	}

	.btn {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		padding: 10px 16px;
		border: 1px solid var(--color-border);
		border-radius: 10px;
		background: transparent;
		color: var(--color-text-primary);
		font-size: 13px;
		font-weight: 600;
		cursor: pointer;
	}

	.btn:disabled {
		opacity: 0.6;
		cursor: default;
	}

	.btn.primary {
		border-color: var(--color-primary);
		background: var(--color-primary);
		color: var(--color-on-primary);
	}

	.btn.danger {
		color: var(--color-error);
	}

	.btn :global(.spin) {
		animation: spin 1s linear infinite;
	}

	@keyframes spin {
		to {
			transform: rotate(360deg);
		}
	}

	@media (max-width: 640px) {
		.wrap {
			padding: 24px 20px 48px;
		}

		.grid {
			grid-template-columns: 1fr;
		}
	}
</style>
