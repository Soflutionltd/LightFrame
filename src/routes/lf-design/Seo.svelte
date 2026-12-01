<!--
  Aperçu : page Référencement, données fictives.
-->
<script lang="ts">
	import ArrowsClockwiseIcon from 'phosphor-svelte/lib/ArrowsClockwiseIcon';
	import ArrowRightIcon from 'phosphor-svelte/lib/ArrowRightIcon';
	import CheckCircleIcon from 'phosphor-svelte/lib/CheckCircleIcon';
	import WarningCircleIcon from 'phosphor-svelte/lib/WarningCircleIcon';
	import XCircleIcon from 'phosphor-svelte/lib/XCircleIcon';
	import PencilSimpleIcon from 'phosphor-svelte/lib/PencilSimpleIcon';
	import EyeIcon from 'phosphor-svelte/lib/EyeIcon';
	import TrashIcon from 'phosphor-svelte/lib/TrashIcon';
	import LinkSimpleIcon from 'phosphor-svelte/lib/LinkSimpleIcon';
	import MapTrifoldIcon from 'phosphor-svelte/lib/MapTrifoldIcon';
	import RobotIcon from 'phosphor-svelte/lib/RobotIcon';
	import LightningIcon from 'phosphor-svelte/lib/LightningIcon';
	import ArrowUpRightIcon from 'phosphor-svelte/lib/ArrowUpRightIcon';

	type Tab = 'checks' | 'redirects' | 'notfound' | 'indexing';

	const tabs: Array<{ id: Tab; label: string; count?: number }> = [
		{ id: 'checks', label: 'Vérification' },
		{ id: 'redirects', label: 'Redirections', count: 3 },
		{ id: 'notfound', label: 'Adresses introuvables', count: 2 },
		{ id: 'indexing', label: 'Indexation' }
	];

	const pages: Array<{
		title: string;
		path: string;
		level: 'ok' | 'warning' | 'error';
		issues: string[];
	}> = [
		{ title: 'Accueil', path: '/', level: 'ok', issues: [] },
		{
			title: 'Lumière d’hiver',
			path: '/oeuvres/lumiere-d-hiver',
			level: 'warning',
			issues: ['Description courte (49 caractères).', '2 images sans texte alternatif.']
		},
		{
			title: 'Artistes',
			path: '/artistes',
			level: 'warning',
			issues: ['Aucun titre principal (H1) dans la page.']
		},
		{
			title: 'Ancienne exposition',
			path: '/expositions/2019',
			level: 'error',
			issues: ['Page masquée aux moteurs (noindex) alors qu’elle est dans le menu.']
		},
		{ title: 'Contact', path: '/contact', level: 'ok', issues: [] }
	];

	const redirects = [
		{ from: '/expo-2019', to: '/expositions/2019', source: 'Automatique', hits: 14 },
		{ from: '/la-galerie', to: '/a-propos', source: 'Manuelle', hits: 3 },
		{ from: '/oeuvres/etude-7', to: '/oeuvres/etude-n-7', source: 'Automatique', hits: 0 }
	];

	const notFound = [
		{ path: '/vieille-page', hits: 6, last: '30 oct., 11:42', from: 'instagram.com' },
		{ path: '/catalogue.pdf', hits: 2, last: '29 oct., 18:05', from: '/presse' }
	];

	let tab = $state<Tab>('checks');
	let indexNow = $state(true);

	let tabIndex = $derived(tabs.findIndex((entry) => entry.id === tab));
	let counts = $derived({
		ok: pages.filter((entry) => entry.level === 'ok').length,
		warning: pages.filter((entry) => entry.level === 'warning').length,
		error: pages.filter((entry) => entry.level === 'error').length
	});
</script>

<div class="tabs" role="tablist" aria-label="Sections du référencement" style="--index: {tabIndex}; --count: {tabs.length}">
	<span class="tab-thumb" aria-hidden="true"></span>
	{#each tabs as entry (entry.id)}
		<button
			type="button"
			role="tab"
			aria-selected={tab === entry.id}
			class:on={tab === entry.id}
			onclick={() => (tab = entry.id)}
		>
			{entry.label}
			{#if entry.count}<span class="tab-count">{entry.count}</span>{/if}
		</button>
	{/each}
</div>

{#if tab === 'checks'}
	<div class="layout">
		<section class="summary">
			<div class="summary-card puff puff-green">
				<span class="label">Sans remarque</span>
				<span class="numeral value">{counts.ok}</span>
			</div>
			<div class="summary-card glass">
				<span class="label tone-warning">À améliorer</span>
				<span class="numeral value">{counts.warning}</span>
			</div>
			<div class="summary-card glass">
				<span class="label tone-danger">À corriger</span>
				<span class="numeral value">{counts.error}</span>
			</div>
		</section>

		<section class="card glass">
			<div class="section-head">
				<div>
					<h2>Vérification des pages</h2>
					<p class="lead">
						Chaque page en ligne est lue comme par un moteur : titre, description, titre principal, textes
						alternatifs, image de partage, quantité de texte.
					</p>
				</div>
				<button class="pill pill-primary" type="button">
					<ArrowsClockwiseIcon size={16} weight="bold" />
					Relancer
				</button>
			</div>

			<ul class="list">
				{#each pages as entry (entry.path)}
					<li class="item">
						<span class="state state-{entry.level}">
							{#if entry.level === 'ok'}
								<CheckCircleIcon size={22} weight="fill" />
							{:else if entry.level === 'warning'}
								<WarningCircleIcon size={22} weight="fill" />
							{:else}
								<XCircleIcon size={22} weight="fill" />
							{/if}
						</span>
						<span class="item-text">
							<strong>{entry.title}</strong>
							<code>{entry.path}</code>
							{#each entry.issues as issue (issue)}
								<small>{issue}</small>
							{/each}
						</span>
						<span class="item-actions">
							<button class="icon-button small" type="button" aria-label="Modifier {entry.title}">
								<PencilSimpleIcon size={16} weight="bold" />
							</button>
							<button class="icon-button small" type="button" aria-label="Voir {entry.title}">
								<EyeIcon size={16} weight="bold" />
							</button>
						</span>
					</li>
				{/each}
			</ul>
		</section>
	</div>
{:else if tab === 'redirects'}
	<section class="card glass">
		<h2>Redirections</h2>
		<p class="lead">
			Quand l’adresse d’une page ou d’une œuvre en ligne change, l’ancienne renvoie automatiquement vers la nouvelle.
		</p>
		<form class="redirect-form" onsubmit={(event) => event.preventDefault()}>
			<label>
				<span class="eyebrow">Ancienne adresse</span>
				<input class="field" placeholder="/ancienne-page" />
			</label>
			<ArrowRightIcon size={18} weight="bold" class="form-arrow" />
			<label>
				<span class="eyebrow">Nouvelle adresse</span>
				<input class="field" placeholder="/nouvelle-page" />
			</label>
			<button class="pill pill-primary" type="submit">Ajouter</button>
		</form>
		<ul class="list">
			{#each redirects as redirect (redirect.from)}
				<li class="item">
					<span class="state state-neutral"><LinkSimpleIcon size={20} weight="duotone" /></span>
					<span class="item-text">
						<strong class="mono">{redirect.from} <span class="to">→ {redirect.to}</span></strong>
						<small
							>{redirect.hits > 0
								? `${redirect.hits} visite${redirect.hits > 1 ? 's' : ''}`
								: 'Aucune visite pour l’instant'}</small
						>
					</span>
					<span class="badge badge-neutral">{redirect.source}</span>
					<button class="icon-button small" type="button" aria-label="Supprimer la redirection {redirect.from}">
						<TrashIcon size={16} weight="bold" />
					</button>
				</li>
			{/each}
		</ul>
	</section>
{:else if tab === 'notfound'}
	<section class="card glass">
		<h2>Adresses introuvables</h2>
		<p class="lead">Les adresses demandées ces 90 derniers jours qui n’existent pas.</p>
		<ul class="list">
			{#each notFound as entry (entry.path)}
				<li class="item">
					<span class="state state-warning"><WarningCircleIcon size={22} weight="fill" /></span>
					<span class="item-text">
						<strong class="mono">{entry.path}</strong>
						<small>{`${entry.hits} demandes, la dernière le ${entry.last}, depuis ${entry.from}`}</small>
					</span>
					<button class="pill pill-glass pill-small" type="button">
						Rediriger <ArrowRightIcon size={14} weight="bold" />
					</button>
				</li>
			{/each}
		</ul>
	</section>
{:else}
	<div class="index-grid">
		<a class="card glass link-card" href="/sitemap.xml" target="_blank" rel="noopener">
			<span class="tile-icon tone-green"><MapTrifoldIcon size={22} weight="duotone" /></span>
			<span class="item-text">
				<strong>Plan du site</strong>
				<code>galerie-atlas.fr/sitemap.xml</code>
			</span>
			<ArrowUpRightIcon size={16} weight="bold" />
		</a>
		<a class="card glass link-card" href="/robots.txt" target="_blank" rel="noopener">
			<span class="tile-icon tone-sky"><RobotIcon size={22} weight="duotone" /></span>
			<span class="item-text">
				<strong>Consignes aux robots</strong>
				<code>galerie-atlas.fr/robots.txt</code>
			</span>
			<ArrowUpRightIcon size={16} weight="bold" />
		</a>
		<section class="card glass indexnow">
			<div class="section-head">
				<div class="indexnow-title">
					<span class="tile-icon tone-orange"><LightningIcon size={22} weight="duotone" /></span>
					<div>
						<h2>IndexNow</h2>
						<p class="lead">
							Prévient Bing, Yandex, Seznam et Naver dès qu’une page ou une œuvre est publiée.
						</p>
					</div>
				</div>
				<button
					type="button"
					class="switch"
					role="switch"
					aria-checked={indexNow}
					aria-label="IndexNow"
					onclick={() => (indexNow = !indexNow)}
				>
					<span class="knob"></span>
				</button>
			</div>
			<div class="facts">
				<div>
					<span class="eyebrow">Dernier envoi</span>
					<strong>Aujourd’hui, 11:58</strong>
				</div>
				<div>
					<span class="eyebrow">Adresses envoyées</span>
					<strong>146</strong>
				</div>
				<div>
					<span class="eyebrow">Réponse</span>
					<span class="badge badge-success">Acceptées</span>
				</div>
			</div>
		</section>
	</div>
{/if}

<style>
	.tabs {
		position: relative;
		display: inline-grid;
		grid-auto-flow: column;
		grid-auto-columns: 1fr;
		padding: 4px;
		margin-bottom: 20px;
		border-radius: 999px;
		background: var(--glass);
		border: 1px solid var(--glass-edge);
		box-shadow:
			var(--solid-shadow),
			inset 0 1px 0 var(--glass-highlight);
		-webkit-backdrop-filter: blur(24px) saturate(180%);
		backdrop-filter: blur(24px) saturate(180%);
	}

	.tab-thumb {
		position: absolute;
		top: 4px;
		bottom: 4px;
		left: 4px;
		width: calc((100% - 8px) / var(--count));
		border-radius: 999px;
		background: var(--accent);
		box-shadow: 0 4px 12px rgba(0, 0, 0, 0.16);
		transform: translateX(calc(var(--index) * 100%));
		transition: transform 420ms var(--ease-out);
	}

	.tabs button {
		position: relative;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 8px;
		height: 38px;
		padding: 0 18px;
		border: 0;
		border-radius: 999px;
		background: transparent;
		color: var(--ink-2);
		font-size: 13.5px;
		font-weight: 600;
		white-space: nowrap;
		cursor: pointer;
		transition: color 260ms var(--ease-out);
	}

	.tabs button.on {
		color: var(--accent-ink);
	}

	.tab-count {
		display: grid;
		place-items: center;
		min-width: 20px;
		height: 20px;
		padding: 0 6px;
		border-radius: 999px;
		background: var(--chip-hover);
		font-size: 11px;
	}

	.tabs button.on .tab-count {
		background: rgba(255, 255, 255, 0.18);
	}

	.layout {
		display: grid;
		gap: 20px;
	}

	.summary {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		gap: 20px;
	}

	.summary-card {
		display: flex;
		flex-direction: column;
		gap: 14px;
		padding: 22px 26px;
		border-radius: var(--radius-xl);
	}

	.summary-card .label {
		position: relative;
		z-index: 1;
		font-size: 13px;
		font-weight: 600;
	}

	.tone-warning {
		color: var(--warning);
	}

	.tone-danger {
		color: var(--danger);
	}

	.value {
		position: relative;
		z-index: 1;
		font-size: 52px;
	}

	.card {
		display: block;
		min-width: 0;
		padding: 28px;
		border-radius: var(--radius-xl);
	}

	.section-head {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: 20px;
	}

	h2 {
		margin: 0;
		font-family: var(--font-display);
		font-size: 17px;
		font-weight: 650;
		letter-spacing: -0.02em;
	}

	.lead {
		max-width: 60ch;
		margin: 6px 0 0;
		color: var(--ink-2);
		font-size: 13.5px;
		text-wrap: pretty;
	}

	.list {
		margin: 20px 0 0;
		padding: 0;
		list-style: none;
	}

	.item {
		display: flex;
		align-items: center;
		gap: 14px;
		padding: 14px 12px;
		margin: 0 -12px;
		border-radius: 20px;
		transition: background-color 180ms var(--ease-out);
	}

	.item:hover {
		background: var(--chip);
	}

	.item + .item {
		box-shadow: 0 -1px 0 var(--hairline);
	}

	.item:hover,
	.item:hover + .item {
		box-shadow: none;
	}

	.state {
		display: grid;
		place-items: center;
		flex: none;
		width: 40px;
		height: 40px;
		border-radius: 14px;
	}

	.state-ok {
		color: var(--success);
		background: var(--success-bg);
	}

	.state-warning {
		color: var(--warning);
		background: var(--warning-bg);
	}

	.state-error {
		color: var(--danger);
		background: var(--danger-bg);
	}

	.state-neutral {
		color: var(--ink-2);
		background: var(--chip);
	}

	.item-text {
		display: flex;
		flex: 1;
		flex-direction: column;
		gap: 2px;
		min-width: 0;
	}

	.item-text strong {
		font-size: 14px;
		font-weight: 600;
		letter-spacing: -0.01em;
	}

	.item-text code,
	.mono {
		font-family: var(--font-mono);
		font-size: 12.5px;
	}

	.item-text code {
		color: var(--ink-2);
	}

	.item-text small {
		color: var(--ink-2);
		font-size: 13px;
	}

	.to {
		color: var(--ink-2);
		font-weight: 500;
	}

	.item-actions {
		display: flex;
		gap: 6px;
		opacity: 0;
		transition: opacity 180ms var(--ease-out);
	}

	.item:hover .item-actions,
	.item:focus-within .item-actions {
		opacity: 1;
	}

	.icon-button.small {
		width: 34px;
		height: 34px;
	}

	.redirect-form {
		display: grid;
		grid-template-columns: 1fr auto 1fr auto;
		align-items: end;
		gap: 12px;
		margin-top: 20px;
		padding: 16px;
		border-radius: 24px;
		background: var(--chip);
	}

	.redirect-form label {
		display: flex;
		flex-direction: column;
		gap: 8px;
	}

	.redirect-form .field {
		background: var(--solid);
	}

	.redirect-form :global(.form-arrow) {
		margin-bottom: 13px;
		color: var(--ink-3);
	}

	.redirect-form .pill {
		height: 44px;
	}

	.index-grid {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 20px;
	}

	.link-card {
		display: flex;
		align-items: center;
		gap: 14px;
		color: inherit;
		text-decoration: none;
		transition:
			transform 220ms var(--ease-out),
			box-shadow 220ms var(--ease-out);
	}

	.link-card:hover {
		transform: translateY(-2px);
	}

	.link-card:active {
		transform: scale(0.99);
	}

	.tile-icon {
		display: grid;
		place-items: center;
		flex: none;
		width: 48px;
		height: 48px;
		border-radius: 16px;
		box-shadow:
			inset 0 1px 0 rgba(255, 255, 255, 0.65),
			0 6px 14px -6px rgba(16, 18, 24, 0.3);
	}

	.tone-orange {
		background: linear-gradient(150deg, #ffe1c6, #ff9c6a);
		color: #5a1d06;
	}

	.tone-green {
		background: linear-gradient(150deg, #e6f3c8, #7fd08a);
		color: #0d3a1d;
	}

	.tone-sky {
		background: linear-gradient(150deg, #dff0ff, #8ec3ff);
		color: #0b2f5c;
	}

	.indexnow {
		grid-column: span 2;
	}

	.indexnow-title {
		display: flex;
		gap: 16px;
	}

	.switch {
		position: relative;
		flex: none;
		width: 52px;
		height: 32px;
		padding: 0;
		border: 0;
		border-radius: 999px;
		background: var(--chip-hover);
		cursor: pointer;
		box-shadow: inset 0 1px 2px rgba(16, 18, 24, 0.12);
		transition: background-color 260ms var(--ease-out);
	}

	.switch[aria-checked='true'] {
		background: #34c759;
	}

	.knob {
		position: absolute;
		top: 3px;
		left: 3px;
		width: 26px;
		height: 26px;
		border-radius: 999px;
		background: #ffffff;
		box-shadow:
			0 3px 8px rgba(0, 0, 0, 0.15),
			0 1px 1px rgba(0, 0, 0, 0.16);
		transition: transform 320ms var(--ease-out);
	}

	.switch[aria-checked='true'] .knob {
		transform: translateX(20px);
	}

	.switch:active .knob {
		width: 30px;
	}

	.facts {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		gap: 12px;
		margin-top: 22px;
	}

	.facts > div {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 8px;
		padding: 16px 18px;
		border-radius: 20px;
		background: var(--chip);
	}

	.facts strong {
		font-size: 15px;
		font-weight: 600;
	}

	@media (max-width: 860px) {
		.tabs {
			display: flex;
			overflow-x: auto;
			max-width: 100%;
		}

		.tab-thumb {
			display: none;
		}

		.tabs button.on {
			background: var(--accent);
		}

		.summary,
		.facts {
			grid-template-columns: 1fr;
		}

		.redirect-form {
			grid-template-columns: 1fr;
		}

		.redirect-form :global(.form-arrow) {
			display: none;
		}

		.index-grid {
			grid-template-columns: 1fr;
		}

		.indexnow {
			grid-column: auto;
		}

		.item-actions {
			opacity: 1;
		}
	}
</style>
