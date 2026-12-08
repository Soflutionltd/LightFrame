<!--
  LIGHTFRAME - Aperçu de la refonte de l'interface du CMS (développement local uniquement)
-->
<script lang="ts">
	import '#lib/styles/admin.css';
	import './design.css';
	import AdminChrome from '#lib/components/app/AdminChrome.svelte';
	import type { Component } from 'svelte';
	import { fly } from 'svelte/transition';
	import { prefersReducedMotion } from 'svelte/motion';
	import SquaresFourIcon from 'phosphor-svelte/lib/SquaresFourIcon';
	import FilesIcon from 'phosphor-svelte/lib/FilesIcon';
	import PaintBrushIcon from 'phosphor-svelte/lib/PaintBrushIcon';
	import ArticleIcon from 'phosphor-svelte/lib/ArticleIcon';
	import TrayIcon from 'phosphor-svelte/lib/TrayIcon';
	import ChartLineUpIcon from 'phosphor-svelte/lib/ChartLineUpIcon';
	import BinocularsIcon from 'phosphor-svelte/lib/BinocularsIcon';
	import ImagesIcon from 'phosphor-svelte/lib/ImagesIcon';
	import StackIcon from 'phosphor-svelte/lib/StackIcon';
	import PaletteIcon from 'phosphor-svelte/lib/PaletteIcon';
	import UsersThreeIcon from 'phosphor-svelte/lib/UsersThreeIcon';
	import GearSixIcon from 'phosphor-svelte/lib/GearSixIcon';
	import PlusIcon from 'phosphor-svelte/lib/PlusIcon';
	import BellIcon from 'phosphor-svelte/lib/BellIcon';
	import SunIcon from 'phosphor-svelte/lib/SunIcon';
	import MoonIcon from 'phosphor-svelte/lib/MoonIcon';
	import SparkleIcon from 'phosphor-svelte/lib/SparkleIcon';
	import CaretUpDownIcon from 'phosphor-svelte/lib/CaretUpDownIcon';
	import MagnifyingGlassIcon from 'phosphor-svelte/lib/MagnifyingGlassIcon';
	import ArrowUpRightIcon from 'phosphor-svelte/lib/ArrowUpRightIcon';
	import Dashboard from './Dashboard.svelte';
	import Seo from './Seo.svelte';

	type Screen = 'dashboard' | 'seo';
	type Mode = 'light' | 'dark';

	const screens: Record<Screen, { title: string; subtitle: string }> = {
		dashboard: { title: 'Tableau de bord', subtitle: 'Galerie Atlas, vendredi 30 octobre' },
		seo: {
			title: 'Référencement',
			subtitle: 'Ce que voient Google et les autres moteurs de recherche'
		}
	};

	const nav: Array<{ id: string; label: string; icon: Component; screen?: Screen; count?: number }> = [
		{ id: 'dashboard', label: 'Tableau de bord', icon: SquaresFourIcon, screen: 'dashboard' },
		{ id: 'pages', label: 'Pages', icon: FilesIcon },
		{ id: 'artworks', label: 'Œuvres', icon: PaintBrushIcon },
		{ id: 'posts', label: 'Articles', icon: ArticleIcon },
		{ id: 'inquiries', label: 'Demandes', icon: TrayIcon, count: 3 },
		{ id: 'stats', label: 'Statistiques', icon: ChartLineUpIcon },
		{ id: 'seo', label: 'Référencement', icon: BinocularsIcon, screen: 'seo' },
		{ id: 'media', label: 'Médias', icon: ImagesIcon },
		{ id: 'collections', label: 'Collections', icon: StackIcon },
		{ id: 'appearance', label: 'Apparence', icon: PaletteIcon },
		{ id: 'users', label: 'Utilisateurs', icon: UsersThreeIcon },
		{ id: 'settings', label: 'Réglages', icon: GearSixIcon }
	];

	let screen = $state<Screen>('dashboard');
	let mode = $state<Mode>('light');
	let scrolled = $state(false);

	let duration = $derived(prefersReducedMotion.current ? 0 : 420);
</script>

<svelte:head>
	<title>Aperçu de l’interface — Lightframe</title>
</svelte:head>

<AdminChrome />

<svelte:window onscroll={() => (scrolled = window.scrollY > 4)} />

<div class="lfx" data-mode={mode}>
	<div class="ambient" aria-hidden="true"></div>

	<aside class="sidebar glass">
		<button class="site-switch" type="button">
			<span class="site-mark">A</span>
			<span class="site-text">
				<strong>Galerie Atlas</strong>
				<small>galerie-atlas.fr</small>
			</span>
			<CaretUpDownIcon size={16} weight="bold" />
		</button>

		<nav aria-label="Navigation du site">
			{#each nav as item (item.id)}
				{@const Icon = item.icon}
				{@const active = item.screen === screen}
				<button
					type="button"
					class="nav-item"
					class:active
					aria-current={active ? 'page' : undefined}
					onclick={() => item.screen && (screen = item.screen)}
				>
					<Icon size={20} weight={active ? 'fill' : 'duotone'} />
					<span>{item.label}</span>
					{#if item.count}<span class="nav-count">{item.count}</span>{/if}
				</button>
			{/each}
		</nav>

		<div class="sidebar-foot">
			<button class="pill pill-glass builder" type="button">
				<SparkleIcon size={18} weight="duotone" />
				Ouvrir l’éditeur
				<ArrowUpRightIcon size={14} weight="bold" />
			</button>
			<div class="account">
				<span class="avatar">C</span>
				<span class="account-text">
					<strong>Camille Martin</strong>
					<small>Propriétaire</small>
				</span>
			</div>
		</div>
	</aside>

	<div class="main">
		<header class="topbar glass" class:scrolled>
			<div class="titles">
				<h1>{screens[screen].title}</h1>
				<p>{screens[screen].subtitle}</p>
			</div>
			<div class="actions">
				<button class="search" type="button">
					<MagnifyingGlassIcon size={17} weight="bold" />
					<span>Rechercher</span>
					<kbd>⌘K</kbd>
				</button>
				<button class="icon-button" type="button" aria-label="Notifications">
					<BellIcon size={19} weight="duotone" />
				</button>
				<button
					class="icon-button"
					type="button"
					aria-label={mode === 'light' ? 'Passer en mode sombre' : 'Passer en mode clair'}
					onclick={() => (mode = mode === 'light' ? 'dark' : 'light')}
				>
					{#if mode === 'light'}<MoonIcon size={19} weight="duotone" />{:else}<SunIcon
							size={19}
							weight="duotone"
						/>{/if}
				</button>
				<button class="pill pill-primary" type="button">
					<PlusIcon size={16} weight="bold" />
					<span class="pill-label">Nouveau</span>
				</button>
			</div>
		</header>

		{#key screen}
			<main class="content" in:fly={{ y: 16, duration, opacity: 0 }}>
				{#if screen === 'dashboard'}
					<Dashboard />
				{:else}
					<Seo />
				{/if}
			</main>
		{/key}
	</div>

	<div class="dock glass-strong" role="group" aria-label="Aperçu">
		<span class="dock-label">Aperçu</span>
		<div class="segmented" style="--index: {screen === 'dashboard' ? 0 : 1}">
			<span class="thumb" aria-hidden="true"></span>
			<button type="button" class:on={screen === 'dashboard'} onclick={() => (screen = 'dashboard')}
				>Tableau de bord</button
			>
			<button type="button" class:on={screen === 'seo'} onclick={() => (screen = 'seo')}>Référencement</button>
		</div>
		<div class="segmented" style="--index: {mode === 'light' ? 0 : 1}">
			<span class="thumb" aria-hidden="true"></span>
			<button type="button" class:on={mode === 'light'} onclick={() => (mode = 'light')} aria-label="Clair"
				><SunIcon size={16} weight="bold" /></button
			>
			<button type="button" class:on={mode === 'dark'} onclick={() => (mode = 'dark')} aria-label="Sombre"
				><MoonIcon size={16} weight="bold" /></button
			>
		</div>
	</div>
</div>

<style>
	.ambient {
		position: fixed;
		inset: 0;
		z-index: -1;
		background:
			radial-gradient(48vw 40vw at 8% -6%, var(--ambient-1), transparent 70%),
			radial-gradient(44vw 38vw at 104% 18%, var(--ambient-3), transparent 70%),
			radial-gradient(52vw 42vw at 70% 112%, var(--ambient-2), transparent 70%);
	}

	.sidebar {
		position: fixed;
		top: 12px;
		bottom: 12px;
		left: 12px;
		z-index: 20;
		display: flex;
		flex-direction: column;
		width: 252px;
		padding: 14px 12px;
		border-radius: var(--radius-lg);
	}

	.site-switch {
		display: flex;
		align-items: center;
		gap: 12px;
		width: 100%;
		padding: 8px 10px 8px 8px;
		border: 0;
		border-radius: 18px;
		background: transparent;
		color: var(--ink-2);
		text-align: left;
		cursor: pointer;
		transition: background-color 180ms var(--ease-out);
	}

	.site-switch:hover {
		background: var(--chip);
	}

	.site-mark {
		display: grid;
		place-items: center;
		flex: none;
		width: 36px;
		height: 36px;
		border-radius: 12px;
		background: var(--puff-orange);
		color: var(--puff-orange-ink);
		font-weight: 700;
		box-shadow:
			inset 0 1px 0 rgba(255, 255, 255, 0.6),
			0 4px 12px -4px var(--puff-orange-glow);
	}

	.site-text {
		display: flex;
		flex: 1;
		flex-direction: column;
		min-width: 0;
	}

	.site-text strong {
		color: var(--ink);
		font-size: 14px;
		font-weight: 650;
		letter-spacing: -0.015em;
	}

	.site-text small,
	.account-text small {
		font-size: 12px;
		color: var(--ink-2);
	}

	nav {
		display: flex;
		flex-direction: column;
		gap: 2px;
		margin-top: 14px;
		overflow-y: auto;
	}

	.nav-item {
		display: flex;
		align-items: center;
		gap: 12px;
		height: 40px;
		padding: 0 12px;
		border: 0;
		border-radius: 14px;
		background: transparent;
		color: var(--ink-2);
		font-size: 14px;
		font-weight: 500;
		text-align: left;
		cursor: pointer;
		transition:
			background-color 180ms var(--ease-out),
			color 180ms var(--ease-out),
			transform 180ms var(--ease-out);
	}

	.nav-item:hover {
		background: var(--chip);
		color: var(--ink);
	}

	.nav-item:active {
		transform: scale(0.98);
	}

	.nav-item.active {
		background: var(--solid);
		color: var(--ink);
		font-weight: 600;
		box-shadow:
			var(--solid-shadow),
			inset 0 1px 0 var(--glass-highlight);
	}

	.nav-item span:first-of-type {
		flex: 1;
	}

	.nav-count {
		display: grid;
		place-items: center;
		min-width: 22px;
		height: 22px;
		padding: 0 7px;
		border-radius: 999px;
		background: var(--accent);
		color: var(--accent-ink);
		font-size: 11.5px;
		font-weight: 700;
	}

	.sidebar-foot {
		display: flex;
		flex-direction: column;
		gap: 12px;
		margin-top: auto;
		padding-top: 14px;
	}

	.builder {
		width: 100%;
		height: 44px;
	}

	.account {
		display: flex;
		align-items: center;
		gap: 10px;
		padding: 4px 6px;
	}

	.avatar {
		display: grid;
		place-items: center;
		width: 34px;
		height: 34px;
		border-radius: 999px;
		background: var(--puff-green);
		color: var(--puff-green-ink);
		font-weight: 700;
		font-size: 13px;
	}

	.account-text {
		display: flex;
		flex-direction: column;
	}

	.account-text strong {
		font-size: 13px;
		font-weight: 600;
	}

	.main {
		padding: 12px 24px 120px 288px;
	}

	.topbar {
		position: sticky;
		top: 12px;
		z-index: 10;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 24px;
		max-width: 1240px;
		margin: 0 auto;
		padding: 12px 12px 12px 24px;
		border-radius: var(--radius-lg);
		transition: box-shadow 220ms var(--ease-out);
	}

	.titles {
		min-width: 0;
	}

	h1 {
		margin: 0;
		font-family: var(--font-display);
		font-size: 22px;
		font-weight: 700;
		letter-spacing: -0.025em;
		line-height: 1.15;
	}

	.titles p {
		margin: 2px 0 0;
		color: var(--ink-2);
		font-size: 13px;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.actions {
		display: flex;
		align-items: center;
		gap: 8px;
	}

	.search {
		display: flex;
		align-items: center;
		gap: 10px;
		width: 240px;
		height: 40px;
		padding: 0 8px 0 14px;
		border: 1px solid var(--hairline);
		border-radius: 999px;
		background: var(--chip);
		color: var(--ink-2);
		cursor: pointer;
		transition: background-color 180ms var(--ease-out);
	}

	.search:hover {
		background: var(--chip-hover);
	}

	.search span {
		flex: 1;
		text-align: left;
		font-size: 13.5px;
	}

	kbd {
		padding: 3px 8px;
		border-radius: 999px;
		background: var(--solid);
		color: var(--ink-2);
		font-family: var(--font);
		font-size: 11px;
		font-weight: 600;
		box-shadow: var(--solid-shadow);
	}

	.content {
		max-width: 1240px;
		margin: 24px auto 0;
	}

	.dock {
		position: fixed;
		bottom: 20px;
		left: calc(50% + 132px);
		z-index: 30;
		display: flex;
		align-items: center;
		gap: 10px;
		padding: 6px 6px 6px 18px;
		border-radius: 999px;
		transform: translateX(-50%);
	}

	.dock-label {
		color: var(--ink-2);
		font-size: 12px;
		font-weight: 600;
	}

	.segmented {
		position: relative;
		display: grid;
		grid-auto-columns: 1fr;
		grid-auto-flow: column;
		padding: 3px;
		border-radius: 999px;
		background: var(--chip);
	}

	.segmented .thumb {
		position: absolute;
		top: 3px;
		bottom: 3px;
		left: 3px;
		width: calc((100% - 6px) / 2);
		border-radius: 999px;
		background: var(--solid);
		box-shadow: var(--solid-shadow);
		transform: translateX(calc(var(--index) * 100%));
		transition: transform 380ms var(--ease-out);
	}

	.segmented button {
		position: relative;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 6px;
		height: 34px;
		padding: 0 16px;
		border: 0;
		border-radius: 999px;
		background: transparent;
		color: var(--ink-2);
		font-size: 13px;
		font-weight: 600;
		cursor: pointer;
		transition: color 180ms var(--ease-out);
	}

	.segmented button.on {
		color: var(--ink);
	}

	@media (max-width: 1100px) {
		.search {
			width: 40px;
			padding: 0;
			justify-content: center;
		}

		.search span,
		.search kbd {
			display: none;
		}
	}

	@media (max-width: 900px) {
		.sidebar {
			width: 68px;
			padding: 12px 10px;
		}

		.site-text,
		.site-switch :global(svg),
		.nav-item span,
		.account-text,
		.builder {
			display: none;
		}

		.nav-item {
			justify-content: center;
			padding: 0;
		}

		.main {
			padding-left: 92px;
		}

		.dock {
			left: calc(50% + 40px);
		}
	}

	@media (max-width: 640px) {
		.sidebar {
			display: none;
		}

		.main {
			padding: 8px 12px 120px;
		}

		.topbar {
			padding: 10px 10px 10px 16px;
		}

		.actions .icon-button:first-of-type,
		.search,
		.titles p,
		.pill-label {
			display: none;
		}

		h1 {
			font-size: 19px;
			white-space: nowrap;
		}

		.actions .pill-primary {
			width: 40px;
			padding: 0;
		}

		.dock {
			left: 50%;
			bottom: 12px;
		}

		.dock-label {
			display: none;
		}

		.segmented button {
			padding: 0 12px;
			white-space: nowrap;
		}
	}
</style>
