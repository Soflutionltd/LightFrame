<!--
  LIGHTFRAME — Réglages > E-mails : serveur SMTP utilisé pour tous les e-mails de l'instance
  (codes de connexion, invitations, demandes, commentaires, alertes).
-->
<script lang="ts">
	import { untrack } from 'svelte';
	import { page } from '$app/state';
	import { enhance } from '$app/forms';
	import { AppTopbar } from '#lib/components/app/index.js';
	import { Loader2, Mail, Save, Trash2 } from '#lib/components/icons.js';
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
	let busy = $state<'save' | 'test' | 'remove' | null>(null);

	/** Le port suit la sécurité choisie tant qu'on n'a pas saisi un port à soi. */
	function pickSecurity(next: 'tls' | 'starttls') {
		if ((security === 'tls' && port === '465') || (security === 'starttls' && port === '587')) port = next === 'tls' ? '465' : '587';
		security = next;
	}

	function submit(kind: 'save' | 'test' | 'remove'): SubmitFunction {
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
		{:else if data.resend}
			{m.smtp_status_resend()}
		{:else}
			{m.smtp_status_none()}
		{/if}
	</p>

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
