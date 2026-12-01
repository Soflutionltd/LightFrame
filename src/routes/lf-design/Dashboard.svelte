<!--
  Aperçu : tableau de bord d'un site, données fictives.
-->
<script lang="ts">
	import type { Component } from 'svelte';
	import TrendUpIcon from 'phosphor-svelte/lib/TrendUpIcon';
	import ArrowRightIcon from 'phosphor-svelte/lib/ArrowRightIcon';
	import PaintBrushIcon from 'phosphor-svelte/lib/PaintBrushIcon';
	import FilesIcon from 'phosphor-svelte/lib/FilesIcon';
	import UploadSimpleIcon from 'phosphor-svelte/lib/UploadSimpleIcon';
	import ArticleIcon from 'phosphor-svelte/lib/ArticleIcon';
	import WarningCircleIcon from 'phosphor-svelte/lib/WarningCircleIcon';
	import CheckCircleIcon from 'phosphor-svelte/lib/CheckCircleIcon';
	import LightningIcon from 'phosphor-svelte/lib/LightningIcon';
	import DotChart from './DotChart.svelte';

	const visits = [
		212, 240, 198, 260, 310, 290, 268, 302, 344, 330, 296, 318, 362, 398, 372, 350, 388, 420, 404, 436, 470, 452, 430,
		468, 494, 480, 456, 488, 502, 512
	];

	const quickActions: Array<{ label: string; hint: string; icon: Component; tone: string }> = [
		{ label: 'Ajouter une œuvre', hint: 'Photo, prix, dimensions', icon: PaintBrushIcon, tone: 'orange' },
		{ label: 'Nouvelle page', hint: 'Depuis un modèle', icon: FilesIcon, tone: 'green' },
		{ label: 'Envoyer des médias', hint: 'Images et vidéos', icon: UploadSimpleIcon, tone: 'sky' },
		{ label: 'Écrire un article', hint: 'Actualité, exposition', icon: ArticleIcon, tone: 'sand' }
	];

	const recent: Array<{ title: string; artist: string; price: string; status: 'online' | 'sold' | 'draft'; hue: number }> =
		[
			{ title: 'Lumière d’hiver', artist: 'Élise Moreau', price: '4 800 €', status: 'online', hue: 18 },
			{ title: 'Les Berges', artist: 'Hugo Lefèvre', price: '2 300 €', status: 'sold', hue: 150 },
			{ title: 'Nuit claire', artist: 'Inès Roussel', price: '6 100 €', status: 'online', hue: 210 },
			{ title: 'Étude n° 7', artist: 'Élise Moreau', price: '1 200 €', status: 'draft', hue: 330 }
		];

	const statusLabel = { online: 'En ligne', sold: 'Vendue', draft: 'Brouillon' } as const;
	const statusTone = { online: 'badge-success', sold: 'badge-neutral', draft: 'badge-warning' } as const;

	const todo = [
		{ done: false, text: '12 images sans texte alternatif', action: 'Compléter' },
		{ done: false, text: '3 demandes sans réponse depuis 48 h', action: 'Répondre' },
		{ done: true, text: 'Plan du site envoyé aux moteurs', action: 'Voir' }
	];
</script>

<div class="grid">
	<section class="card puff puff-orange visits">
		<div class="card-head">
			<span class="label">Visiteurs, 30 derniers jours</span>
			<span class="delta"><TrendUpIcon size={14} weight="bold" /> +18 %</span>
		</div>
		<p class="numeral big">12 480</p>
		<div class="chart">
			<DotChart values={visits} label="Visiteurs par jour sur 30 jours, en hausse" />
		</div>
		<div class="card-foot">
			<span>Aujourd’hui <strong>512</strong></span>
			<span>Temps moyen <strong>2 min 40</strong></span>
		</div>
	</section>

	<section class="card puff puff-green inquiries">
		<div class="card-head">
			<span class="label">Demandes reçues</span>
			<span class="delta"><TrendUpIcon size={14} weight="bold" /> +6</span>
		</div>
		<p class="numeral big">38</p>
		<p class="sub">ce mois-ci, dont 9 sur des œuvres vendues</p>
		<div class="split">
			<div class="mini glass-on-puff">
				<span class="label">Réponse moyenne</span>
				<span class="numeral mid">3 h</span>
			</div>
			<div class="mini glass-on-puff">
				<span class="label">Taux de vente</span>
				<span class="numeral mid">21 %</span>
			</div>
		</div>
	</section>

	<div class="stack">
		<section class="card glass stat">
			<span class="eyebrow">Œuvres en ligne</span>
			<p class="numeral mid">124</p>
			<span class="hint">sur 141 au catalogue</span>
		</section>
		<section class="card glass stat">
			<span class="eyebrow">Valeur du catalogue</span>
			<p class="numeral mid">1,24 M€</p>
			<span class="hint">8 ventes ce trimestre</span>
		</section>
	</div>

	<section class="card glass actions">
		<h2>Actions rapides</h2>
		<div class="tiles">
			{#each quickActions as action (action.label)}
				{@const Icon = action.icon}
				<button class="tile" type="button">
					<span class="tile-icon tone-{action.tone}"><Icon size={22} weight="duotone" /></span>
					<span class="tile-text">
						<strong>{action.label}</strong>
						<small>{action.hint}</small>
					</span>
				</button>
			{/each}
		</div>
	</section>

	<section class="card glass recent">
		<div class="section-head">
			<h2>Œuvres récentes</h2>
			<button class="pill pill-glass pill-small" type="button">Tout voir <ArrowRightIcon size={14} weight="bold" /></button>
		</div>
		<ul class="rows">
			{#each recent as artwork (artwork.title)}
				<li class="row">
					<span class="thumb" style="--hue: {artwork.hue}"></span>
					<span class="row-text">
						<strong>{artwork.title}</strong>
						<small>{artwork.artist}</small>
					</span>
					<span class="price">{artwork.price}</span>
					<span class="badge {statusTone[artwork.status]}">{statusLabel[artwork.status]}</span>
				</li>
			{/each}
		</ul>
	</section>

	<section class="card glass todo">
		<div class="section-head">
			<h2>À faire</h2>
			<span class="badge badge-neutral"><LightningIcon size={13} weight="fill" /> 2</span>
		</div>
		<ul class="todo-list">
			{#each todo as item (item.text)}
				<li class:done={item.done}>
					{#if item.done}
						<CheckCircleIcon size={22} weight="fill" class="todo-icon ok" />
					{:else}
						<WarningCircleIcon size={22} weight="fill" class="todo-icon warn" />
					{/if}
					<span>{item.text}</span>
					<button class="pill pill-glass pill-small" type="button">{item.action}</button>
				</li>
			{/each}
		</ul>
	</section>
</div>

<style>
	.grid {
		display: grid;
		grid-template-columns: repeat(12, minmax(0, 1fr));
		gap: 20px;
	}

	.card {
		min-width: 0;
		padding: 28px;
		border-radius: var(--radius-xl);
	}

	.visits {
		grid-column: span 5;
	}

	.inquiries {
		grid-column: span 4;
	}

	.stack {
		grid-column: span 3;
		display: grid;
		gap: 20px;
	}

	.actions {
		grid-column: span 7;
	}

	.recent {
		grid-column: span 5;
		grid-row: span 2;
	}

	.todo {
		grid-column: span 7;
	}

	.card-head {
		position: relative;
		z-index: 1;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
	}

	.label {
		font-size: 13px;
		font-weight: 600;
		letter-spacing: -0.005em;
	}

	.delta {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		height: 28px;
		padding: 0 11px;
		border-radius: 999px;
		background: rgba(255, 255, 255, 0.45);
		box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.7);
		font-size: 12.5px;
		font-weight: 700;
		-webkit-backdrop-filter: blur(12px);
		backdrop-filter: blur(12px);
	}

	.big {
		position: relative;
		z-index: 1;
		margin: 22px 0 0;
		font-size: clamp(48px, 5vw, 68px);
	}

	.mid {
		margin: 10px 0 4px;
		font-size: 40px;
	}

	.sub {
		position: relative;
		z-index: 1;
		margin: 10px 0 0;
		font-size: 13.5px;
		font-weight: 500;
		opacity: 0.8;
	}

	.chart {
		position: relative;
		z-index: 1;
		margin-top: 26px;
		color: #ffffff;
		filter: drop-shadow(0 1px 1px rgba(120, 30, 20, 0.15));
	}

	.card-foot {
		position: relative;
		z-index: 1;
		display: flex;
		justify-content: space-between;
		gap: 12px;
		margin-top: 18px;
		font-size: 13px;
		font-weight: 500;
	}

	.card-foot strong {
		font-weight: 700;
	}

	.split {
		position: relative;
		z-index: 1;
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 12px;
		margin-top: 28px;
	}

	.glass-on-puff {
		display: flex;
		flex-direction: column;
		padding: 16px 18px;
		border-radius: 22px;
		background: rgba(255, 255, 255, 0.4);
		border: 1px solid rgba(255, 255, 255, 0.55);
		box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.75);
		-webkit-backdrop-filter: blur(16px) saturate(160%);
		backdrop-filter: blur(16px) saturate(160%);
	}

	.glass-on-puff .mid {
		margin: 8px 0 0;
		font-size: 30px;
	}

	.stat {
		display: flex;
		flex-direction: column;
		justify-content: center;
		padding: 24px 26px;
	}

	.stat .numeral {
		margin: 10px 0 6px;
	}

	.hint {
		color: var(--ink-2);
		font-size: 13px;
	}

	h2 {
		margin: 0;
		font-family: var(--font-display);
		font-size: 17px;
		font-weight: 650;
		letter-spacing: -0.02em;
	}

	.section-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
	}

	.tiles {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 12px;
		margin-top: 18px;
	}

	.tile {
		display: flex;
		align-items: center;
		gap: 14px;
		min-width: 0;
		padding: 14px;
		border: 1px solid var(--hairline);
		border-radius: 22px;
		background: var(--chip);
		text-align: left;
		cursor: pointer;
		transition:
			transform 220ms var(--ease-out),
			background-color 220ms var(--ease-out),
			box-shadow 220ms var(--ease-out);
	}

	.tile:hover {
		background: var(--solid);
		transform: translateY(-2px);
		box-shadow: var(--solid-shadow);
	}

	.tile:active {
		transform: scale(0.98);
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

	.tone-sand {
		background: linear-gradient(150deg, #fff3d6, #f2c46b);
		color: #4d3300;
	}

	.tile-text {
		display: flex;
		flex-direction: column;
		min-width: 0;
	}

	.tile-text strong {
		font-size: 14px;
		font-weight: 600;
		letter-spacing: -0.012em;
	}

	.tile-text small {
		color: var(--ink-2);
		font-size: 12.5px;
	}

	.rows {
		margin: 14px 0 0;
		padding: 0;
		list-style: none;
	}

	.row {
		display: flex;
		align-items: center;
		gap: 14px;
		padding: 12px 10px;
		margin: 0 -10px;
		border-radius: 18px;
		transition: background-color 180ms var(--ease-out);
	}

	.row:hover {
		background: var(--chip);
	}

	.row + .row {
		box-shadow: 0 -1px 0 var(--hairline);
	}

	.row:hover,
	.row:hover + .row {
		box-shadow: none;
	}

	.thumb {
		flex: none;
		width: 52px;
		height: 52px;
		border-radius: 16px;
		background:
			radial-gradient(80% 80% at 25% 20%, hsl(var(--hue) 90% 86%), transparent 60%),
			conic-gradient(from 210deg at 60% 60%, hsl(var(--hue) 75% 58%), hsl(calc(var(--hue) + 40) 70% 70%),
				hsl(calc(var(--hue) - 30) 60% 40%), hsl(var(--hue) 75% 58%));
		box-shadow:
			inset 0 1px 0 rgba(255, 255, 255, 0.5),
			0 6px 14px -8px rgba(16, 18, 24, 0.5);
	}

	.row-text {
		display: flex;
		flex: 1;
		flex-direction: column;
		min-width: 0;
	}

	.row-text strong {
		font-size: 14px;
		font-weight: 600;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.row-text small {
		color: var(--ink-2);
		font-size: 12.5px;
	}

	.price {
		font-variant-numeric: tabular-nums;
		font-weight: 600;
		font-size: 13.5px;
	}

	.todo-list {
		display: grid;
		gap: 10px;
		margin: 16px 0 0;
		padding: 0;
		list-style: none;
	}

	.todo-list li {
		display: flex;
		align-items: center;
		gap: 12px;
		padding: 10px 10px 10px 14px;
		border-radius: 18px;
		background: var(--chip);
	}

	.todo-list li span {
		flex: 1;
		font-weight: 500;
	}

	.todo-list li.done span {
		color: var(--ink-2);
	}

	.todo-list :global(.todo-icon.warn) {
		color: var(--warning);
	}

	.todo-list :global(.todo-icon.ok) {
		color: var(--success);
	}

	@media (max-width: 1180px) {
		.visits,
		.inquiries {
			grid-column: span 6;
		}

		.stack {
			grid-column: span 12;
			grid-template-columns: 1fr 1fr;
		}

		.actions,
		.todo {
			grid-column: span 12;
		}

		.recent {
			grid-column: span 12;
			grid-row: auto;
		}
	}

	@media (max-width: 760px) {
		.visits,
		.inquiries,
		.stack {
			grid-column: span 12;
		}

		.tiles,
		.stack {
			grid-template-columns: 1fr;
		}

		.card {
			padding: 22px;
		}
	}
</style>
