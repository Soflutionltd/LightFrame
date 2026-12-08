<!--
  LIGHTFRAME — Règles d'un nouveau mot de passe, cochées au fil de la frappe (règles : utils/password-limits.ts,
  appliquées aussi par le serveur). Avec `confirm`, une dernière ligne vérifie que les deux saisies sont identiques.
  Rien n'est annoncé à chaque touche : chaque ligne porte son état en texte pour les lecteurs d'écran, et la liste
  est rattachée au champ par `id` (aria-describedby).
-->
<script lang="ts">
	import { Circle, CircleCheck } from '#lib/components/icons.js';
	import { m } from '#lib/paraglide/messages.js';
	import { MIN_PASSWORD, PASSWORD_RULES, passwordRuleMet, type PasswordRule } from '#lib/utils/password-limits.js';

	let { id, password, confirm }: { id: string; password: string; confirm?: string } = $props();

	const LABELS: Record<PasswordRule, () => string> = {
		length: () => m.password_rule_length({ min: MIN_PASSWORD }),
		lower: () => m.password_rule_lower(),
		upper: () => m.password_rule_upper(),
		digit: () => m.password_rule_digit(),
		special: () => m.password_rule_special()
	};

	let items = $derived([
		...PASSWORD_RULES.map((rule) => ({ key: rule, label: LABELS[rule](), met: passwordRuleMet(rule, password) })),
		...(confirm === undefined ? [] : [{ key: 'match', label: m.password_rule_match(), met: confirm !== '' && confirm === password }])
	]);
</script>

<div {id} class="password-rules">
	<p class="rules-title">{m.password_rules_title()}</p>
	<ul>
		{#each items as item (item.key)}
			<li class:met={item.met}>
				{#if item.met}
					<CircleCheck size={15} weight="fill" aria-hidden="true" />
				{:else}
					<Circle size={15} aria-hidden="true" />
				{/if}
				<span>{item.label}</span>
				<span class="visually-hidden">({item.met ? m.password_rule_done() : m.password_rule_todo()})</span>
			</li>
		{/each}
	</ul>
</div>

<style>
	.password-rules {
		font-size: 13px;
		line-height: 1.4;
		color: var(--color-text-secondary);
	}

	.rules-title {
		margin: 0 0 6px;
	}

	ul {
		display: grid;
		gap: 4px;
		margin: 0;
		padding: 0;
		list-style: none;
	}

	li {
		display: flex;
		align-items: center;
		gap: 8px;
		color: var(--color-text-muted);
		transition: color var(--transition-fast, 0.15s);
	}

	li.met {
		color: var(--color-success);
	}

	li > span:not(.visually-hidden) {
		color: var(--color-text-secondary);
	}

	li.met > span:not(.visually-hidden) {
		color: var(--color-text-primary);
	}

	.visually-hidden {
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
</style>
