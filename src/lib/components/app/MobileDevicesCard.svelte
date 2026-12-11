<!--
  LIGHTFRAME — Application mobile : génération de QR code d'appairage (5 min) et gestion des appareils connectés.
-->
<script lang="ts">
	import QRCode from 'qrcode';
	import { Check, Copy, Loader2, Plus, RefreshCw, Smartphone, Trash2, X } from '#lib/components/icons.js';
	import { getLocale } from '#lib/i18n.js';
	import { m } from '#lib/paraglide/messages.js';
	import type { MobileDeviceSummary } from '#lib/server/mobile/sessions.js';

	let {
		devices = []
	}: {
		devices?: MobileDeviceSummary[];
	} = $props();

	let items = $state<MobileDeviceSummary[]>([]);
	$effect(() => {
		items = [...devices];
	});

	let pairingOpen = $state(false);
	let loadingPair = $state(false);
	let qrDataUrl = $state('');
	let pairingCode = $state('');
	let copied = $state(false);
	let revokingId = $state<string | null>(null);
	let errorMessage = $state('');
	let statusMessage = $state('');

	function formatDate(iso: string | null): string {
		if (!iso) return '';
		const parsed = Date.parse(iso);
		if (Number.isNaN(parsed)) return '';
		return new Intl.DateTimeFormat(getLocale(), {
			day: 'numeric',
			month: 'short',
			year: 'numeric',
			hour: '2-digit',
			minute: '2-digit'
		}).format(parsed);
	}

	function platformLabel(platform: MobileDeviceSummary['platform']): string {
		if (platform === 'ios') return 'iOS';
		if (platform === 'android') return 'Android';
		return m.profile_mobile_platform_other();
	}

	async function startPairing() {
		errorMessage = '';
		statusMessage = '';
		loadingPair = true;
		pairingOpen = true;
		copied = false;
		try {
			const response = await fetch('/api/mobile/v1/pair/create', { method: 'POST' });
			if (!response.ok) {
				errorMessage = m.profile_mobile_err_generic();
				pairingOpen = false;
				return;
			}
			const payload = (await response.json()) as {
				code: string;
				pairingUri: string;
			};
			pairingCode = payload.code;
			qrDataUrl = await QRCode.toDataURL(payload.pairingUri, { margin: 1, width: 220 });
		} catch {
			errorMessage = m.profile_mobile_err_generic();
			pairingOpen = false;
		} finally {
			loadingPair = false;
		}
	}

	function closePairing() {
		pairingOpen = false;
		qrDataUrl = '';
		pairingCode = '';
		copied = false;
	}

	async function copyCode() {
		if (!pairingCode) return;
		try {
			await navigator.clipboard.writeText(pairingCode);
			copied = true;
			setTimeout(() => (copied = false), 2000);
		} catch {
			errorMessage = m.profile_mobile_err_generic();
		}
	}

	async function revokeDevice(deviceId: string) {
		errorMessage = '';
		statusMessage = '';
		revokingId = deviceId;
		try {
			const response = await fetch(`/api/mobile/v1/devices/${encodeURIComponent(deviceId)}`, {
				method: 'DELETE'
			});
			if (!response.ok) {
				errorMessage = m.profile_mobile_err_generic();
				return;
			}
			items = items.filter((entry) => entry.id !== deviceId);
			statusMessage = m.profile_mobile_revoked();
		} catch {
			errorMessage = m.profile_mobile_err_generic();
		} finally {
			revokingId = null;
		}
	}
</script>

<div class="mobile-section">
	<div class="section-head">
		<div class="head-copy">
			<h2 class="section-title">
				<Smartphone size={18} />
				<span>{m.profile_mobile_title()}</span>
			</h2>
			<p class="section-desc">{m.profile_mobile_desc()}</p>
		</div>
		<button type="button" class="btn-primary" onclick={startPairing} disabled={loadingPair}>
			{#if loadingPair}
				<Loader2 size={15} class="spin" />
			{:else}
				<Plus size={15} />
			{/if}
			<span>{m.profile_mobile_pair_btn()}</span>
		</button>
	</div>

	{#if errorMessage}
		<p class="feedback feedback-error" role="alert">{errorMessage}</p>
	{/if}
	{#if statusMessage}
		<p class="feedback feedback-ok" role="status">{statusMessage}</p>
	{/if}

	{#if pairingOpen}
		<div class="pairing-box">
			<div class="pairing-top">
				<p class="pairing-hint">{m.profile_mobile_pair_hint({ minutes: 5 })}</p>
				<button type="button" class="icon-btn" onclick={closePairing} aria-label={m.profile_mobile_pair_close()}>
					<X size={16} />
				</button>
			</div>

			{#if loadingPair}
				<div class="qr-loading">
					<Loader2 size={24} class="spin" />
				</div>
			{:else if qrDataUrl}
				<div class="pairing-body">
					<img class="qr-img" src={qrDataUrl} alt={m.profile_mobile_pair_qr_alt()} width="220" height="220" />
					<div class="pairing-manual">
						<span class="manual-label">{m.profile_mobile_pair_code_label()}</span>
						<code class="manual-code">{pairingCode}</code>
						<div class="manual-actions">
							<button type="button" class="btn-secondary" onclick={copyCode}>
								{#if copied}
									<Check size={14} />
									<span>{m.profile_mobile_pair_copied()}</span>
								{:else}
									<Copy size={14} />
									<span>{m.profile_mobile_pair_copy()}</span>
								{/if}
							</button>
							<button type="button" class="btn-secondary" onclick={startPairing} disabled={loadingPair}>
								<RefreshCw size={14} />
								<span>{m.profile_mobile_pair_refresh()}</span>
							</button>
						</div>
					</div>
				</div>
			{/if}
		</div>
	{/if}

	{#if items.length === 0}
		<p class="empty-copy">{m.profile_mobile_empty()}</p>
	{:else}
		<ul class="device-list">
			{#each items as device (device.id)}
				<li class="device-row">
					<div class="device-info">
						<div class="device-name-line">
							<span class="device-name">{device.deviceName}</span>
							<span class="device-badge">{platformLabel(device.platform)}</span>
							{#if device.appVersion}
								<span class="device-version">v{device.appVersion}</span>
							{/if}
						</div>
						{#if device.lastUsedAt || device.createdAt}
							<p class="device-meta">
								{m.profile_mobile_last_used({ date: formatDate(device.lastUsedAt ?? device.createdAt) })}
							</p>
						{/if}
					</div>
					<button
						type="button"
						class="btn-danger"
						onclick={() => revokeDevice(device.id)}
						disabled={revokingId === device.id}
					>
						{#if revokingId === device.id}
							<Loader2 size={14} class="spin" />
						{:else}
							<Trash2 size={14} />
						{/if}
						<span>{m.profile_mobile_revoke()}</span>
					</button>
				</li>
			{/each}
		</ul>
	{/if}
</div>

<style>
	.mobile-section {
		display: flex;
		flex-direction: column;
		gap: 16px;
	}

	.section-head {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: 16px;
		flex-wrap: wrap;
	}

	.head-copy {
		display: flex;
		flex-direction: column;
		gap: 6px;
		max-width: 460px;
	}

	.section-title {
		display: inline-flex;
		align-items: center;
		gap: 8px;
		margin: 0;
		font-size: 17px;
		font-weight: 700;
		color: var(--color-text-primary);
	}

	.section-desc {
		margin: 0;
		font-size: 14px;
		line-height: 1.5;
		color: var(--color-text-secondary);
	}

	.btn-primary,
	.btn-secondary,
	.btn-danger {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		border-radius: 8px;
		font-size: 13px;
		font-weight: 600;
		padding: 8px 14px;
		cursor: pointer;
		transition: background 0.15s ease, border-color 0.15s ease, opacity 0.15s ease;
	}

	.btn-primary {
		background: var(--color-text-primary);
		color: white;
		border: 1px solid transparent;
	}

	.btn-primary:hover:not(:disabled) {
		opacity: 0.9;
	}

	.btn-secondary {
		background: white;
		color: var(--color-text-primary);
		border: 1px solid var(--color-border);
	}

	.btn-secondary:hover:not(:disabled) {
		background: var(--color-bg-secondary);
	}

	.btn-danger {
		background: transparent;
		color: #b91c1c;
		border: 1px solid #fecaca;
	}

	.btn-danger:hover:not(:disabled) {
		background: #fef2f2;
	}

	.btn-primary:disabled,
	.btn-secondary:disabled,
	.btn-danger:disabled {
		opacity: 0.6;
		cursor: not-allowed;
	}

	.feedback {
		margin: 0;
		padding: 10px 12px;
		border-radius: 8px;
		font-size: 13px;
	}

	.feedback-error {
		background: #fef2f2;
		color: #991b1b;
		border: 1px solid #fecaca;
	}

	.feedback-ok {
		background: #f0fdf4;
		color: #166534;
		border: 1px solid #bbf7d0;
	}

	.pairing-box {
		border: 1px solid var(--color-border);
		border-radius: 12px;
		padding: 16px;
		background: var(--color-bg-secondary);
		display: flex;
		flex-direction: column;
		gap: 14px;
	}

	.pairing-top {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: 12px;
	}

	.pairing-hint {
		margin: 0;
		font-size: 13px;
		line-height: 1.5;
		color: var(--color-text-secondary);
	}

	.icon-btn {
		border: 1px solid var(--color-border);
		background: white;
		border-radius: 6px;
		width: 28px;
		height: 28px;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		color: var(--color-text-secondary);
		cursor: pointer;
		flex-shrink: 0;
	}

	.qr-loading {
		display: flex;
		align-items: center;
		justify-content: center;
		height: 140px;
		color: var(--color-text-secondary);
	}

	.pairing-body {
		display: flex;
		align-items: center;
		gap: 20px;
		flex-wrap: wrap;
	}

	.qr-img {
		width: 180px;
		height: 180px;
		border-radius: 10px;
		border: 1px solid var(--color-border);
		background: white;
		padding: 6px;
	}

	.pairing-manual {
		display: flex;
		flex-direction: column;
		gap: 10px;
		flex: 1;
		min-width: 220px;
	}

	.manual-label {
		font-size: 12px;
		font-weight: 600;
		color: var(--color-text-secondary);
		text-transform: uppercase;
		letter-spacing: 0.04em;
	}

	.manual-code {
		display: inline-block;
		padding: 10px 12px;
		border-radius: 8px;
		border: 1px solid var(--color-border);
		background: white;
		font-size: 14px;
		font-weight: 600;
		letter-spacing: 0.06em;
		color: var(--color-text-primary);
		word-break: break-all;
	}

	.manual-actions {
		display: flex;
		gap: 8px;
		flex-wrap: wrap;
	}

	.empty-copy {
		margin: 0;
		font-size: 14px;
		color: var(--color-text-secondary);
	}

	.device-list {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-direction: column;
		gap: 10px;
	}

	.device-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		padding: 12px 14px;
		border-radius: 10px;
		border: 1px solid var(--color-border);
		background: white;
		flex-wrap: wrap;
	}

	.device-info {
		display: flex;
		flex-direction: column;
		gap: 4px;
	}

	.device-name-line {
		display: flex;
		align-items: center;
		gap: 8px;
		flex-wrap: wrap;
	}

	.device-name {
		font-size: 14px;
		font-weight: 600;
		color: var(--color-text-primary);
	}

	.device-badge {
		font-size: 11px;
		font-weight: 600;
		padding: 2px 7px;
		border-radius: 999px;
		background: var(--color-bg-secondary);
		color: var(--color-text-secondary);
		border: 1px solid var(--color-border);
	}

	.device-version {
		font-size: 12px;
		color: var(--color-text-secondary);
	}

	.device-meta {
		margin: 0;
		font-size: 12px;
		color: var(--color-text-secondary);
	}

	:global(.spin) {
		animation: lf-spin 0.9s linear infinite;
	}

	@keyframes lf-spin {
		from {
			transform: rotate(0deg);
		}
		to {
			transform: rotate(360deg);
		}
	}
</style>
