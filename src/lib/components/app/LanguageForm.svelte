<!--
  LIGHTFRAME — Choix de la langue de l'administration (action `?/locale`, voir server/account-locale.ts).
  Envoi classique, sans enhance : la page revient entière, dans la nouvelle langue.
-->
<script lang="ts">
	import { getLocale, LOCALE_NAMES, locales } from '#lib/i18n.js';
	import { m } from '#lib/paraglide/messages.js';

	let { error = null }: { error?: string | null } = $props();

	const current = getLocale();
</script>

<form method="POST" action="?/locale" class="language-form">
	<label class="field-label" for="interface-locale">{m.lang_label()}</label>
	<select id="interface-locale" name="locale" class="field" value={current}>
		{#each locales as locale (locale)}
			<option value={locale} lang={locale}>{LOCALE_NAMES[locale]}</option>
		{/each}
	</select>
	<p class="hint">{m.lang_hint()}</p>
	{#if error}
		<p class="error" role="alert">{error}</p>
	{/if}
	<button type="submit" class="save">{m.lang_save()}</button>
</form>

<style>
	.language-form {
		display: flex;
		flex-direction: column;
		gap: 10px;
	}

	.field-label {
		font-size: 13px;
		font-weight: 600;
		color: var(--color-text-primary);
	}

	.field {
		width: 100%;
		max-width: 320px;
		padding: 10px 14px;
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

	.hint,
	.error {
		margin: 0;
		font-size: 13px;
		line-height: 1.5;
		color: var(--color-text-secondary);
	}

	.error {
		color: var(--color-error);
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

	.save:hover {
		opacity: 0.9;
	}

	.save:active {
		transform: scale(0.98);
	}

	.save:focus-visible {
		outline: 2px solid var(--color-border-focus);
		outline-offset: 2px;
	}
</style>
