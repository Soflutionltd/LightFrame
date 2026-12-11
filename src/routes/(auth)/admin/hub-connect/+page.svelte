<!--
  LIGHTFRAME — Consent page for 1-click Hub connection (`/admin/hub-connect`).
-->
<script lang="ts">
	import { ShieldCheck } from '#lib/components/icons.js';
	import { m } from '#lib/paraglide/messages.js';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	let selectedSiteId = $state('');
	let allowSso = $state(true);

	$effect(() => {
		if (!selectedSiteId && data.sites.length > 0) {
			selectedSiteId = data.sites[0].id;
		}
	});
</script>

<svelte:head>
	<title>{m.hub_connect_title()} | Lightframe</title>
	<meta name="robots" content="noindex, nofollow" />
</svelte:head>

<div class="hub-connect-card">
	<div class="hub-connect-head">
		<div class="hub-connect-icon">
			<ShieldCheck size={20} />
		</div>
		<div>
			<h1>{m.hub_connect_title()}</h1>
			{#if data.valid}
				<p>{m.hub_connect_subtitle({ hub: data.hubName })}</p>
			{/if}
		</div>
	</div>

	{#if !data.valid}
		<p class="hub-connect-alert">{m.hub_connect_invalid_request()}</p>
	{:else if data.sites.length === 0}
		<p class="hub-connect-alert">{m.hub_connect_no_admin_site()}</p>
	{:else}
		<dl class="hub-connect-meta">
			<div>
				<dt>{m.hub_connect_origin_label()}</dt>
				<dd class="mono">{data.hubHost}</dd>
			</div>
			<div>
				<dt>{m.hub_connect_account_label()}</dt>
				<dd>{data.userEmail}</dd>
			</div>
		</dl>

		<form method="POST" action="?/approve" class="hub-connect-form">
			{#if data.sites.length === 1}
				<input type="hidden" name="siteId" value={data.sites[0].id} />
				<div class="hub-connect-field">
					<span class="label">{m.hub_connect_site_label()}</span>
					<div class="site-pill">{data.sites[0].name}</div>
				</div>
			{:else}
				<label class="hub-connect-field">
					<span class="label">{m.hub_connect_site_label()}</span>
					<select name="siteId" bind:value={selectedSiteId} required>
						{#each data.sites as site (site.id)}
							<option value={site.id}>{site.name}</option>
						{/each}
					</select>
				</label>
			{/if}

			<label class="hub-connect-checkbox">
				<input type="checkbox" checked={allowSso} onchange={(e) => (allowSso = e.currentTarget.checked)} />
				<input type="hidden" name="allowSso" value={allowSso ? 'on' : 'off'} />
				<span>{m.hub_connect_allow_sso()}</span>
			</label>

			<div class="hub-connect-actions">
				<button type="submit" formaction="?/cancel" class="btn-secondary">
					{m.hub_connect_cancel()}
				</button>
				<button type="submit" class="btn-primary">
					{m.hub_connect_approve()}
				</button>
			</div>
		</form>
	{/if}
</div>

<style>
	.hub-connect-card {
		width: 100%;
		max-width: 440px;
		background: #ffffff;
		border: 1px solid #e4e4e7;
		border-radius: 16px;
		padding: 28px;
		box-shadow: 0 10px 30px -15px rgba(0, 0, 0, 0.08);
	}
	.hub-connect-head {
		display: flex;
		align-items: flex-start;
		gap: 12px;
		margin-bottom: 20px;
	}
	.hub-connect-icon {
		width: 40px;
		height: 40px;
		border-radius: 12px;
		background: #141416;
		color: #ffffff;
		display: grid;
		place-items: center;
		flex-shrink: 0;
	}
	h1 {
		margin: 0;
		font-size: 16px;
		font-weight: 600;
		color: #141416;
	}
	.hub-connect-head p {
		margin: 4px 0 0;
		font-size: 13px;
		line-height: 1.5;
		color: #52525b;
	}
	.hub-connect-meta {
		margin: 0 0 20px;
		padding: 12px 14px;
		border-radius: 12px;
		background: #f4f4f5;
		display: grid;
		gap: 8px;
	}
	.hub-connect-meta div {
		display: flex;
		justify-content: space-between;
		gap: 12px;
		font-size: 12px;
	}
	.hub-connect-meta dt {
		color: #71717a;
	}
	.hub-connect-meta dd {
		margin: 0;
		font-weight: 500;
		color: #18181b;
		text-align: right;
	}
	.mono {
		font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
	}
	.hub-connect-form {
		display: grid;
		gap: 16px;
	}
	.hub-connect-field {
		display: grid;
		gap: 6px;
	}
	.hub-connect-field .label {
		font-size: 12px;
		font-weight: 500;
		color: #3f3f46;
	}
	.site-pill,
	select {
		width: 100%;
		padding: 9px 12px;
		border-radius: 10px;
		border: 1px solid #d4d4d8;
		background: #ffffff;
		font-size: 13px;
		color: #141416;
	}
	.hub-connect-checkbox {
		display: flex;
		align-items: flex-start;
		gap: 10px;
		font-size: 12px;
		line-height: 1.5;
		color: #3f3f46;
		cursor: pointer;
	}
	.hub-connect-checkbox input[type='checkbox'] {
		margin-top: 2px;
	}
	.hub-connect-actions {
		display: flex;
		justify-content: flex-end;
		gap: 10px;
		margin-top: 4px;
	}
	.btn-primary,
	.btn-secondary {
		padding: 9px 16px;
		border-radius: 10px;
		font-size: 13px;
		font-weight: 500;
		cursor: pointer;
		border: 1px solid transparent;
	}
	.btn-primary {
		background: #141416;
		color: #ffffff;
	}
	.btn-primary:hover {
		background: #27272a;
	}
	.btn-secondary {
		background: #ffffff;
		border-color: #d4d4d8;
		color: #3f3f46;
	}
	.btn-secondary:hover {
		background: #f4f4f5;
	}
	.hub-connect-alert {
		margin: 0;
		padding: 12px 14px;
		border-radius: 10px;
		background: #fef3c7;
		border: 1px solid #fde68a;
		color: #92400e;
		font-size: 13px;
		line-height: 1.5;
	}
</style>
