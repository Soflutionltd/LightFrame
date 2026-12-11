<!--
  LIGHTFRAME — Le remplaçant désigné confirme le rôle de super administrateur.
-->
<script lang="ts">
	import { enhance } from '$app/forms';
	import { AtSign, Eye, EyeOff, KeyRound, Loader2, Lock, Mail, User } from '#lib/components/icons.js';
	import PasswordRules from '#lib/components/PasswordRules.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import { MAX_PASSWORD, MIN_PASSWORD } from '#lib/utils/password-limits.js';
	import { MAX_NAME_PART, MAX_USERNAME, MIN_USERNAME } from '#lib/utils/user-identity.js';
	import type { ActionData, PageData, SubmitFunction } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	/** Repère remplacé par l'adresse en gras, quelle que soit sa place dans la phrase traduite. */
	const EMAIL_SLOT = '\u0000';
	/** Six chiffres, une espace tolérée (code recopié depuis l'e-mail). */
	const CODE_PATTERN = '[0-9 ]{6,7}';

	let sending = $state(false);
	let password = $state('');
	let confirm = $state('');
	let showPassword = $state(false);
	let codeSentTo = $derived(form && 'codeSent' in form ? form.codeSent : null);

	const submit: SubmitFunction = () => {
		sending = true;
		return async ({ update }) => {
			await update({ reset: false });
			sending = false;
		};
	};
</script>

<svelte:head>
	<title>{m.sa_page()} | Lightframe</title>
	<meta name="robots" content="noindex" />
</svelte:head>

{#if form && 'done' in form && form.done}
	<h1 class="auth-title">{m.sa_page_done({ site: form.siteName })}</h1>
	<a class="btn-primary" href={form.adminHref}>{m.sa_page_open()}</a>
{:else if data.state === 'invalid'}
	<h1 class="auth-title">{m.sa_page_invalid_title()}</h1>
	<p class="auth-subtitle">{m.sa_page_invalid_body()}</p>
{:else}
	<h1 class="auth-title">{m.sa_page_title({ site: data.siteName })}</h1>
	{@const [beforeEmail, afterEmail] = m.sa_page_for({ email: EMAIL_SLOT }).split(EMAIL_SLOT)}
	<p class="auth-subtitle">{beforeEmail}<strong>{data.email}</strong>{afterEmail}</p>

	{#if form && 'message' in form && form.message}
		<p class="auth-error" role="alert">{form.message}</p>
	{/if}

	{#if data.state === 'verify'}
		{#if form && 'codeResent' in form && form.codeResent}
			<p class="auth-success" role="status">{m.auth_verify_email_resent({ email: data.email })}</p>
		{/if}
		<p class="auth-subtitle">{m.auth_verify_email_subtitle({ email: data.email })}</p>
		<form class="auth-form" method="POST" action="?/verifyEmail" use:enhance={submit}>
			<div class="field">
				<label class="label" for="sa-email-code">{m.auth_verify_email_code_label()}</label>
				<div class="input-wrap">
					<Mail class="input-icon" size={18} aria-hidden="true" />
					<input
						id="sa-email-code"
						name="code"
						class="input code"
						inputmode="numeric"
						autocomplete="one-time-code"
						pattern={CODE_PATTERN}
						maxlength="7"
						placeholder="000000"
						required
						disabled={sending}
					/>
				</div>
			</div>
			<button type="submit" class="btn-primary" disabled={sending}>
				{#if sending}<Loader2 class="spin" size={20} aria-hidden="true" />{/if}
				{m.auth_verify_email_submit()}
			</button>
		</form>
		<form class="resend" method="POST" action="?/resendEmailCode" use:enhance={submit}>
			<button type="submit" class="btn-secondary" disabled={sending}>{m.auth_verify_email_resend()}</button>
		</form>
	{:else if data.state === 'create'}
		<p class="auth-subtitle">{m.sa_page_create()}</p>
		<form class="auth-form" method="POST" action="?/create" use:enhance={submit}>
			<div class="field">
				<label class="label" for="sa-username">{m.auth_username()}</label>
				<div class="input-wrap">
					<AtSign class="input-icon" size={18} aria-hidden="true" />
					<input
						id="sa-username"
						name="username"
						type="text"
						class="input"
						autocomplete="username"
						autocapitalize="none"
						spellcheck="false"
						minlength={MIN_USERNAME}
						maxlength={MAX_USERNAME}
						placeholder={m.auth_username_placeholder()}
						required
						disabled={sending}
					/>
				</div>
			</div>
			<div class="name-row">
				<div class="field">
					<label class="label" for="sa-first-name">{m.auth_first_name()}</label>
					<div class="input-wrap">
						<User class="input-icon" size={18} aria-hidden="true" />
						<input
							id="sa-first-name"
							name="firstName"
							type="text"
							class="input"
							autocomplete="given-name"
							maxlength={MAX_NAME_PART}
							required
							disabled={sending}
						/>
					</div>
				</div>
				<div class="field">
					<label class="label" for="sa-last-name">{m.auth_last_name()}</label>
					<div class="input-wrap">
						<User class="input-icon" size={18} aria-hidden="true" />
						<input
							id="sa-last-name"
							name="lastName"
							type="text"
							class="input"
							autocomplete="family-name"
							maxlength={MAX_NAME_PART}
							required
							disabled={sending}
						/>
					</div>
				</div>
			</div>
			<div class="field">
				<label class="label" for="sa-password">{m.auth_password()}</label>
				<div class="input-wrap">
					<Lock class="input-icon" size={18} aria-hidden="true" />
					<input id="sa-password" name="password" type={showPassword ? 'text' : 'password'} class="input with-toggle" autocomplete="new-password" minlength={MIN_PASSWORD} maxlength={MAX_PASSWORD} aria-describedby="sa-rules" bind:value={password} required disabled={sending} />
					<button type="button" class="toggle-pw" aria-controls="sa-password sa-confirm" aria-pressed={showPassword} aria-label={showPassword ? m.auth_hide_password() : m.auth_show_password()} title={showPassword ? m.auth_hide_password() : m.auth_show_password()} onclick={() => (showPassword = !showPassword)}>
						{#if showPassword}<EyeOff size={18} aria-hidden="true" />{:else}<Eye size={18} aria-hidden="true" />{/if}
					</button>
				</div>
			</div>
			<div class="field">
				<label class="label" for="sa-confirm">{m.auth_confirm_password()}</label>
				<div class="input-wrap">
					<Lock class="input-icon" size={18} aria-hidden="true" />
					<input id="sa-confirm" name="confirm" type={showPassword ? 'text' : 'password'} class="input" autocomplete="new-password" minlength={MIN_PASSWORD} maxlength={MAX_PASSWORD} aria-describedby="sa-rules" bind:value={confirm} required disabled={sending} />
				</div>
			</div>
			<PasswordRules id="sa-rules" {password} {confirm} />
			<button type="submit" class="btn-primary" disabled={sending}>
				{#if sending}<Loader2 class="spin" size={20} aria-hidden="true" />{/if}
				{m.auth_create_my_account()}
			</button>
		</form>
	{:else if data.state === 'login'}
		{#if form && 'created' in form && form.created}
			<p class="auth-success" role="status">{m.auth_account_created()}</p>
		{:else if data.wrongAccount}
			<p class="auth-error" role="alert">{m.sa_err_wrong_account({ email: data.email })}</p>
		{/if}
		<p class="auth-subtitle">{m.sa_page_login()}</p>
		<a class="btn-primary" href={data.loginHref}>{m.auth_sign_in()}</a>
	{:else if data.state === 'twofa'}
		<p class="auth-subtitle">{m.sa_page_twofa()}</p>
		<a class="btn-primary" href={data.setupHref}>{m.sa_page_twofa_action()}</a>
	{:else}
		<p class="auth-subtitle">{m.sa_page_steps()}</p>
		{#if codeSentTo}
			<p class="auth-success" role="status">{m.sa_code_sent({ email: codeSentTo, minutes: 10 })}</p>
			<form class="auth-form" method="POST" action="?/finalize" use:enhance={submit}>
				<div class="field">
					<label class="label" for="sa-code">{m.sa_code_label()}</label>
					<div class="input-wrap">
						<Mail class="input-icon" size={18} aria-hidden="true" />
						<input id="sa-code" name="code" class="input code" inputmode="numeric" autocomplete="off" pattern={CODE_PATTERN} maxlength="7" required disabled={sending} />
					</div>
				</div>
				<div class="field">
					<label class="label" for="sa-totp">{m.sa_totp()}</label>
					<div class="input-wrap">
						<KeyRound class="input-icon" size={18} aria-hidden="true" />
						<input id="sa-totp" name="totp" class="input code" inputmode="numeric" autocomplete="one-time-code" pattern={CODE_PATTERN} maxlength="7" required disabled={sending} />
					</div>
				</div>
				<button type="submit" class="btn-primary" disabled={sending}>
					{#if sending}<Loader2 class="spin" size={20} aria-hidden="true" />{/if}
					{m.sa_page_submit()}
				</button>
			</form>
			<form method="POST" action="?/sendCode" use:enhance={submit} class="resend">
				<button type="submit" class="btn-secondary" disabled={sending}>{m.sa_page_resend()}</button>
			</form>
		{:else}
			<form class="auth-form" method="POST" action="?/sendCode" use:enhance={submit}>
				<button type="submit" class="btn-primary" disabled={sending}>
					{#if sending}<Loader2 class="spin" size={20} aria-hidden="true" />{/if}
					{m.sa_page_send()}
				</button>
			</form>
		{/if}
	{/if}
{/if}

<style>
	.auth-title {
		margin: 0 0 8px;
		font-size: 1.5rem;
		font-weight: 700;
		letter-spacing: -0.025em;
		color: var(--color-text-primary);
		text-align: center;
	}

	.auth-subtitle {
		margin: 0 auto 24px;
		max-width: 38ch;
		font-size: 0.9375rem;
		line-height: 1.6;
		color: var(--color-text-secondary);
		text-align: center;
		overflow-wrap: anywhere;
	}

	.auth-subtitle strong {
		color: var(--color-text-primary);
	}

	.auth-error {
		margin: 0 0 20px;
		padding: 12px 14px;
		font-size: 0.875rem;
		color: var(--color-error);
		background: var(--color-error-bg);
		border: 1px solid rgba(239, 68, 68, 0.25);
		border-radius: var(--radius-md);
	}

	.auth-form {
		display: flex;
		flex-direction: column;
		gap: 20px;
	}

	.field {
		display: flex;
		flex-direction: column;
		gap: 8px;
		min-width: 0;
	}

	.name-row {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 14px;
	}

	@media (max-width: 480px) {
		.name-row {
			grid-template-columns: 1fr;
		}
	}

	.label {
		font-size: 0.8125rem;
		font-weight: 600;
		color: var(--color-text-primary);
	}

	.resend {
		display: flex;
		justify-content: center;
		margin-top: 12px;
	}

	.input-wrap {
		position: relative;
		display: flex;
		align-items: center;
	}

	.input.with-toggle {
		padding-right: 44px;
	}

	/* Œil : affiche ou masque les mots de passe tapés. */
	.toggle-pw {
		position: absolute;
		top: 50%;
		right: 8px;
		display: grid;
		place-items: center;
		width: 32px;
		height: 32px;
		padding: 0;
		border: none;
		border-radius: var(--radius-md);
		background: none;
		color: var(--color-text-muted);
		cursor: pointer;
		transform: translateY(-50%);
		transition: color var(--transition-fast);
	}

	.toggle-pw:hover {
		color: var(--color-text-secondary);
	}

	.toggle-pw:focus-visible {
		outline: 2px solid var(--color-border-focus);
		outline-offset: 1px;
	}

	:global(.input-icon) {
		position: absolute;
		left: 14px;
		color: var(--color-text-muted);
		pointer-events: none;
	}

	.input {
		width: 100%;
		padding: 12px 14px 12px 44px;
		font-size: 0.9375rem;
		color: var(--color-text-primary);
		background: var(--color-bg-primary);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);
		outline: none;
		transition: border-color var(--transition-fast), box-shadow var(--transition-fast);
	}

	.input:focus {
		border-color: var(--color-primary);
		box-shadow: 0 0 0 3px var(--color-border-focus);
	}

	.input:disabled {
		opacity: 0.65;
		cursor: not-allowed;
	}

	.btn-primary {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 10px;
		padding: 14px 20px;
		font-size: 0.9375rem;
		font-weight: 600;
		color: var(--color-on-primary);
		border: none;
		border-radius: var(--radius-md);
		cursor: pointer;
		text-decoration: none;
		background: linear-gradient(135deg, var(--color-primary) 0%, var(--color-primary-dark) 100%);
		box-shadow: var(--shadow-sm);
		transition: transform var(--transition-fast), box-shadow var(--transition-fast), opacity var(--transition-fast);
	}

	a.btn-primary {
		display: flex;
	}

	.btn-primary:hover:not(:disabled) {
		transform: translateY(-1px);
		box-shadow: var(--shadow-md);
	}

	.btn-primary:disabled {
		opacity: 0.7;
		cursor: not-allowed;
		transform: none;
	}

	.btn-secondary {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		padding: 12px 20px;
		font-size: 0.9375rem;
		font-weight: 600;
		color: var(--color-text-primary);
		background: transparent;
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);
		cursor: pointer;
	}

	.btn-secondary:disabled {
		opacity: 0.7;
		cursor: not-allowed;
	}

	.auth-success {
		margin: 0 0 20px;
		padding: 12px 14px;
		font-size: 0.875rem;
		color: var(--color-text-primary);
		background: color-mix(in srgb, var(--color-success) 8%, transparent);
		border: 1px solid color-mix(in srgb, var(--color-success) 35%, transparent);
		border-radius: var(--radius-md);
	}

	.input.code {
		padding-left: 44px;
		font-variant-numeric: tabular-nums;
		letter-spacing: 0.2em;
	}

	:global(.spin) {
		animation: spin 0.8s linear infinite;
	}

	@keyframes spin {
		to {
			transform: rotate(360deg);
		}
	}

	@media (prefers-reduced-motion: reduce) {
		:global(.spin) {
			animation: none;
		}
	}
</style>
