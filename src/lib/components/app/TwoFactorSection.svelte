<!--
  LIGHTFRAME — Gestion de la double authentification du compte connecté (Profil).
  Affiche la liste des applications d'authentification TOTP nommées actives (1Password, Google
  Authenticator, Apple Mots de passe…), permet d'en ajouter une nouvelle (QR code affiché une
  seule fois à la création), de renommer ou supprimer un accès individuel (hors dernier accès),
  de régénérer les codes de secours, et montre l'état du secours par e-mail.
-->
<script lang="ts">
	import QRCode from 'qrcode';
	import {
		Check,
		Copy,
		Download,
		Edit,
		KeyRound,
		Loader2,
		Mail,
		Plus,
		ShieldCheck,
		Smartphone,
		Trash2,
		TriangleAlert,
		X
	} from '#lib/components/icons.js';
	import { twoFactor } from '#lib/auth-client.js';
	import { getLocale } from '#lib/i18n.js';
	import { m } from '#lib/paraglide/messages.js';
	import type { TotpAuthenticatorSummary } from '#lib/server/totp-authenticators.js';
	import { authErrorText } from '#lib/utils/auth-errors.js';

	let {
		email,
		emailConfigured = false,
		authenticators = []
	}: {
		email: string;
		emailConfigured?: boolean;
		authenticators?: TotpAuthenticatorSummary[];
	} = $props();

	let suggestedApps = $derived(['1Password', 'Google Authenticator', m.auth_totp_app_apple_passwords(), 'Authy']);

	type ActivePanel = 'none' | 'add' | 'backup';

	let items = $state<TotpAuthenticatorSummary[]>([]);
	$effect(() => {
		items = [...authenticators];
	});

	let panel = $state<ActivePanel>('none');
	let busy = $state(false);
	let errorMessage = $state('');
	let statusMessage = $state('');

	// Ajout d'une nouvelle application nommée (QR généré dès l'ouverture)
	let newAppName = $state('');
	let password = $state('');
	let qrDataUrl = $state('');
	let manualSecret = $state('');
	let totpURI = $state('');
	let confirmCode = $state('');
	let secretCopied = $state(false);
	let loadingQr = $state(false);

	// Renommage inline d'une application
	let renamingId = $state<string | null>(null);
	let renameValue = $state('');

	// Suppression d'une application (avec confirmation mot de passe)
	let removingItem = $state<TotpAuthenticatorSummary | null>(null);
	let removePassword = $state('');

	// Codes de secours
	let backupCodes = $state<string[]>([]);
	let backupCopied = $state(false);

	let canRemove = $derived(items.length > 1);

	function displayName(item: TotpAuthenticatorSummary): string {
		return item.name.trim() || m.profile_2fa_app_default_name();
	}

	function formatDate(iso: string): string {
		const parsed = Date.parse(iso);
		if (Number.isNaN(parsed)) return '';
		return new Intl.DateTimeFormat(getLocale(), { day: 'numeric', month: 'short', year: 'numeric' }).format(parsed);
	}

	function extractSecret(uri: string): string {
		try {
			return new URL(uri).searchParams.get('secret') ?? '';
		} catch {
			return '';
		}
	}

	function resetTransientState() {
		password = '';
		newAppName = '';
		confirmCode = '';
		errorMessage = '';
		qrDataUrl = '';
		manualSecret = '';
		totpURI = '';
		backupCodes = [];
		secretCopied = false;
		backupCopied = false;
		loadingQr = false;
		renamingId = null;
		renameValue = '';
		removingItem = null;
		removePassword = '';
	}

	async function prepareAdd() {
		errorMessage = '';
		loadingQr = true;
		try {
			const res = await fetch('/api/account/two-factor/authenticators', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ action: 'start' })
			});
			const body = (await res.json().catch(() => ({}))) as {
				totpURI?: string;
				manualSecret?: string;
				message?: string;
			};
			if (!res.ok || !body.totpURI) {
				errorMessage = body.message || m.auth_err_generic();
				return;
			}
			totpURI = body.totpURI;
			manualSecret = body.manualSecret || extractSecret(body.totpURI);
			qrDataUrl = await QRCode.toDataURL(body.totpURI, { margin: 1, width: 196 });
		} catch {
			errorMessage = m.auth_err_generic();
		} finally {
			loadingQr = false;
		}
	}

	function openPanel(next: ActivePanel) {
		const willOpen = panel !== next;
		resetTransientState();
		statusMessage = '';
		panel = willOpen ? next : 'none';
		if (willOpen && next === 'add') {
			void prepareAdd();
		}
	}

	function beginRename(item: TotpAuthenticatorSummary) {
		resetTransientState();
		statusMessage = '';
		panel = 'none';
		renamingId = item.id;
		renameValue = item.name;
	}

	function beginRemove(item: TotpAuthenticatorSummary) {
		if (!canRemove) return;
		resetTransientState();
		statusMessage = '';
		panel = 'none';
		removingItem = item;
	}

	async function confirmAdd(event: SubmitEvent) {
		event.preventDefault();
		errorMessage = '';
		const trimmedName = newAppName.trim();
		if (!trimmedName) {
			errorMessage = m.profile_2fa_err_name_required();
			return;
		}
		busy = true;
		try {
			const res = await fetch('/api/account/two-factor/authenticators', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ action: 'confirm', name: trimmedName, code: confirmCode.trim() })
			});
			const body = (await res.json().catch(() => ({}))) as {
				ok?: boolean;
				authenticators?: TotpAuthenticatorSummary[];
				message?: string;
			};
			if (!res.ok || !body.ok) {
				errorMessage = body.message || m.sa_err_totp();
				return;
			}
			if (Array.isArray(body.authenticators)) items = body.authenticators;
			resetTransientState();
			panel = 'none';
			statusMessage = m.profile_2fa_add_done({ name: trimmedName });
		} catch {
			errorMessage = m.auth_err_generic();
		} finally {
			busy = false;
		}
	}

	async function submitRename(event: SubmitEvent, id: string) {
		event.preventDefault();
		errorMessage = '';
		if (!renameValue.trim()) {
			errorMessage = m.profile_2fa_err_name_required();
			return;
		}
		busy = true;
		try {
			const res = await fetch('/api/account/two-factor/authenticators', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ action: 'rename', id, name: renameValue.trim() })
			});
			const body = (await res.json().catch(() => ({}))) as {
				ok?: boolean;
				authenticators?: TotpAuthenticatorSummary[];
				message?: string;
			};
			if (!res.ok || !body.ok) {
				errorMessage = body.message || m.auth_err_generic();
				return;
			}
			if (Array.isArray(body.authenticators)) items = body.authenticators;
			renamingId = null;
			renameValue = '';
			statusMessage = m.profile_2fa_rename_done();
		} catch {
			errorMessage = m.auth_err_generic();
		} finally {
			busy = false;
		}
	}

	async function confirmRemove(event: SubmitEvent) {
		event.preventDefault();
		if (!removingItem) return;
		errorMessage = '';
		busy = true;
		const target = removingItem;
		try {
			const res = await fetch('/api/account/two-factor/authenticators', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ action: 'remove', id: target.id, password: removePassword })
			});
			const body = (await res.json().catch(() => ({}))) as {
				ok?: boolean;
				authenticators?: TotpAuthenticatorSummary[];
				message?: string;
			};
			if (!res.ok || !body.ok) {
				errorMessage = body.message || m.auth_err_generic();
				return;
			}
			if (Array.isArray(body.authenticators)) items = body.authenticators;
			removingItem = null;
			removePassword = '';
			statusMessage = m.profile_2fa_remove_done({ name: displayName(target) });
		} catch {
			errorMessage = m.auth_err_generic();
		} finally {
			busy = false;
		}
	}

	async function regenerateBackupCodes(event: SubmitEvent) {
		event.preventDefault();
		errorMessage = '';
		busy = true;
		try {
			const { data, error } = await twoFactor.generateBackupCodes({ password });
			if (error || !data?.backupCodes) {
				errorMessage = authErrorText(error ?? {});
				return;
			}
			backupCodes = data.backupCodes;
			password = '';
		} catch {
			errorMessage = m.auth_err_generic();
		} finally {
			busy = false;
		}
	}

	async function copyText(text: string, kind: 'secret' | 'backup') {
		try {
			await navigator.clipboard.writeText(text);
			if (kind === 'secret') {
				secretCopied = true;
				setTimeout(() => (secretCopied = false), 2000);
			} else {
				backupCopied = true;
				setTimeout(() => (backupCopied = false), 2000);
			}
		} catch {
			errorMessage = m.auth_copy_failed();
		}
	}

	function downloadBackupCodes() {
		if (!backupCodes.length) return;
		const lines = [
			`LightFrame - ${m.profile_2fa_title()}`,
			`${m.profile_email()}: ${email}`,
			'',
			...backupCodes
		];
		const blob = new Blob([`${lines.join('\n')}\n`], { type: 'text/plain;charset=utf-8' });
		const url = URL.createObjectURL(blob);
		const link = document.createElement('a');
		link.href = url;
		link.download = 'lightframe-backup-codes.txt';
		document.body.appendChild(link);
		link.click();
		link.remove();
		URL.revokeObjectURL(url);
	}
</script>

<div class="twofa" aria-labelledby="twofa-title">
	<div class="header">
		<div class="title-row">
			<ShieldCheck size={18} class="lead-icon" aria-hidden="true" />
			<h2 id="twofa-title" class="title">{m.profile_2fa_title()}</h2>
		</div>
		<span class="badge badge-ok">{m.profile_2fa_mandatory_badge()}</span>
	</div>

	<p class="intro">{m.profile_2fa_intro()}</p>

	{#if statusMessage}
		<p class="success" role="status">{statusMessage}</p>
	{/if}
	{#if errorMessage && panel === 'none' && !removingItem}
		<p class="error" role="alert">{errorMessage}</p>
	{/if}

	<div class="methods">
		<div class="method-card">
			<div class="method-head">
				<div class="method-info">
					<span class="method-title"><KeyRound size={15} aria-hidden="true" /> {m.profile_2fa_apps_title()}</span>
					<span class="method-desc">{m.profile_2fa_apps_desc()}</span>
				</div>
				<span class="pill pill-ok">
					{items.length > 1 ? m.profile_2fa_active_count({ count: items.length }) : m.profile_2fa_active()}
				</span>
			</div>

			{#if items.length > 0}
				<ul class="app-list">
					{#each items as item (item.id)}
						<li class="app-bar">
							{#if renamingId === item.id}
								<form class="rename-form" onsubmit={(event) => submitRename(event, item.id)}>
									<input
										type="text"
										class="field field-compact"
										maxlength="60"
										placeholder={m.auth_totp_app_name_placeholder()}
										bind:value={renameValue}
										required
										disabled={busy}
									/>
									<button type="submit" class="btn-primary btn-sm" disabled={busy || !renameValue.trim()}>
										{#if busy}<Loader2 size={13} class="spin" aria-hidden="true" />{:else}<Check size={13} aria-hidden="true" />{/if}
										{m.common_save()}
									</button>
									<button type="button" class="btn-secondary btn-sm" onclick={() => (renamingId = null)} disabled={busy}>
										<X size={13} aria-hidden="true" />
										{m.common_cancel()}
									</button>
								</form>
							{:else}
								<div class="app-bar-main">
									<span class="app-bar-icon" aria-hidden="true"><Smartphone size={15} /></span>
									<div class="app-bar-text">
										<span class="app-bar-name">{displayName(item)}</span>
										<span class="app-bar-meta">
											{#if formatDate(item.createdAt)}
												{m.profile_2fa_app_added({ date: formatDate(item.createdAt) })}
											{/if}
											{#if item.lastUsedAt && formatDate(item.lastUsedAt)}
												{#if formatDate(item.createdAt)} · {/if}
												{m.profile_2fa_app_last_used({ date: formatDate(item.lastUsedAt) })}
											{/if}
										</span>
									</div>
								</div>
								<div class="app-bar-actions">
									<button
										type="button"
										class="btn-ghost-sm"
										onclick={() => beginRename(item)}
										disabled={busy}
										title={m.profile_2fa_rename_btn()}
									>
										<Edit size={13} aria-hidden="true" />
										<span>{m.profile_2fa_rename_btn()}</span>
									</button>
									<button
										type="button"
										class="btn-danger-sm"
										onclick={() => beginRemove(item)}
										disabled={busy || !canRemove}
										title={canRemove ? m.profile_2fa_remove_btn() : m.profile_2fa_remove_last_hint()}
									>
										<Trash2 size={13} aria-hidden="true" />
										<span>{m.profile_2fa_remove_btn()}</span>
									</button>
								</div>
							{/if}
						</li>
					{/each}
				</ul>
				{#if !canRemove}
					<p class="last-hint">{m.profile_2fa_remove_last_hint()}</p>
				{/if}
			{/if}

			{#if removingItem}
				<div class="inline-panel danger-panel">
					<h3 class="subpanel-title">{m.profile_2fa_remove_confirm_title({ name: displayName(removingItem) })}</h3>
					<p class="hint">{m.profile_2fa_remove_confirm_hint({ name: displayName(removingItem) })}</p>
					{#if errorMessage}<p class="error" role="alert">{errorMessage}</p>{/if}
					<form class="inline-form" onsubmit={confirmRemove}>
						<input
							type="password"
							class="field"
							autocomplete="current-password"
							placeholder={m.profile_password_current()}
							bind:value={removePassword}
							required
							disabled={busy}
						/>
						<button type="submit" class="btn-danger" disabled={busy || !removePassword}>
							{#if busy}<Loader2 size={14} class="spin" aria-hidden="true" />{/if}
							{m.profile_2fa_remove_confirm_btn()}
						</button>
						<button type="button" class="btn-secondary" onclick={() => { removingItem = null; removePassword = ''; errorMessage = ''; }} disabled={busy}>
							{m.common_cancel()}
						</button>
					</form>
				</div>
			{/if}
		</div>

		<div class="method-row">
			<div class="method-info">
				<span class="method-title"><Mail size={15} aria-hidden="true" /> {m.profile_2fa_email_title()}</span>
				<span class="method-desc">
					{emailConfigured ? m.profile_2fa_email_desc_ok({ email }) : m.profile_2fa_email_desc_missing()}
				</span>
			</div>
			{#if emailConfigured}
				<span class="pill pill-ok">{m.profile_2fa_fallback_ready()}</span>
			{:else}
				<span class="pill pill-warn"><TriangleAlert size={13} aria-hidden="true" /> {m.profile_2fa_email_missing_badge()}</span>
			{/if}
		</div>
	</div>

	<div class="actions">
		<button type="button" class="btn-primary" aria-expanded={panel === 'add'} onclick={() => openPanel('add')}>
			<Plus size={14} aria-hidden="true" />
			{m.profile_2fa_add_btn()}
		</button>
		<button type="button" class="btn-secondary" aria-expanded={panel === 'backup'} onclick={() => openPanel('backup')}>
			<Download size={14} aria-hidden="true" />
			{m.profile_2fa_backup_btn()}
		</button>
	</div>

	{#if panel === 'add'}
		<div class="subpanel">
			<h3 class="subpanel-title">{m.profile_2fa_add_btn()}</h3>
			<p class="hint">{m.profile_2fa_add_intro()}</p>
			{#if loadingQr}
				<div class="loading-row">
					<Loader2 size={16} class="spin" aria-hidden="true" />
					<span>{m.auth_generating()}</span>
				</div>
			{:else if qrDataUrl}
				<div class="add-layout">
					<div class="qr-box">
						<img src={qrDataUrl} alt={m.auth_qr_alt()} width="196" height="196" />
					</div>
					<form class="add-form" onsubmit={confirmAdd}>
						<div class="field-group">
							<label class="field-label" for="new-totp-name">{m.auth_totp_app_name_label()}</label>
							<input
								id="new-totp-name"
								type="text"
								class="field"
								maxlength="60"
								placeholder={m.auth_totp_app_name_placeholder()}
								bind:value={newAppName}
								required
								disabled={busy}
							/>
							<div class="chips">
								{#each suggestedApps as suggestion (suggestion)}
									<button
										type="button"
										class="chip"
										class:selected={newAppName.trim() === suggestion}
										onclick={() => (newAppName = suggestion)}
										disabled={busy}
									>
										{suggestion}
									</button>
								{/each}
							</div>
						</div>

						<div class="field-group">
							<label class="field-label" for="new-totp-code">{m.auth_six_digit_code()}</label>
							<div class="inline-form">
								<input
									id="new-totp-code"
									class="field code-input"
									inputmode="numeric"
									autocomplete="one-time-code"
									maxlength="6"
									placeholder="000000"
									bind:value={confirmCode}
									required
									disabled={busy}
								/>
								<button type="submit" class="btn-primary" disabled={busy || !newAppName.trim() || confirmCode.trim().length < 6}>
									{#if busy}<Loader2 size={14} class="spin" aria-hidden="true" />{/if}
									{m.profile_2fa_add_confirm()}
								</button>
								<button type="button" class="btn-secondary" onclick={() => openPanel('none')} disabled={busy}>
									{m.common_cancel()}
								</button>
							</div>
						</div>
					</form>
				</div>
				{#if errorMessage}<p class="error" role="alert">{errorMessage}</p>{/if}
				{#if manualSecret}
					<div class="secret-row">
						<span class="secret-label">{m.auth_manual_key_label()}</span>
						<div class="secret-line">
							<code>{manualSecret}</code>
							<button type="button" class="btn-secondary btn-sm" onclick={() => copyText(manualSecret, 'secret')}>
								{#if secretCopied}<Check size={13} /> {m.common_copied()}{:else}<Copy size={13} /> {m.common_copy()}{/if}
							</button>
						</div>
					</div>
				{/if}
				{#if totpURI}
					<details class="uri-details">
						<summary>{m.auth_cant_scan()}</summary>
						<p class="uri-code">{totpURI}</p>
					</details>
				{/if}
			{:else if errorMessage}
				<p class="error" role="alert">{errorMessage}</p>
			{/if}
		</div>
	{:else if panel === 'backup'}
		<div class="subpanel">
			<h3 class="subpanel-title">{m.profile_2fa_backup_btn()}</h3>
			{#if !backupCodes.length}
				<p class="hint">{m.profile_2fa_backup_intro()}</p>
				{#if errorMessage}<p class="error" role="alert">{errorMessage}</p>{/if}
				<form class="inline-form" onsubmit={regenerateBackupCodes}>
					<input
						type="password"
						class="field"
						autocomplete="current-password"
						placeholder={m.profile_password_current()}
						bind:value={password}
						required
						disabled={busy}
					/>
					<button type="submit" class="btn-primary" disabled={busy || !password}>
						{#if busy}<Loader2 size={14} class="spin" aria-hidden="true" />{/if}
						{m.profile_2fa_backup_generate()}
					</button>
				</form>
			{:else}
				<p class="hint">{m.auth_backup_intro()}</p>
				<div class="backup-grid">
					{#each backupCodes as bc (bc)}
						<span class="backup-code">{bc}</span>
					{/each}
				</div>
				<div class="actions">
					<button type="button" class="btn-secondary" onclick={() => copyText(backupCodes.join('\n'), 'backup')}>
						{#if backupCopied}<Check size={14} /> {m.auth_copied()}{:else}<Copy size={14} /> {m.auth_copy_codes()}{/if}
					</button>
					<button type="button" class="btn-primary" onclick={downloadBackupCodes}>
						<Download size={14} aria-hidden="true" />
						{m.auth_download_codes()}
					</button>
				</div>
			{/if}
		</div>
	{/if}
</div>

<style>
	.twofa {
		display: flex;
		flex-direction: column;
		gap: 14px;
	}

	.header {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 10px;
	}

	.title-row {
		display: inline-flex;
		align-items: center;
		gap: 8px;
	}

	:global(.lead-icon) {
		color: var(--color-primary);
	}

	.title {
		margin: 0;
		font-size: 15px;
		font-weight: 600;
		color: var(--color-text-primary);
	}

	.badge {
		display: inline-flex;
		align-items: center;
		padding: 3px 10px;
		border-radius: 999px;
		font-size: 12px;
		font-weight: 600;
	}

	.badge-ok {
		background: color-mix(in srgb, var(--color-success) 14%, transparent);
		color: var(--color-success);
	}

	.intro,
	.hint {
		margin: 0;
		font-size: 13px;
		line-height: 1.55;
		color: var(--color-text-secondary);
	}

	.methods {
		display: flex;
		flex-direction: column;
		gap: 10px;
	}

	.method-card {
		display: flex;
		flex-direction: column;
		gap: 12px;
		padding: 14px;
		border-radius: var(--radius-lg);
		border: 1px solid var(--color-border);
		background: var(--color-bg-secondary);
	}

	.method-head,
	.method-row {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
	}

	.method-row {
		padding: 12px 14px;
		border-radius: var(--radius-lg);
		border: 1px solid var(--color-border);
		background: var(--color-bg-secondary);
	}

	.method-info {
		display: flex;
		flex-direction: column;
		gap: 3px;
		min-width: 0;
		flex: 1 1 220px;
	}

	.method-title {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		font-size: 13.5px;
		font-weight: 600;
		color: var(--color-text-primary);
	}

	.method-desc {
		font-size: 12.5px;
		line-height: 1.45;
		color: var(--color-text-secondary);
	}

	.app-list {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-direction: column;
		gap: 8px;
	}

	.app-bar {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 10px;
		padding: 10px 12px;
		border-radius: var(--radius-md);
		border: 1px solid var(--color-border);
		background: var(--color-bg-primary);
	}

	.app-bar-main {
		display: flex;
		align-items: center;
		gap: 10px;
		min-width: 0;
		flex: 1 1 200px;
	}

	.app-bar-icon {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 30px;
		height: 30px;
		border-radius: var(--radius-md);
		background: color-mix(in srgb, var(--color-primary) 12%, transparent);
		color: var(--color-primary);
		flex-shrink: 0;
	}

	.app-bar-text {
		display: flex;
		flex-direction: column;
		gap: 2px;
		min-width: 0;
	}

	.app-bar-name {
		font-size: 13.5px;
		font-weight: 600;
		color: var(--color-text-primary);
		overflow-wrap: anywhere;
	}

	.app-bar-meta {
		font-size: 12px;
		color: var(--color-text-secondary);
	}

	.app-bar-actions {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		flex-shrink: 0;
	}

	.rename-form {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 8px;
		width: 100%;
	}

	.last-hint {
		margin: 0;
		font-size: 12px;
		color: var(--color-text-secondary);
	}

	.inline-panel {
		display: flex;
		flex-direction: column;
		gap: 10px;
		padding: 12px;
		border-radius: var(--radius-md);
		border: 1px solid var(--color-border);
		background: var(--color-bg-primary);
	}

	.danger-panel {
		border-color: color-mix(in srgb, var(--color-error) 35%, transparent);
	}

	.pill {
		display: inline-flex;
		align-items: center;
		gap: 5px;
		padding: 3px 9px;
		border-radius: 999px;
		font-size: 12px;
		font-weight: 600;
		white-space: nowrap;
	}

	.pill-ok {
		background: color-mix(in srgb, var(--color-success) 14%, transparent);
		color: var(--color-success);
	}

	.pill-warn {
		background: color-mix(in srgb, var(--color-warning) 16%, transparent);
		color: var(--color-warning);
	}

	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
	}

	.subpanel {
		display: flex;
		flex-direction: column;
		gap: 12px;
		padding: 16px;
		border-radius: var(--radius-lg);
		border: 1px solid var(--color-border);
		background: var(--color-bg-secondary);
	}

	.subpanel-title {
		margin: 0;
		font-size: 14px;
		font-weight: 600;
		color: var(--color-text-primary);
	}

	.loading-row {
		display: inline-flex;
		align-items: center;
		gap: 8px;
		font-size: 13px;
		color: var(--color-text-secondary);
		padding: 12px 0;
	}

	.add-layout {
		display: flex;
		flex-wrap: wrap;
		align-items: flex-start;
		gap: 18px;
	}

	.add-form {
		flex: 1 1 260px;
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 14px;
	}

	.field-group {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 6px;
	}

	.field-label {
		font-size: 12.5px;
		font-weight: 600;
		color: var(--color-text-primary);
	}

	.chips {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
	}

	.chip {
		padding: 4px 10px;
		border-radius: 999px;
		border: 1px solid var(--color-border);
		background: var(--color-bg-primary);
		color: var(--color-text-secondary);
		font-size: 12px;
		font-weight: 500;
		cursor: pointer;
		transition: border-color var(--transition-fast), color var(--transition-fast), background var(--transition-fast);
	}

	.chip:hover:not(:disabled) {
		border-color: var(--color-primary);
		color: var(--color-text-primary);
	}

	.chip.selected {
		border-color: var(--color-primary);
		background: color-mix(in srgb, var(--color-primary) 12%, transparent);
		color: var(--color-primary);
		font-weight: 600;
	}

	.inline-form {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 10px;
	}

	.field {
		width: 100%;
		max-width: 260px;
		padding: 8px 12px;
		border-radius: var(--radius-md);
		border: 1px solid var(--color-border);
		background: var(--color-bg-primary);
		color: var(--color-text-primary);
		font: inherit;
		font-size: 13.5px;
		line-height: 1.35;
	}

	.inline-form .field {
		flex: 0 1 240px;
		width: auto;
	}

	.field-compact {
		flex: 1 1 200px;
		max-width: 260px;
		padding: 6px 10px;
		font-size: 13px;
	}

	.code-input {
		max-width: 140px;
		flex: 0 0 140px;
		text-align: center;
		font-size: 1.05rem;
		font-weight: 700;
		letter-spacing: 0.22em;
	}

	.qr-box {
		display: flex;
		justify-content: flex-start;
	}

	.qr-box img {
		border-radius: var(--radius-md);
		border: 1px solid var(--color-border);
		background: #fff;
		padding: 8px;
	}

	.secret-row {
		display: flex;
		flex-direction: column;
		gap: 6px;
	}

	.secret-label {
		font-size: 12px;
		font-weight: 600;
		color: var(--color-text-secondary);
	}

	.secret-line {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 8px;
	}

	.secret-line code {
		padding: 7px 10px;
		border-radius: var(--radius-md);
		border: 1px solid var(--color-border);
		background: var(--color-bg-primary);
		color: var(--color-text-primary);
		font-size: 12.5px;
		letter-spacing: 0.06em;
		overflow-wrap: anywhere;
	}

	.uri-details {
		font-size: 12.5px;
		color: var(--color-text-secondary);
	}

	.uri-details summary {
		cursor: pointer;
	}

	.uri-code {
		margin: 8px 0 0;
		padding: 8px 10px;
		border-radius: var(--radius-md);
		background: var(--color-bg-primary);
		border: 1px solid var(--color-border);
		font-family: ui-monospace, monospace;
		font-size: 11.5px;
		word-break: break-all;
	}

	.backup-grid {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(120px, 1fr));
		gap: 8px;
	}

	.backup-code {
		padding: 8px 10px;
		font-family: ui-monospace, monospace;
		font-size: 13px;
		text-align: center;
		color: var(--color-text-primary);
		background: var(--color-bg-primary);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);
	}

	.btn-primary,
	.btn-secondary,
	.btn-danger,
	.btn-ghost-sm,
	.btn-danger-sm {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		border-radius: var(--radius-full);
		font-size: 13px;
		font-weight: 600;
		cursor: pointer;
		transition: opacity var(--transition-fast), background var(--transition-fast), color var(--transition-fast);
	}

	.btn-primary,
	.btn-secondary,
	.btn-danger {
		padding: 8px 14px;
	}

	.btn-sm {
		padding: 6px 12px;
		font-size: 12.5px;
	}

	.btn-ghost-sm,
	.btn-danger-sm {
		padding: 5px 10px;
		font-size: 12px;
		border: 1px solid var(--color-border);
		background: var(--color-bg-secondary);
		color: var(--color-text-primary);
	}

	.btn-ghost-sm:hover:not(:disabled) {
		background: var(--color-bg-tertiary);
	}

	.btn-danger-sm {
		color: var(--color-error);
		border-color: color-mix(in srgb, var(--color-error) 28%, var(--color-border));
	}

	.btn-danger-sm:hover:not(:disabled) {
		background: color-mix(in srgb, var(--color-error) 10%, transparent);
	}

	.btn-danger-sm:disabled,
	.btn-ghost-sm:disabled {
		opacity: 0.45;
		cursor: not-allowed;
	}

	.btn-primary {
		border: none;
		background: var(--color-primary);
		color: var(--color-on-primary);
	}

	.btn-danger {
		border: none;
		background: var(--color-error);
		color: #fff;
	}

	.btn-secondary {
		border: 1px solid var(--color-border);
		background: var(--color-bg-primary);
		color: var(--color-text-primary);
	}

	.btn-primary:hover:not(:disabled),
	.btn-danger:hover:not(:disabled) {
		opacity: 0.9;
	}

	.btn-secondary:hover:not(:disabled) {
		background: var(--color-bg-tertiary);
	}

	.btn-primary:disabled,
	.btn-danger:disabled,
	.btn-secondary:disabled {
		opacity: 0.55;
		cursor: not-allowed;
	}

	.error {
		margin: 0;
		font-size: 13px;
		color: var(--color-error);
	}

	.success {
		margin: 0;
		font-size: 13px;
		color: var(--color-success);
	}

	:global(.spin) {
		animation: spin 0.8s linear infinite;
	}

	@keyframes spin {
		to {
			transform: rotate(360deg);
		}
	}
</style>
