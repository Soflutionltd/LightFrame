<!--
  LIGHTFRAME — Assistant de première installation propriétaire (/setup)
  5 étapes : Compte propriétaire -> 2FA TOTP -> Premier site -> E-mail -> IA (facultative)
-->
<script lang="ts">
	import '#lib/styles/admin.css';
	import { onMount } from 'svelte';
	import { enhance } from '$app/forms';
	import { goto, invalidateAll } from '$app/navigation';
	import QRCode from 'qrcode';
	import {
		ArrowRight,
		AtSign,
		Check,
		Copy,
		Download,
		Eye,
		EyeOff,
		KeyRound,
		Loader2,
		Lock,
		Mail,
		ShieldCheck,
		Sparkles,
		User
	} from '#lib/components/icons.js';
	import AdminChrome from '#lib/components/app/AdminChrome.svelte';
	import BrandHead from '#lib/components/brand/BrandHead.svelte';
	import LightframeLogo from '#lib/components/brand/LightframeLogo.svelte';
	import PasswordRules from '#lib/components/PasswordRules.svelte';
	import { emailOtp, signIn, signUp, twoFactor } from '#lib/auth-client.js';
	import { SITE_THEMES, applySiteTheme, siteTheme, type SiteThemeId } from '#lib/site-themes.js';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/i18n.js';
	import { languageAutonym } from '#lib/content-i18n/public-text.js';
	import { SITE_LANGUAGES, isSiteLanguage, type SiteLanguage } from '#lib/utils/site-settings.js';
	import { authErrorText } from '#lib/utils/auth-errors.js';
	import { MAX_PASSWORD, MIN_PASSWORD, newPasswordError } from '#lib/utils/password-limits.js';
	import { consumePending2faPassword, rememberPending2faPassword } from '#lib/utils/pending-2fa-password.js';
	import { MAX_NAME_PART, MAX_USERNAME, MIN_USERNAME, validateUserIdentity } from '#lib/utils/user-identity.js';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	const STEP_ORDER = ['account', 'twofa', 'site', 'email', 'ai'] as const;
	type VisualStep = (typeof STEP_ORDER)[number];

	let activeStepIndex = $derived.by(() => {
		if (data.step === 'done') return STEP_ORDER.length;
		const idx = STEP_ORDER.indexOf(data.step as VisualStep);
		return idx === -1 ? 0 : idx;
	});

	let stepLabels = $derived<Record<VisualStep, string>>({
		account: m.setup_step_account(),
		twofa: m.setup_step_twofa(),
		site: m.setup_step_site(),
		email: m.setup_step_email(),
		ai: m.setup_step_ai()
	});

	// --- Étape 1 : Compte propriétaire ---
	let username = $state('');
	let firstName = $state('');
	let lastName = $state('');
	let ownerEmail = $state('');
	let ownerPassword = $state('');
	let ownerConfirm = $state('');
	let showPassword = $state(false);
	let creatingOwner = $state(false);
	let ownerError = $state('');
	let ownerInfo = $state('');
	let ownerNeedsEmailCode = $state(false);
	let ownerVerifyCode = $state('');
	let lastAutoOwnerCode = $state('');
	let ownerResending = $state(false);

	async function completeOwnerSignIn(email: string, pw: string) {
		const { error: signInError } = await signIn.email({ email, password: pw });
		if (signInError) {
			if (signInError.code === 'EMAIL_NOT_VERIFIED') {
				ownerNeedsEmailCode = true;
				ownerVerifyCode = '';
				lastAutoOwnerCode = '';
				ownerError = '';
				return;
			}
			ownerError = authErrorText(signInError);
			return;
		}
		rememberPending2faPassword(pw);
		await invalidateAll();
		const remembered = consumePending2faPassword();
		if (remembered) {
			twoFaSubStep = 'auto';
			void enableTwoFactorWithPassword(remembered);
		}
	}

	async function handleCreateOwner(event: SubmitEvent) {
		event.preventDefault();
		ownerError = '';
		ownerInfo = '';

		const identity = validateUserIdentity({ username, firstName, lastName });
		if (!identity.ok) {
			ownerError = identity.message;
			return;
		}
		const weak = newPasswordError(ownerPassword);
		if (weak) {
			ownerError = weak;
			return;
		}
		if (ownerPassword !== ownerConfirm) {
			ownerError = m.auth_passwords_mismatch();
			return;
		}

		creatingOwner = true;
		try {
			const trimmedEmail = ownerEmail.trim();
			const payload = {
				email: trimmedEmail,
				password: ownerPassword,
				name: identity.value.fullName,
				username: identity.value.username,
				displayUsername: identity.value.displayUsername,
				first_name: identity.value.firstName,
				last_name: identity.value.lastName
			};
			const { error } = await signUp.email(payload as Parameters<typeof signUp.email>[0]);
			if (error) {
				ownerError = authErrorText(error);
				return;
			}
			if (data.email.configured) {
				ownerNeedsEmailCode = true;
				ownerVerifyCode = '';
				lastAutoOwnerCode = '';
				return;
			}
			await completeOwnerSignIn(trimmedEmail, ownerPassword);
		} catch {
			ownerError = m.auth_err_generic();
		} finally {
			creatingOwner = false;
		}
	}

	async function verifyOwnerEmailCode() {
		ownerError = '';
		ownerInfo = '';
		const cleaned = ownerVerifyCode.replace(/\s+/g, '');
		if (!/^\d{6}$/.test(cleaned)) {
			ownerError = m.auth_err_code_invalid();
			return;
		}
		creatingOwner = true;
		try {
			const trimmedEmail = ownerEmail.trim();
			const { error } = await emailOtp.verifyEmail({ email: trimmedEmail, otp: cleaned });
			if (error) {
				ownerError = authErrorText(error);
				return;
			}
			ownerNeedsEmailCode = false;
			await completeOwnerSignIn(trimmedEmail, ownerPassword);
		} catch {
			ownerError = m.auth_err_generic();
		} finally {
			creatingOwner = false;
		}
	}

	async function handleVerifyOwnerEmail(event: SubmitEvent) {
		event.preventDefault();
		await verifyOwnerEmailCode();
	}

	function handleOwnerCodeInput() {
		const cleaned = ownerVerifyCode.replace(/\s+/g, '');
		if (cleaned.length < 6) {
			lastAutoOwnerCode = '';
			return;
		}
		if (/^\d{6}$/.test(cleaned) && !creatingOwner && cleaned !== lastAutoOwnerCode) {
			lastAutoOwnerCode = cleaned;
			void verifyOwnerEmailCode();
		}
	}

	async function handleResendOwnerCode() {
		ownerError = '';
		ownerInfo = '';
		ownerResending = true;
		try {
			const trimmedEmail = ownerEmail.trim();
			const { error } = await emailOtp.sendVerificationOtp({
				email: trimmedEmail,
				type: 'email-verification'
			});
			if (error) {
				ownerError = authErrorText(error);
				return;
			}
			ownerInfo = m.auth_verify_email_resent({ email: trimmedEmail });
		} catch {
			ownerError = m.auth_err_generic();
		} finally {
			ownerResending = false;
		}
	}

	// --- Étape 2 : Double authentification TOTP ---
	type TwoFaSubStep = 'auto' | 'password' | 'verify' | 'backup';
	let suggestedApps = $derived(['1Password', 'Google Authenticator', m.auth_totp_app_apple_passwords(), 'Authy']);
	let twoFaSubStep = $state<TwoFaSubStep>('password');
	let appName = $state('');
	let twoFaPassword = $state('');
	let totpCode = $state('');
	let lastAutoTotpCode = $state('');
	let twoFaLoading = $state(false);
	let twoFaError = $state('');
	let qrDataUrl = $state('');
	let totpURI = $state('');
	let manualSecret = $state('');
	let backupCodes = $state<string[]>([]);
	let copiedBackup = $state(false);
	let copiedSecret = $state(false);
	let codesConfirmed = $state(false);

	function extractSecret(uri: string): string {
		try {
			return new URL(uri).searchParams.get('secret') ?? '';
		} catch {
			return '';
		}
	}

	async function enableTwoFactorWithPassword(rawPassword: string) {
		twoFaError = '';
		twoFaLoading = true;
		try {
			const { data: res, error } = await twoFactor.enable({ password: rawPassword, method: 'totp' });
			if (error || !res) {
				twoFaError = error?.status === 429 ? m.auth_err_rate_limited() : m.auth_enable_failed();
				twoFaSubStep = 'password';
				return;
			}
			if (res.method !== 'totp') {
				twoFaError = m.auth_totp_unavailable();
				twoFaSubStep = 'password';
				return;
			}
			totpURI = res.totpURI;
			manualSecret = extractSecret(res.totpURI);
			backupCodes = res.backupCodes ?? [];
			qrDataUrl = await QRCode.toDataURL(res.totpURI, { margin: 1, width: 220 });
			totpCode = '';
			lastAutoTotpCode = '';
			twoFaSubStep = 'verify';
		} catch {
			twoFaError = m.auth_err_generic();
			twoFaSubStep = 'password';
		} finally {
			twoFaLoading = false;
		}
	}

	onMount(() => {
		if (data.step === 'twofa') {
			const remembered = consumePending2faPassword();
			if (remembered) {
				twoFaSubStep = 'auto';
				void enableTwoFactorWithPassword(remembered);
			}
		}
	});

	async function handleEnableTwoFa(event: SubmitEvent) {
		event.preventDefault();
		await enableTwoFactorWithPassword(twoFaPassword);
	}

	async function verifyTotpCode() {
		twoFaError = '';
		const cleaned = totpCode.replace(/\s+/g, '');
		if (!/^\d{6}$/.test(cleaned)) {
			twoFaError = m.auth_err_code_invalid();
			return;
		}
		twoFaLoading = true;
		try {
			const { error } = await twoFactor.verifyTotp({ code: cleaned });
			if (error) {
				twoFaError = authErrorText(error);
				return;
			}
			const resolvedName = appName.trim() || m.profile_2fa_app_default_name();
			await fetch('/api/account/two-factor/authenticators', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ action: 'name-initial', name: resolvedName })
			}).catch(() => {});
			twoFaSubStep = 'backup';
		} catch {
			twoFaError = m.auth_err_generic();
		} finally {
			twoFaLoading = false;
		}
	}

	async function handleVerifyTotp(event: SubmitEvent) {
		event.preventDefault();
		await verifyTotpCode();
	}

	function handleTotpCodeInput() {
		const cleaned = totpCode.replace(/\s+/g, '');
		if (cleaned.length < 6) {
			lastAutoTotpCode = '';
			return;
		}
		if (/^\d{6}$/.test(cleaned) && !twoFaLoading && cleaned !== lastAutoTotpCode) {
			lastAutoTotpCode = cleaned;
			void verifyTotpCode();
		}
	}

	async function copySecret() {
		if (!manualSecret) return;
		try {
			await navigator.clipboard.writeText(manualSecret);
			copiedSecret = true;
			setTimeout(() => (copiedSecret = false), 2000);
		} catch {
			twoFaError = m.auth_copy_failed();
		}
	}

	async function copyBackupCodes() {
		try {
			await navigator.clipboard.writeText(backupCodes.join('\n'));
			copiedBackup = true;
			setTimeout(() => (copiedBackup = false), 2000);
		} catch {
			twoFaError = m.auth_copy_failed();
		}
	}

	function downloadBackupCodes() {
		if (!backupCodes.length) return;
		const lines = [
			`LightFrame - ${m.profile_2fa_title()}`,
			data.userEmail ? `${m.profile_email()}: ${data.userEmail}` : '',
			'',
			...backupCodes
		].filter((line, idx) => idx !== 1 || line.length > 0);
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

	async function continueAfterTwoFa() {
		await invalidateAll();
	}

	// --- Étape 3 : Premier site ---
	let siteName = $state('');
	let siteSlug = $state('');
	let slugTouched = $state(false);
	let preset = $state<SiteThemeId>('galerie');
	let creatingSite = $state(false);
	let siteError = $state<string | null>(null);
	const accountLocale = getLocale();
	let siteLanguage = $state<SiteLanguage>(isSiteLanguage(accountLocale) ? accountLocale : 'fr');

	function slugify(name: string): string {
		return (
			name
				.trim()
				.toLowerCase()
				.normalize('NFD')
				.replace(/\p{M}/gu, '')
				.replace(/[^a-z0-9\s-]/g, '')
				.replace(/\s+/g, '-')
				.replace(/-+/g, '-')
				.replace(/^-|-$/g, '') || 'site'
		);
	}

	$effect(() => {
		const n = siteName;
		if (!slugTouched) siteSlug = slugify(n);
	});

	async function createSite() {
		siteError = null;
		const name = siteName.trim();
		if (!name) {
			siteError = m.setup_err_name();
			return;
		}
		creatingSite = true;
		try {
			const res = await fetch('/api/sites', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({
					name,
					slug: siteSlug.trim() || slugify(name),
					language: siteLanguage,
					global_styles: applySiteTheme({}, siteTheme(preset))
				})
			});
			const body = (await res.json().catch(() => ({}))) as { id?: string; message?: string };
			if (!res.ok || !body.id) throw new Error(body.message || m.setup_create_failed());
			await goto('/setup?step=email', { invalidateAll: true });
		} catch (err) {
			siteError = err instanceof Error ? err.message : m.setup_create_failed();
		} finally {
			creatingSite = false;
		}
	}

	// --- Étape 4 : E-mail ---
	let showSmtpForm = $state(false);
	let smtpHost = $state('');
	let smtpPort = $state('587');
	let smtpSecurity = $state<'starttls' | 'tls'>('starttls');
	let smtpUsername = $state('');
	let smtpPassword = $state('');
	let smtpFromEmail = $state('');
	let smtpFromName = $state('');

	$effect(() => {
		if (data.email.smtp && !smtpHost) {
			smtpHost = data.email.smtp.host;
			smtpPort = String(data.email.smtp.port);
			smtpSecurity = data.email.smtp.security;
			smtpUsername = data.email.smtp.username;
			smtpFromEmail = data.email.smtp.fromEmail;
			smtpFromName = data.email.smtp.fromName;
		} else if (!smtpFromName && data.site?.name) {
			smtpFromName = data.site.name;
		}
	});

	// --- Étape 5 : IA (facultative) ---
	let selectedAiProvider = $state<'anthropic' | 'openai' | 'gemini'>('anthropic');
	let aiApiKey = $state('');
	let openRouterLoading = $state(false);
	let aiClientError = $state('');

	async function connectOpenRouter() {
		if (!data.site) return;
		aiClientError = '';
		openRouterLoading = true;
		try {
			const res = await fetch(`/api/sites/${encodeURIComponent(data.site.id)}/ai-settings/openrouter/start`, {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ returnTo: '/setup?step=ai', popup: false })
			});
			const body = (await res.json().catch(() => ({}))) as { authUrl?: string; message?: string };
			if (!res.ok || !body.authUrl) {
				throw new Error(body.message || m.aichat_err_unavailable());
			}
			window.location.href = body.authUrl;
		} catch (err) {
			aiClientError = err instanceof Error ? err.message : m.aichat_err_unavailable();
			openRouterLoading = false;
		}
	}
</script>

<BrandHead />
<AdminChrome />

<svelte:head>
	<title>{m.setup_title()} | Lightframe</title>
</svelte:head>

<div class="setup">
	<div class="panel">
		<div class="brand notranslate" translate="no">
			<LightframeLogo height={24} />
		</div>

		{#if data.step !== 'done' && (!data.tokenRequired || data.tokenAuthorized)}
			<ol class="stepper" aria-label={m.setup_steps_aria()}>
				{#each STEP_ORDER as stepId, idx (stepId)}
					<li class:active={idx === activeStepIndex} class:completed={idx < activeStepIndex}>
						<span class="step-dot">
							{#if idx < activeStepIndex}
								<Check size={12} aria-hidden="true" />
							{:else}
								{idx + 1}
							{/if}
						</span>
						<span class="step-label">{stepLabels[stepId]}</span>
					</li>
				{/each}
			</ol>
		{/if}

		{#if data.tokenRequired && !data.tokenAuthorized}
			<div class="lead-mark"><KeyRound size={24} /></div>
			<h1>{m.setup_token_title()}</h1>
			<p class="lead">{m.setup_token_lead()}</p>

			{#if data.tokenError || (form && 'action' in form && form.action === 'unlockToken' && 'message' in form && form.message)}
				<p class="error" role="alert">
					{(form && 'message' in form && form.message) || m.setup_err_token_invalid()}
				</p>
			{/if}

			<form method="POST" action="?/unlockToken" use:enhance class="form-stack">
				<div class="field">
					<label for="setup-token">{m.setup_token_label()}</label>
					<input
						id="setup-token"
						name="token"
						type="text"
						class="mono"
						autocomplete="off"
						placeholder={m.setup_token_placeholder()}
						required
					/>
				</div>
				<button type="submit" class="btn primary full">
					{m.setup_token_submit()}
					<ArrowRight size={16} />
				</button>
			</form>
		{:else if data.step === 'account' && ownerNeedsEmailCode}
			<div class="lead-mark"><Mail size={24} /></div>
			<h1>{m.auth_verify_email_title()}</h1>
			<p class="lead">{m.auth_verify_email_subtitle({ email: ownerEmail.trim() })}</p>

			{#if ownerError}
				<p class="error" role="alert">{ownerError}</p>
			{:else if ownerInfo}
				<div class="status-box ok"><Check size={16} /><span>{ownerInfo}</span></div>
			{/if}

			<form class="form-stack" onsubmit={handleVerifyOwnerEmail}>
				<div class="field">
					<label for="setup-owner-email-code">{m.auth_verify_email_code_label()}</label>
					<input
						id="setup-owner-email-code"
						name="code"
						type="text"
						class="code-input"
						inputmode="numeric"
						autocomplete="one-time-code"
						maxlength="7"
						placeholder="000000"
						bind:value={ownerVerifyCode}
						oninput={handleOwnerCodeInput}
						required
						disabled={creatingOwner}
					/>
				</div>
				<button type="submit" class="btn primary full" disabled={creatingOwner}>
					{#if creatingOwner}<Loader2 class="spin" size={16} /> {m.auth_verifying()}{:else}{m.auth_verify_email_submit()}{/if}
				</button>
				<button type="button" class="btn ghost full" onclick={handleResendOwnerCode} disabled={creatingOwner || ownerResending}>
					{m.auth_verify_email_resend()}
				</button>
			</form>
		{:else if data.step === 'account' && data.hasUsers && !data.authed}
			<h1>{m.setup_welcome()}</h1>
			<p class="lead">{m.setup_sign_in_first()}</p>
			<a class="btn primary full" href={data.isSiteInstance ? '/admin/login' : '/admin'}>
				{m.setup_sign_in()}
				<ArrowRight size={16} />
			</a>
		{:else if data.step === 'account'}
			<h1>{m.setup_owner_title()}</h1>
			<p class="lead">{m.setup_owner_lead()}</p>

			{#if ownerError}
				<p class="error" role="alert">{ownerError}</p>
			{/if}

			<form class="form-stack" onsubmit={handleCreateOwner}>
				<div class="field">
					<label for="owner-username">{m.auth_username()}</label>
					<div class="input-wrap">
						<AtSign class="input-icon" size={16} aria-hidden="true" />
						<input
							id="owner-username"
							name="username"
							type="text"
							class="with-icon"
							autocomplete="username"
							autocapitalize="none"
							spellcheck="false"
							minlength={MIN_USERNAME}
							maxlength={MAX_USERNAME}
							placeholder={m.auth_username_placeholder()}
							bind:value={username}
							required
							disabled={creatingOwner}
						/>
					</div>
				</div>

				<div class="two-cols">
					<div class="field">
						<label for="owner-first">{m.auth_first_name()}</label>
						<div class="input-wrap">
							<User class="input-icon" size={16} aria-hidden="true" />
							<input
								id="owner-first"
								name="firstName"
								type="text"
								class="with-icon"
								autocomplete="given-name"
								maxlength={MAX_NAME_PART}
								bind:value={firstName}
								required
								disabled={creatingOwner}
							/>
						</div>
					</div>
					<div class="field">
						<label for="owner-last">{m.auth_last_name()}</label>
						<div class="input-wrap">
							<User class="input-icon" size={16} aria-hidden="true" />
							<input
								id="owner-last"
								name="lastName"
								type="text"
								class="with-icon"
								autocomplete="family-name"
								maxlength={MAX_NAME_PART}
								bind:value={lastName}
								required
								disabled={creatingOwner}
							/>
						</div>
					</div>
				</div>

				<div class="field">
					<label for="owner-email">{m.profile_email()}</label>
					<div class="input-wrap">
						<Mail class="input-icon" size={16} aria-hidden="true" />
						<input
							id="owner-email"
							name="email"
							type="email"
							class="with-icon"
							autocomplete="email"
							placeholder={m.auth_email_placeholder()}
							bind:value={ownerEmail}
							required
							disabled={creatingOwner}
						/>
					</div>
				</div>

				<div class="field">
					<label for="owner-pw">{m.auth_password()}</label>
					<div class="input-wrap">
						<Lock class="input-icon" size={16} aria-hidden="true" />
						<input
							id="owner-pw"
							name="password"
							type={showPassword ? 'text' : 'password'}
							class="with-icon with-toggle"
							autocomplete="new-password"
							placeholder="••••••••"
							minlength={MIN_PASSWORD}
							maxlength={MAX_PASSWORD}
							bind:value={ownerPassword}
							required
							disabled={creatingOwner}
						/>
						<button
							type="button"
							class="toggle-pw"
							onclick={() => (showPassword = !showPassword)}
							aria-label={showPassword ? m.auth_hide_password() : m.auth_show_password()}
						>
							{#if showPassword}<EyeOff size={16} />{:else}<Eye size={16} />{/if}
						</button>
					</div>
				</div>

				<div class="field">
					<label for="owner-confirm">{m.auth_confirm_password()}</label>
					<div class="input-wrap">
						<Lock class="input-icon" size={16} aria-hidden="true" />
						<input
							id="owner-confirm"
							name="confirm"
							type={showPassword ? 'text' : 'password'}
							class="with-icon"
							autocomplete="new-password"
							placeholder="••••••••"
							minlength={MIN_PASSWORD}
							maxlength={MAX_PASSWORD}
							bind:value={ownerConfirm}
							required
							disabled={creatingOwner}
						/>
					</div>
				</div>

				<PasswordRules id="setup-pw-rules" password={ownerPassword} confirm={ownerConfirm} />

				<button type="submit" class="btn primary full" disabled={creatingOwner}>
					{#if creatingOwner}
						<Loader2 class="spin" size={16} />
						{m.auth_creating_account()}
					{:else}
						{m.setup_owner_submit()}
						<ArrowRight size={16} />
					{/if}
				</button>
			</form>
		{:else if data.step === 'twofa'}
			<div class="lead-mark"><ShieldCheck size={24} /></div>
			<h1>{m.auth_secure_title()}</h1>

			{#if twoFaSubStep === 'auto'}
				<p class="lead">{m.auth_generating()}</p>
				<div class="center-loader" role="status"><Loader2 class="spin" size={24} /></div>
			{:else if twoFaSubStep === 'password'}
				<p class="lead">{m.auth_secure_password_step()}</p>
				{#if twoFaError}<p class="error" role="alert">{twoFaError}</p>{/if}
				<form class="form-stack" onsubmit={handleEnableTwoFa}>
					<div class="field">
						<label for="setup-2fa-pw">{m.auth_password()}</label>
						<div class="input-wrap">
							<Lock class="input-icon" size={16} aria-hidden="true" />
							<input
								id="setup-2fa-pw"
								type="password"
								class="with-icon"
								autocomplete="current-password"
								placeholder="••••••••"
								bind:value={twoFaPassword}
								required
								disabled={twoFaLoading}
							/>
						</div>
					</div>
					<button type="submit" class="btn primary full" disabled={twoFaLoading || !twoFaPassword}>
						{#if twoFaLoading}<Loader2 class="spin" size={16} /> {m.auth_generating()}{:else}{m.auth_continue()}{/if}
					</button>
				</form>
			{:else if twoFaSubStep === 'verify'}
				<p class="lead">{m.auth_scan_qr_apps()}</p>

				{#if qrDataUrl}
					<div class="qr-wrap">
						<img src={qrDataUrl} alt={m.auth_qr_alt()} width="200" height="200" />
					</div>
				{/if}

				{#if manualSecret}
					<div class="manual-box">
						<span class="manual-label">{m.auth_manual_key_label()}</span>
						<div class="manual-row">
							<code>{manualSecret}</code>
							<button type="button" class="btn-inline" onclick={copySecret}>
								{#if copiedSecret}<Check size={14} /> {m.common_copied()}{:else}<Copy size={14} /> {m.common_copy()}{/if}
							</button>
						</div>
					</div>
				{/if}

				{#if twoFaError}<p class="error" role="alert">{twoFaError}</p>{/if}

				<form class="form-stack" onsubmit={handleVerifyTotp}>
					<div class="field">
						<label for="setup-app-name">{m.auth_totp_app_name_label()}</label>
						<input
							id="setup-app-name"
							type="text"
							maxlength="60"
							placeholder={m.auth_totp_app_name_placeholder()}
							bind:value={appName}
							disabled={twoFaLoading}
						/>
						<div class="chips">
							{#each suggestedApps as suggestion (suggestion)}
								<button
									type="button"
									class="chip"
									class:selected={appName.trim() === suggestion}
									onclick={() => (appName = suggestion)}
									disabled={twoFaLoading}
								>
									{suggestion}
								</button>
							{/each}
						</div>
					</div>

					<div class="field">
						<label for="setup-totp-code">{m.auth_six_digit_code()}</label>
						<input
							id="setup-totp-code"
							type="text"
							class="code-input"
							inputmode="numeric"
							autocomplete="one-time-code"
							maxlength="7"
							placeholder="000000"
							bind:value={totpCode}
							oninput={handleTotpCodeInput}
							required
							disabled={twoFaLoading}
						/>
					</div>

					<button type="submit" class="btn primary full" disabled={twoFaLoading || totpCode.replace(/\s+/g, '').length < 6}>
						{#if twoFaLoading}<Loader2 class="spin" size={16} /> {m.auth_verifying()}{:else}{m.auth_enable_2fa()}{/if}
					</button>
				</form>
			{:else}
				<p class="lead">{m.auth_backup_intro()}</p>
				<div class="backup-grid">
					{#each backupCodes as bc (bc)}
						<span class="backup-code">{bc}</span>
					{/each}
				</div>
				<div class="two-cols">
					<button type="button" class="btn ghost full" onclick={copyBackupCodes}>
						{#if copiedBackup}<Check size={15} /> {m.auth_copied()}{:else}<Copy size={15} /> {m.auth_copy_codes()}{/if}
					</button>
					<button type="button" class="btn ghost full" onclick={downloadBackupCodes}>
						<Download size={15} />
						{m.auth_download_codes()}
					</button>
				</div>
				<label class="confirm-check">
					<input type="checkbox" bind:checked={codesConfirmed} />
					<span>{m.auth_backup_confirm_saved()}</span>
				</label>
				<button type="button" class="btn primary full" disabled={!codesConfirmed} onclick={continueAfterTwoFa}>
					{m.auth_codes_saved()}
					<ArrowRight size={16} />
				</button>
			{/if}
		{:else if data.step === 'site'}
			<h1>{m.setup_first_site()}</h1>
			<p class="lead">{m.setup_first_lead()}</p>

			<div class="field">
				<label for="name">{m.set_name()}</label>
				<input id="name" type="text" bind:value={siteName} placeholder={m.setup_name_ph()} />
			</div>
			<div class="field">
				<label for="slug">{m.setup_slug()}</label>
				<input
					id="slug"
					type="text"
					class="mono"
					bind:value={siteSlug}
					oninput={() => (slugTouched = true)}
					placeholder="studio-lumiere"
				/>
			</div>
			<div class="field">
				<label for="site-language">{m.set_language()}</label>
				<select id="site-language" bind:value={siteLanguage}>
					{#each SITE_LANGUAGES as language (language.id)}
						<option value={language.id}>{languageAutonym(language.id)}</option>
					{/each}
				</select>
			</div>

			<div class="field">
				<span class="lbl">{m.setup_theme()}</span>
				<div class="presets">
					{#each SITE_THEMES as theme (theme.id)}
						<button
							type="button"
							class="preset"
							class:sel={preset === theme.id}
							onclick={() => (preset = theme.id)}
						>
							<span class="swatches">
								{#each [theme.colors.background, theme.colors.text, theme.colors.accent] as swatch, i (i)}<span style:background={swatch}></span>{/each}
							</span>
							{theme.name()}
						</button>
					{/each}
				</div>
			</div>

			{#if siteError}<p class="error" role="alert">{siteError}</p>{/if}

			<button type="button" class="btn primary full" onclick={createSite} disabled={creatingSite || !siteName.trim()}>
				{#if creatingSite}
					<Loader2 class="spin" size={16} /> {m.setup_creating()}
				{:else}
					{m.auth_continue()} <ArrowRight size={16} />
				{/if}
			</button>
		{:else if data.step === 'email'}
			<div class="lead-mark"><Mail size={24} /></div>
			<h1>{m.setup_email_title()}</h1>
			<p class="lead">{m.setup_email_lead()}</p>

			{#if data.email.cloudflareEmail}
				<div class="status-box ok">
					<Check size={16} />
					<span>{m.setup_email_cf_detected()}</span>
				</div>
			{/if}

			{#if data.email.resendConnection && !data.email.resendConnection.revoked}
				<div class="status-box ok">
					<Check size={16} />
					<span>{m.resend_connected_toast()}</span>
				</div>
			{:else if data.email.smtp}
				<div class="status-box ok">
					<Check size={16} />
					<span>{m.smtp_status_smtp({ host: data.email.smtp.host })}</span>
				</div>
			{:else if data.email.resendEnvKey}
				<div class="status-box ok">
					<Check size={16} />
					<span>{m.smtp_status_resend()}</span>
				</div>
			{/if}

			{#if data.resendResult === 'denied' || data.resendResult === 'error'}
				<p class="error" role="alert">{m.resend_err_callback()}</p>
			{/if}
			{#if form && 'action' in form && form.action === 'email' && 'message' in form && form.message}
				<p class="error" role="alert">{form.message}</p>
			{/if}
			{#if form && 'smtpSaved' in form && form.smtpSaved}
				<div class="status-box ok"><Check size={16} /><span>{m.smtp_saved()}</span></div>
			{/if}
			{#if form && 'testEmailSent' in form && form.testEmailSent && 'email' in form}
				<div class="status-box ok"><Check size={16} /><span>{m.smtp_test_sent({ email: String(form.email) })}</span></div>
			{/if}

			{#if data.email.canResendConnect}
				<div class="option-card">
					<div class="option-head">
						<strong>{m.resend_title()}</strong>
						<span class="badge">{m.resend_badge()}</span>
					</div>
					<p class="option-desc">{m.resend_intro()}</p>
					{#if data.email.plannedDomain}
						<p class="option-meta">{m.resend_planned({ domain: data.email.plannedDomain })}</p>
					{/if}
					<form method="POST" action="?/resendConnect">
						<button type="submit" class="btn primary full">
							{data.email.resendConnection ? m.resend_reconnect() : m.resend_connect()}
							<ArrowRight size={16} />
						</button>
					</form>
				</div>
			{/if}

			<div class="option-card">
				<button type="button" class="accordion-btn" onclick={() => (showSmtpForm = !showSmtpForm)}>
					<span>{m.smtp_section_title()}</span>
					<span>{showSmtpForm ? '−' : '+'}</span>
				</button>
				{#if showSmtpForm}
					<p class="option-desc">{m.smtp_help()}</p>
					<form method="POST" action="?/saveSmtp" use:enhance class="form-stack">
						<div class="two-cols">
							<div class="field">
								<label for="smtp-host">{m.smtp_host()}</label>
								<input id="smtp-host" name="host" type="text" bind:value={smtpHost} placeholder="smtp.example.com" required />
							</div>
							<div class="field">
								<label for="smtp-port">{m.smtp_port()}</label>
								<input id="smtp-port" name="port" type="number" bind:value={smtpPort} required />
							</div>
						</div>
						<div class="two-cols">
							<div class="field">
								<label for="smtp-security">{m.smtp_security()}</label>
								<select id="smtp-security" name="security" bind:value={smtpSecurity}>
									<option value="starttls">STARTTLS (587)</option>
									<option value="tls">TLS (465)</option>
								</select>
							</div>
							<div class="field">
								<label for="smtp-user">{m.smtp_username()}</label>
								<input id="smtp-user" name="username" type="text" bind:value={smtpUsername} required />
							</div>
						</div>
						<div class="field">
							<label for="smtp-pass">{m.smtp_password()}</label>
							<input id="smtp-pass" name="password" type="password" bind:value={smtpPassword} placeholder={data.email.smtp?.hasPassword ? m.smtp_password_kept() : '••••••••'} />
						</div>
						<div class="two-cols">
							<div class="field">
								<label for="smtp-from-email">{m.smtp_from_email()}</label>
								<input id="smtp-from-email" name="fromEmail" type="email" bind:value={smtpFromEmail} placeholder="noreply@example.com" required />
							</div>
							<div class="field">
								<label for="smtp-from-name">{m.smtp_from_name()}</label>
								<input id="smtp-from-name" name="fromName" type="text" bind:value={smtpFromName} />
							</div>
						</div>
						<button type="submit" class="btn ghost full">{m.smtp_save()}</button>
					</form>
				{/if}
			</div>

			{#if data.email.configured && data.userEmail}
				<form method="POST" action="?/sendTestEmail" use:enhance class="test-mail-form">
					<button type="submit" class="btn ghost full">{m.smtp_test()}</button>
				</form>
			{/if}

			<div class="actions">
				<a class="btn ghost" href="/setup?step=ai">{m.setup_email_skip()}</a>
				<a class="btn primary" href="/setup?step=ai">
					{m.setup_email_continue()}
					<ArrowRight size={16} />
				</a>
			</div>
		{:else if data.step === 'ai'}
			<div class="lead-mark"><Sparkles size={24} /></div>
			<h1>{m.setup_ai_title()}</h1>
			<p class="lead">{m.setup_ai_lead()}</p>

			{#if data.env.ai}
				<div class="status-box ok">
					<Check size={16} />
					<span>{m.setup_ai_workers_ready()}</span>
				</div>
			{/if}

			{#if data.aiConnected === 'openrouter' || (form && 'aiSaved' in form && form.aiSaved)}
				<div class="status-box ok">
					<Check size={16} />
					<span>{m.setup_ai_saved()}</span>
				</div>
			{/if}

			{#if aiClientError}
				<p class="error" role="alert">{aiClientError}</p>
			{:else if form && 'action' in form && form.action === 'ai' && 'message' in form && form.message}
				<p class="error" role="alert">{form.message}</p>
			{/if}

			<div class="option-card">
				<div class="option-head">
					<strong>{m.aichat_set_provider_openrouter()}</strong>
					<span class="badge">{m.resend_badge()}</span>
				</div>
				<p class="option-desc">{m.aichat_oauth_desc()}</p>
				<button type="button" class="btn primary full" onclick={connectOpenRouter} disabled={openRouterLoading}>
					{#if openRouterLoading}
						<Loader2 class="spin" size={16} />
					{:else}
						{m.aichat_oauth_btn()}
						<ArrowRight size={16} />
					{/if}
				</button>
			</div>

			<div class="option-card">
				<p class="option-meta">{m.aichat_oauth_or_manual()}</p>
				<form method="POST" action="?/saveAi" use:enhance class="form-stack">
					<div class="field">
						<label for="ai-provider">{m.setup_ai_provider_label()}</label>
						<select id="ai-provider" name="provider" bind:value={selectedAiProvider}>
							<option value="anthropic">{m.aichat_set_provider_anthropic()}</option>
							<option value="openai">{m.aichat_set_provider_openai()}</option>
							<option value="gemini">{m.aichat_set_provider_gemini()}</option>
						</select>
					</div>
					<div class="field">
						<label for="ai-key">{m.setup_ai_key_label()}</label>
						<input
							id="ai-key"
							name="apiKey"
							type="password"
							autocomplete="off"
							placeholder={m.setup_ai_key_placeholder()}
							bind:value={aiApiKey}
							required
						/>
					</div>
					<button type="submit" class="btn ghost full" disabled={!aiApiKey.trim()}>
						{m.setup_ai_save()}
					</button>
				</form>
			</div>

			<form method="POST" action="?/finish" class="finish-form">
				<button type="submit" class="btn primary full">
					{data.ai?.hasApiKey || data.env.ai ? m.setup_ai_finish() : m.setup_ai_skip_finish()}
					<ArrowRight size={16} />
				</button>
			</form>
		{:else}
			<div class="lead-mark"><Check size={24} /></div>
			<h1>{m.setup_welcome()}</h1>
			<p class="lead">{m.setup_ready()}</p>
			<a class="btn primary full" href={data.isSiteInstance ? '/admin' : '/app'}>
				{m.setup_go_dashboard()}
				<ArrowRight size={16} />
			</a>
		{/if}
	</div>
</div>

<style>
	.setup {
		min-height: 100vh;
		display: flex;
		align-items: center;
		justify-content: center;
		padding: 24px;
		background: radial-gradient(120% 120% at 50% 0%, #1e1b4b 0%, #0a0a0a 60%);
	}
	.panel {
		width: 100%;
		max-width: 560px;
		background: #ffffff;
		border-radius: 20px;
		padding: 34px 32px;
		box-shadow: 0 24px 70px rgba(0, 0, 0, 0.45);
	}
	.brand {
		display: inline-flex;
		color: #141416;
		--lf-mark-core: #ffd27a;
		--lf-mark-mid: #ffb347;
		margin-bottom: 16px;
	}
	.stepper {
		list-style: none;
		padding: 0;
		margin: 0 0 24px;
		display: grid;
		grid-template-columns: repeat(5, 1fr);
		gap: 6px;
	}
	.stepper li {
		display: flex;
		align-items: center;
		gap: 6px;
		font-size: 12px;
		font-weight: 600;
		color: #94a3b8;
	}
	.stepper li.active {
		color: #0f172a;
	}
	.stepper li.completed {
		color: #15803d;
	}
	.step-dot {
		width: 22px;
		height: 22px;
		border-radius: 999px;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		font-size: 11px;
		flex-shrink: 0;
		background: #f1f5f9;
		color: #64748b;
	}
	.stepper li.active .step-dot {
		background: var(--color-primary);
		color: var(--color-on-primary);
	}
	.stepper li.completed .step-dot {
		background: #dcfce7;
		color: #15803d;
	}
	.step-label {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.lead-mark {
		display: inline-flex;
		color: var(--color-primary);
		margin-bottom: 8px;
	}
	h1 {
		margin: 0 0 6px;
		font-size: 26px;
		font-weight: 800;
		letter-spacing: -0.03em;
		color: #0f172a;
	}
	.lead {
		margin: 0 0 20px;
		color: #64748b;
		font-size: 14px;
		line-height: 1.6;
	}
	.form-stack {
		display: flex;
		flex-direction: column;
		gap: 14px;
	}
	.two-cols {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 12px;
	}
	@media (max-width: 520px) {
		.two-cols {
			grid-template-columns: 1fr;
		}
		.step-label {
			display: none;
		}
	}
	.field {
		display: flex;
		flex-direction: column;
		gap: 6px;
		margin-bottom: 4px;
	}
	.field label,
	.lbl {
		font-size: 13px;
		font-weight: 600;
		color: #334155;
	}
	.input-wrap {
		position: relative;
		display: flex;
		align-items: center;
	}
	:global(.input-icon) {
		position: absolute;
		left: 12px;
		color: #94a3b8;
		pointer-events: none;
	}
	.field input,
	.field select {
		width: 100%;
		padding: 11px 13px;
		border: 1px solid #e2e8f0;
		border-radius: 10px;
		font-size: 14px;
		color: #0f172a;
		background: #ffffff;
		outline: none;
	}
	.field input.with-icon {
		padding-left: 36px;
	}
	.field input.with-toggle {
		padding-right: 38px;
	}
	.field input:focus,
	.field select:focus {
		border-color: var(--color-primary);
		box-shadow: 0 0 0 3px color-mix(in srgb, var(--color-primary) 12%, transparent);
	}
	.toggle-pw {
		position: absolute;
		right: 10px;
		background: none;
		border: none;
		color: #94a3b8;
		cursor: pointer;
		display: flex;
		padding: 4px;
	}
	.mono {
		font-family: ui-monospace, monospace;
	}
	.code-input {
		text-align: center;
		font-size: 22px;
		font-weight: 700;
		letter-spacing: 0.35em;
		font-variant-numeric: tabular-nums;
	}
	.chips {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
	}
	.chip {
		padding: 4px 10px;
		border-radius: 999px;
		border: 1px solid #e2e8f0;
		background: #f8fafc;
		color: #475569;
		font-size: 12px;
		font-weight: 500;
		cursor: pointer;
	}
	.chip.selected {
		border-color: var(--color-primary);
		background: color-mix(in srgb, var(--color-primary) 10%, transparent);
		color: var(--color-primary);
		font-weight: 600;
	}
	.qr-wrap {
		display: flex;
		justify-content: center;
		margin-bottom: 12px;
	}
	.qr-wrap img {
		border-radius: 12px;
		border: 1px solid #e2e8f0;
		padding: 8px;
		background: #fff;
	}
	.manual-box {
		padding: 10px 12px;
		border-radius: 10px;
		border: 1px solid #e2e8f0;
		background: #f8fafc;
		margin-bottom: 14px;
	}
	.manual-label {
		display: block;
		font-size: 12px;
		font-weight: 600;
		color: #475569;
		margin-bottom: 4px;
	}
	.manual-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
	}
	.manual-row code {
		font-family: ui-monospace, monospace;
		font-size: 12px;
		word-break: break-all;
		color: #0f172a;
	}
	.btn-inline {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		padding: 5px 9px;
		border-radius: 8px;
		border: 1px solid #cbd5e1;
		background: #fff;
		color: #0f172a;
		font-size: 12px;
		font-weight: 600;
		cursor: pointer;
		flex-shrink: 0;
	}
	.backup-grid {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 8px;
		margin-bottom: 12px;
	}
	.backup-code {
		padding: 9px 10px;
		font-family: ui-monospace, monospace;
		font-size: 13px;
		text-align: center;
		border-radius: 8px;
		border: 1px solid #e2e8f0;
		background: #f8fafc;
		color: #0f172a;
	}
	.confirm-check {
		display: flex;
		align-items: flex-start;
		gap: 10px;
		margin: 14px 0;
		font-size: 13px;
		color: #334155;
		cursor: pointer;
	}
	.confirm-check input {
		margin-top: 2px;
	}
	.presets {
		display: grid;
		grid-template-columns: repeat(3, 1fr);
		gap: 10px;
		margin-bottom: 14px;
	}
	.preset {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 8px;
		padding: 12px;
		border: 1.5px solid #e2e8f0;
		border-radius: 12px;
		background: #fff;
		cursor: pointer;
		font-size: 12px;
		font-weight: 600;
		color: #334155;
		text-align: left;
	}
	.preset.sel {
		border-color: var(--color-primary);
		box-shadow: 0 0 0 3px color-mix(in srgb, var(--color-primary) 12%, transparent);
	}
	.swatches {
		display: flex;
		gap: 4px;
	}
	.swatches span {
		width: 20px;
		height: 20px;
		border-radius: 5px;
		border: 1px solid rgba(0, 0, 0, 0.08);
	}
	.option-card {
		border: 1px solid #e2e8f0;
		border-radius: 14px;
		padding: 16px;
		margin-bottom: 14px;
		background: #f8fafc;
	}
	.option-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		margin-bottom: 6px;
		color: #0f172a;
	}
	.badge {
		font-size: 11px;
		font-weight: 700;
		padding: 3px 8px;
		border-radius: 999px;
		background: color-mix(in srgb, var(--color-primary) 12%, transparent);
		color: var(--color-primary);
	}
	.option-desc {
		margin: 0 0 12px;
		font-size: 13px;
		color: #475569;
		line-height: 1.5;
	}
	.option-meta {
		margin: 0 0 12px;
		font-size: 12px;
		font-weight: 600;
		color: #334155;
	}
	.accordion-btn {
		width: 100%;
		display: flex;
		align-items: center;
		justify-content: space-between;
		background: none;
		border: none;
		padding: 0;
		font-size: 14px;
		font-weight: 700;
		color: #0f172a;
		cursor: pointer;
	}
	.status-box {
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 10px 12px;
		border-radius: 10px;
		font-size: 13px;
		margin-bottom: 12px;
	}
	.status-box.ok {
		background: #f0fdf4;
		border: 1px solid #bbf7d0;
		color: #166534;
	}
	.test-mail-form,
	.finish-form {
		margin-bottom: 14px;
	}
	.error {
		margin: 0 0 14px;
		padding: 10px 12px;
		border-radius: 10px;
		font-size: 13px;
		color: #b91c1c;
		background: #fef2f2;
		border: 1px solid #fecaca;
	}
	.actions {
		display: flex;
		justify-content: space-between;
		gap: 10px;
		margin-top: 8px;
	}
	.center-loader {
		display: flex;
		justify-content: center;
		padding: 20px 0;
		color: var(--color-primary);
	}
	.btn {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 8px;
		padding: 12px 18px;
		border-radius: 12px;
		font-size: 14px;
		font-weight: 600;
		cursor: pointer;
		border: 1px solid transparent;
		text-decoration: none;
		transition: all 150ms ease;
	}
	.btn.full {
		width: 100%;
	}
	.btn.primary {
		background: var(--color-primary);
		color: var(--color-on-primary);
	}
	.btn.primary:hover:not(:disabled) {
		background: var(--color-primary-dark);
	}
	.btn.primary:disabled {
		opacity: 0.55;
		cursor: not-allowed;
	}
	.btn.ghost {
		background: #fff;
		color: #334155;
		border-color: #cbd5e1;
	}
	.btn.ghost:hover:not(:disabled) {
		background: #f8fafc;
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
