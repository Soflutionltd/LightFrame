<!--
  LIGHTFRAME — Agency Hub connections card inside Site Security.
  Generates 10-minute one-time pairing codes and lets admins/owners toggle SSO or revoke Hub links.
-->
<script lang="ts">
	import { Check, Copy, KeyRound, Link, Loader2, Unlink } from '#lib/components/icons.js';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/i18n.js';

	export interface HubLinkItem {
		id: string;
		hubName: string;
		hubOrigin: string | null;
		userId: string;
		userName: string | null;
		userEmail: string | null;
		effectiveRole: string | null;
		canRevoke: boolean;
		allowSso: boolean;
		lastSeenAt: string | null;
		lastPushedAt: string | null;
		lastPushError: string | null;
		createdAt: string;
	}

	let {
		siteId,
		initialLinks
	}: {
		siteId: string;
		initialLinks: HubLinkItem[];
	} = $props();

	let links = $state<HubLinkItem[]>([]);
	$effect(() => {
		links = initialLinks;
	});

	let hubLabel = $state('');
	let allowSsoOnCreate = $state(true);
	let generating = $state(false);
	let pairingCode = $state<string | null>(null);
	let copied = $state(false);
	let busyLinkId = $state<string | null>(null);
	let errorMessage = $state<string | null>(null);

	const locale = getLocale();

	function roleLabel(role: string | null): string {
		if (role === 'owner') return m.role_owner();
		if (role === 'admin') return m.role_admin();
		if (role === 'editor') return m.role_editor();
		if (role === 'author') return m.role_author();
		return m.role_admin();
	}

	function formatDate(iso: string): string {
		return new Intl.DateTimeFormat(locale, {
			day: 'numeric',
			month: 'short',
			hour: '2-digit',
			minute: '2-digit'
		}).format(new Date(iso));
	}

	async function generateCode(): Promise<void> {
		generating = true;
		errorMessage = null;
		copied = false;
		try {
			const res = await fetch('/api/hub/v1/pair/create', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({
					siteId,
					hubLabel: hubLabel.trim(),
					allowSso: allowSsoOnCreate
				})
			});
			if (!res.ok) {
				errorMessage = m.sec_hub_err_generic();
				return;
			}
			const payload = (await res.json()) as { code: string };
			pairingCode = payload.code;
			hubLabel = '';
		} catch {
			errorMessage = m.sec_hub_err_generic();
		} finally {
			generating = false;
		}
	}

	async function copyCode(): Promise<void> {
		if (!pairingCode) return;
		try {
			await navigator.clipboard.writeText(pairingCode);
			copied = true;
			setTimeout(() => {
				copied = false;
			}, 2500);
		} catch {
			// Fallback ignored if clipboard blocked
		}
	}

	async function toggleSso(link: HubLinkItem): Promise<void> {
		busyLinkId = link.id;
		errorMessage = null;
		const next = !link.allowSso;
		try {
			const res = await fetch(`/api/sites/${encodeURIComponent(siteId)}/hub-links/${encodeURIComponent(link.id)}`, {
				method: 'PATCH',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ allowSso: next })
			});
			if (!res.ok) {
				errorMessage = m.sec_hub_err_generic();
				return;
			}
			links = links.map((item) => (item.id === link.id ? { ...item, allowSso: next } : item));
		} catch {
			errorMessage = m.sec_hub_err_generic();
		} finally {
			busyLinkId = null;
		}
	}

	async function revokeLink(link: HubLinkItem): Promise<void> {
		if (!window.confirm(m.sec_hub_revoke_confirm({ name: link.hubName }))) return;
		busyLinkId = link.id;
		errorMessage = null;
		try {
			const res = await fetch(`/api/sites/${encodeURIComponent(siteId)}/hub-links/${encodeURIComponent(link.id)}`, {
				method: 'DELETE'
			});
			if (!res.ok) {
				errorMessage = m.sec_hub_err_generic();
				return;
			}
			links = links.filter((item) => item.id !== link.id);
		} catch {
			errorMessage = m.sec_hub_err_generic();
		} finally {
			busyLinkId = null;
		}
	}
</script>

<section class="hub-card">
	<div class="hub-head">
		<div>
			<h2 class="hub-title">{m.sec_hub_title()}</h2>
			<p class="hub-sub">{m.sec_hub_subtitle()}</p>
		</div>
	</div>

	<div class="hub-create">
		<div class="hub-inputs">
			<input
				type="text"
				class="hub-input"
				bind:value={hubLabel}
				maxlength={80}
				placeholder={m.sec_hub_label_placeholder()}
				aria-label={m.sec_hub_label_placeholder()}
			/>
			<button type="button" class="hub-primary" disabled={generating} onclick={generateCode}>
				{#if generating}
					<span class="hub-spin"><Loader2 size={14} /></span>
					{m.sec_hub_generating()}
				{:else}
					<KeyRound size={14} />
					{m.sec_hub_generate()}
				{/if}
			</button>
		</div>
		<label class="hub-check">
			<input type="checkbox" bind:checked={allowSsoOnCreate} />
			<span>{m.sec_hub_allow_sso_option()}</span>
		</label>
	</div>

	{#if pairingCode}
		<div class="hub-code-box">
			<div class="hub-code-meta">
				<span class="hub-code-label">{m.sec_hub_code_title()}</span>
				<span class="hub-code-hint">{m.sec_hub_code_hint({ minutes: 10 })}</span>
			</div>
			<div class="hub-code-row">
				<code class="hub-code-value">{pairingCode}</code>
				<button type="button" class="hub-secondary" onclick={copyCode}>
					{#if copied}
						<Check size={14} />
						{m.sec_hub_copied()}
					{:else}
						<Copy size={14} />
						{m.sec_hub_copy_code()}
					{/if}
				</button>
			</div>
		</div>
	{/if}

	{#if errorMessage}
		<p class="hub-error">{errorMessage}</p>
	{/if}

	{#if links.length === 0}
		<p class="hub-empty">{m.sec_hub_empty()}</p>
	{:else}
		<ul class="hub-list">
			{#each links as link (link.id)}
				{@const lastSync = link.lastPushedAt ?? link.lastSeenAt}
				<li class="hub-item">
					<div class="hub-item-info">
						<p class="hub-item-name">
							<Link size={14} />
							<span>{link.hubName}</span>
							{#if link.hubOrigin}
								<span class="hub-origin">{link.hubOrigin}</span>
							{/if}
						</p>
						<p class="hub-item-meta">
							{m.sec_hub_linked_by({
								name: link.userName || link.userEmail || link.userId,
								role: roleLabel(link.effectiveRole)
							})}
							·
							{#if lastSync}
								{m.sec_hub_last_sync({ date: formatDate(lastSync) })}
							{:else}
								{m.sec_hub_never_synced()}
							{/if}
						</p>
					</div>
					<div class="hub-item-actions">
						<button
							type="button"
							class="hub-pill"
							class:hub-pill-on={link.allowSso}
							disabled={busyLinkId === link.id}
							onclick={() => toggleSso(link)}
						>
							{link.allowSso ? m.sec_hub_sso_enabled() : m.sec_hub_sso_disabled()}
						</button>
						<button
							type="button"
							class="hub-danger"
							disabled={busyLinkId === link.id}
							onclick={() => revokeLink(link)}
						>
							<Unlink size={14} />
							{m.sec_hub_revoke()}
						</button>
					</div>
				</li>
			{/each}
		</ul>
	{/if}
</section>

<style>
	.hub-card {
		display: flex;
		flex-direction: column;
		gap: 16px;
		padding: 24px;
		border-radius: var(--radius-xl);
		border: 1px solid var(--glass-border);
		background: var(--glass-bg);
		box-shadow: inset 0 1px 0 var(--glass-highlight);
	}

	.hub-title {
		margin: 0 0 4px;
		font-size: 16px;
		font-weight: 650;
		letter-spacing: -0.02em;
		color: var(--color-text-primary);
	}

	.hub-sub {
		margin: 0;
		font-size: 13px;
		line-height: 1.5;
		color: var(--color-text-secondary);
		max-width: 72ch;
	}

	.hub-create {
		display: flex;
		flex-direction: column;
		gap: 10px;
	}

	.hub-inputs {
		display: flex;
		flex-wrap: wrap;
		gap: 10px;
		align-items: center;
	}

	.hub-input {
		flex: 1 1 240px;
		max-width: 340px;
		padding: 9px 12px;
		border-radius: 10px;
		border: 1px solid var(--color-border);
		background: var(--color-bg-primary);
		color: var(--color-text-primary);
		font-size: 13px;
	}

	.hub-check {
		display: inline-flex;
		align-items: center;
		gap: 8px;
		font-size: 12.5px;
		color: var(--color-text-secondary);
		cursor: pointer;
		width: fit-content;
	}

	.hub-primary,
	.hub-secondary,
	.hub-danger,
	.hub-pill {
		display: inline-flex;
		align-items: center;
		gap: 7px;
		border-radius: 999px;
		font: 600 12.5px/1 ui-sans-serif, system-ui, sans-serif;
		cursor: pointer;
		transition: opacity 150ms ease, background 150ms ease;
	}

	.hub-primary {
		padding: 10px 16px;
		border: none;
		background: var(--color-primary);
		color: var(--color-bg-primary);
	}

	.hub-secondary {
		padding: 8px 14px;
		border: 1px solid var(--color-border);
		background: var(--color-bg-primary);
		color: var(--color-text-primary);
	}

	.hub-pill {
		padding: 7px 12px;
		border: 1px solid var(--color-border);
		background: var(--color-bg-primary);
		color: var(--color-text-secondary);
	}

	.hub-pill-on {
		border-color: color-mix(in srgb, var(--color-success) 38%, transparent);
		background: color-mix(in srgb, var(--color-success) 10%, transparent);
		color: var(--color-success);
	}

	.hub-danger {
		padding: 7px 12px;
		border: 1px solid color-mix(in srgb, var(--color-error) 35%, transparent);
		background: color-mix(in srgb, var(--color-error) 8%, transparent);
		color: var(--color-error);
	}

	.hub-primary:disabled,
	.hub-secondary:disabled,
	.hub-pill:disabled,
	.hub-danger:disabled {
		opacity: 0.55;
		cursor: not-allowed;
	}

	.hub-code-box {
		display: flex;
		flex-direction: column;
		gap: 10px;
		padding: 14px 16px;
		border-radius: 12px;
		border: 1px solid color-mix(in srgb, var(--color-primary) 25%, var(--color-border));
		background: var(--color-bg-primary);
	}

	.hub-code-meta {
		display: flex;
		flex-direction: column;
		gap: 2px;
	}

	.hub-code-label {
		font-size: 12.5px;
		font-weight: 600;
		color: var(--color-text-primary);
	}

	.hub-code-hint {
		font-size: 12px;
		color: var(--color-text-secondary);
	}

	.hub-code-row {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 10px;
	}

	.hub-code-value {
		font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
		font-size: 16px;
		font-weight: 700;
		letter-spacing: 0.08em;
		padding: 8px 12px;
		border-radius: 8px;
		background: var(--color-bg-tertiary);
		color: var(--color-text-primary);
	}

	.hub-error {
		margin: 0;
		font-size: 12.5px;
		color: var(--color-error);
	}

	.hub-empty {
		margin: 0;
		font-size: 13px;
		color: var(--color-text-secondary);
	}

	.hub-list {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-direction: column;
		gap: 10px;
	}

	.hub-item {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		padding: 12px 14px;
		border-radius: 12px;
		border: 1px solid var(--color-border);
		background: var(--color-bg-primary);
	}

	.hub-item-info {
		min-width: 0;
		flex: 1 1 260px;
	}

	.hub-item-name {
		margin: 0 0 3px;
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 6px;
		font-size: 13.5px;
		font-weight: 600;
		color: var(--color-text-primary);
	}

	.hub-origin {
		font-size: 12px;
		font-weight: 400;
		color: var(--color-text-secondary);
		font-family: ui-monospace, monospace;
	}

	.hub-item-meta {
		margin: 0;
		font-size: 12px;
		color: var(--color-text-secondary);
	}

	.hub-item-actions {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 8px;
	}

	.hub-spin {
		display: inline-flex;
		animation: hub-spin 1s linear infinite;
	}

	@keyframes hub-spin {
		to {
			transform: rotate(360deg);
		}
	}
</style>
