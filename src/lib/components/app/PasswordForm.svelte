<!--
  LIGHTFRAME — Changement du mot de passe du compte connecté (action `?/password`, voir
  server/account-password.ts). Les mots de passe ne reviennent jamais du serveur : en cas d'erreur,
  les champs gardent ce qui a été tapé ; en cas de succès, le formulaire est vidé.
-->
<script lang="ts">
	import { enhance } from '$app/forms';
	import PasswordRules from '#lib/components/PasswordRules.svelte';
	import { Eye, EyeOff } from '#lib/components/icons.js';
	import { m } from '#lib/paraglide/messages.js';
	import { MAX_PASSWORD, MIN_PASSWORD } from '#lib/utils/password-limits.js';

	let {
		email,
		error = null,
		changed = false
	}: { email: string; error?: string | null; changed?: boolean } = $props();

	type FieldKey = 'current' | 'next' | 'confirm';

	let saving = $state(false);
	let values = $state<Record<FieldKey, string>>({ current: '', next: '', confirm: '' });
	let shown = $state<Record<FieldKey, boolean>>({ current: false, next: false, confirm: false });
	// L'erreur est annoncée et rattachée aux champs, pour les lecteurs d'écran.
	let errorId = $derived(error ? ' password-error' : '');

	const fields: { key: FieldKey; id: string; name: string; label: () => string; autocomplete: 'current-password' | 'new-password'; describedBy: string }[] = [
		{ key: 'current', id: 'password-current', name: 'currentPassword', label: () => m.profile_password_current(), autocomplete: 'current-password', describedBy: '' },
		{ key: 'next', id: 'password-new', name: 'newPassword', label: () => m.auth_new_password(), autocomplete: 'new-password', describedBy: 'password-rules' },
		{ key: 'confirm', id: 'password-confirm', name: 'confirmPassword', label: () => m.auth_confirm_password(), autocomplete: 'new-password', describedBy: 'password-rules' }
	];
</script>

<form
	method="POST"
	action="?/password"
	class="password-form"
	aria-labelledby="password-title"
	use:enhance={() => {
		saving = true;
		return async ({ result, update }) => {
			await update();
			if (result.type === 'success') values = { current: '', next: '', confirm: '' };
			saving = false;
		};
	}}
>
	<h2 id="password-title" class="title">{m.profile_password_title()}</h2>
	<!-- Pour les gestionnaires de mots de passe : le compte dont on change le mot de passe. -->
	<input class="account-name" type="email" name="username" autocomplete="username" value={email} readonly tabindex="-1" aria-hidden="true" />

	{#each fields as field (field.key)}
		<label class="field-label" for={field.id}>{field.label()}</label>
		<div class="field-wrap">
			<input
				id={field.id}
				class="field"
				type={shown[field.key] ? 'text' : 'password'}
				name={field.name}
				bind:value={values[field.key]}
				aria-invalid={error ? true : undefined}
				aria-describedby={`${field.describedBy}${errorId}`.trim() || undefined}
				autocomplete={field.autocomplete}
				minlength={field.key === 'current' ? undefined : MIN_PASSWORD}
				maxlength={MAX_PASSWORD}
				autocapitalize="off"
				spellcheck="false"
				required
			/>
			<button
				type="button"
				class="toggle"
				aria-controls={field.id}
				aria-pressed={shown[field.key]}
				aria-label={shown[field.key] ? m.auth_hide_password() : m.auth_show_password()}
				title={shown[field.key] ? m.auth_hide_password() : m.auth_show_password()}
				onclick={() => (shown[field.key] = !shown[field.key])}
			>
				{#if shown[field.key]}<EyeOff size={18} aria-hidden="true" />{:else}<Eye size={18} aria-hidden="true" />{/if}
			</button>
		</div>
		{#if field.key === 'confirm'}
			<PasswordRules id="password-rules" password={values.next} confirm={values.confirm} />
		{/if}
	{/each}

	<p class="hint">{m.profile_password_sessions()}</p>
	{#if error}
		<p id="password-error" class="error" role="alert">{error}</p>
	{:else if changed}
		<p class="success" role="status">{m.profile_password_done({ email })}</p>
	{/if}
	<button type="submit" class="save" disabled={saving}>
		{saving ? m.auth_saving() : m.profile_password_submit()}
	</button>
</form>

<style>
	.password-form {
		position: relative;
		display: flex;
		flex-direction: column;
		gap: 10px;
	}

	/* Lu par les gestionnaires de mots de passe, invisible à l'écran. */
	.account-name {
		position: absolute;
		width: 1px;
		height: 1px;
		margin: -1px;
		padding: 0;
		overflow: hidden;
		clip-path: inset(50%);
		border: 0;
		white-space: nowrap;
	}

	.title {
		margin: 0 0 4px;
		font-size: 15px;
		font-weight: 600;
		color: var(--color-text-primary);
	}

	.field-label {
		font-size: 13px;
		font-weight: 600;
		color: var(--color-text-primary);
	}

	.field-wrap {
		position: relative;
		width: 100%;
		max-width: 320px;
	}

	.field {
		width: 100%;
		padding: 10px 44px 10px 14px;
		border-radius: var(--radius-lg);
		border: 1px solid var(--color-border);
		background: var(--color-bg-elevated);
		color: var(--color-text-primary);
		font: inherit;
		font-size: 14px;
	}

	.field:focus-visible {
		outline: none;
		border-color: var(--color-border-focus);
		box-shadow: 0 0 0 3px color-mix(in srgb, var(--color-primary) 15%, transparent);
	}

	/* Œil : affiche ou masque le mot de passe tapé dans ce champ. */
	.toggle {
		position: absolute;
		top: 50%;
		right: 6px;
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

	.toggle:hover {
		color: var(--color-text-secondary);
	}

	.toggle:focus-visible {
		outline: 2px solid var(--color-border-focus);
		outline-offset: 1px;
	}

	.hint,
	.error,
	.success {
		margin: 0;
		font-size: 13px;
		line-height: 1.5;
		color: var(--color-text-secondary);
	}

	.error {
		color: var(--color-error);
	}

	.success {
		color: var(--color-success);
	}

	.save {
		align-self: flex-start;
		padding: 10px 18px;
		border: none;
		border-radius: var(--radius-full);
		background: var(--color-primary);
		color: var(--color-on-primary);
		font-size: 14px;
		font-weight: 600;
		cursor: pointer;
		transition:
			opacity var(--transition-fast),
			transform var(--transition-fast);
	}

	.save:hover:not(:disabled) {
		opacity: 0.9;
	}

	.save:active:not(:disabled) {
		transform: scale(0.98);
	}

	.save:disabled {
		opacity: 0.6;
		cursor: progress;
	}

	.save:focus-visible {
		outline: 2px solid var(--color-border-focus);
		outline-offset: 2px;
	}
</style>
