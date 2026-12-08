<!--
  LIGHTFRAME - Statistiques : courbe d'un indicateur, période précédente en pointillé.
  Générique sur le point : sert aux statistiques du site comme à celles de l'application.
-->
<script lang="ts" generics="Point extends { label: string }">
	import { pointLabel } from './format';
	import { m } from '#lib/paraglide/messages.js';

	let {
		series,
		previousSeries,
		metric,
		detail
	}: {
		series: Point[];
		previousSeries: Point[];
		metric: { label: () => string; value: (point: Point) => number; format: (value: number) => string };
		/** Dernière ligne de l'infobulle : le résumé du point survolé. */
		detail: (point: Point) => string;
	} = $props();

	const WIDTH = 1000;
	const HEIGHT = 240;

	let current = $derived(series.map((point) => metric.value(point)));
	let previous = $derived(previousSeries.slice(0, series.length).map((point) => metric.value(point)));
	let maxValue = $derived(Math.max(...current, ...previous, 0) || 1);

	function xAt(index: number): number {
		return series.length <= 1 ? WIDTH / 2 : (index / (series.length - 1)) * WIDTH;
	}

	function yAt(value: number): number {
		return HEIGHT - (value / maxValue) * (HEIGHT - 12);
	}

	function linePath(values: number[]): string {
		return values.map((value, index) => `${index === 0 ? 'M' : 'L'}${xAt(index)},${yAt(value)}`).join(' ');
	}

	let currentLine = $derived(linePath(current));
	let previousLine = $derived(linePath(previous));
	let area = $derived(current.length ? `${currentLine} L${xAt(current.length - 1)},${HEIGHT} L${xAt(0)},${HEIGHT} Z` : '');

	let hoverIndex = $state<number | null>(null);

	function onPointer(event: PointerEvent) {
		const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
		if (box.width === 0 || series.length === 0) return;
		const position = Math.min(1, Math.max(0, (event.clientX - box.left) / box.width));
		hoverIndex = Math.round(position * (series.length - 1));
	}

	let axis = $derived(
		series.length
			? [0, Math.floor((series.length - 1) / 2), series.length - 1]
					.filter((index, position, all) => all.indexOf(index) === position)
					.map((index) => ({ index, label: pointLabel(series[index].label) }))
			: []
	);
</script>

<div
	class="chart"
	role="img"
	aria-label={m.stats_chart_aria({ metric: metric.label() })}
	onpointermove={onPointer}
	onpointerleave={() => (hoverIndex = null)}
>
	<svg viewBox="0 0 {WIDTH} {HEIGHT}" preserveAspectRatio="none" aria-hidden="true">
		<line class="gridline" x1="0" x2={WIDTH} y1={yAt(maxValue)} y2={yAt(maxValue)} />
		<line class="gridline" x1="0" x2={WIDTH} y1={yAt(maxValue / 2)} y2={yAt(maxValue / 2)} />
		<line class="baseline" x1="0" x2={WIDTH} y1={HEIGHT} y2={HEIGHT} />
		<path class="area" d={area} />
		{#if previous.length}
			<path class="line-previous" d={previousLine} />
		{/if}
		<path class="line-current" d={currentLine} />
		{#if hoverIndex !== null}
			<line class="cursor" x1={xAt(hoverIndex)} x2={xAt(hoverIndex)} y1="0" y2={HEIGHT} />
		{/if}
	</svg>
	<span class="y-max" aria-hidden="true">{metric.format(maxValue)}</span>
	{#if hoverIndex !== null && series[hoverIndex]}
		{@const point = series[hoverIndex]}
		{@const before = previousSeries[hoverIndex]}
		<div class="tooltip" class:tooltip-left={hoverIndex > series.length / 2} style:left="{(xAt(hoverIndex) / WIDTH) * 100}%">
			<p class="tooltip-date">{pointLabel(point.label)}</p>
			<p><span class="swatch swatch-current"></span>{metric.format(metric.value(point))}</p>
			{#if before}
				<p class="tooltip-muted">
					<span class="swatch swatch-previous"></span>{m.stats_labelled({ label: pointLabel(before.label), value: metric.format(metric.value(before)) })}
				</p>
			{/if}
			<p class="tooltip-muted">{detail(point)}</p>
		</div>
	{/if}
</div>
<div class="axis" aria-hidden="true">
	{#each axis as tick (tick.index)}
		<span>{tick.label}</span>
	{/each}
</div>

<style>
	.chart {
		position: relative;
		height: 240px;
		touch-action: pan-y;
	}

	.chart svg {
		display: block;
		width: 100%;
		height: 100%;
		overflow: visible;
	}

	.gridline {
		stroke: var(--color-border);
		stroke-dasharray: 4 6;
		vector-effect: non-scaling-stroke;
	}

	.baseline {
		stroke: var(--color-border-hover);
		vector-effect: non-scaling-stroke;
	}

	.area {
		fill: color-mix(in srgb, var(--color-primary) 12%, transparent);
	}

	.line-current,
	.line-previous {
		fill: none;
		stroke-width: 2;
		stroke-linejoin: round;
		stroke-linecap: round;
		vector-effect: non-scaling-stroke;
	}

	.line-current {
		stroke: var(--color-primary);
	}

	.line-previous {
		stroke: var(--color-text-muted);
		stroke-dasharray: 5 5;
		opacity: 0.7;
	}

	.cursor {
		stroke: var(--color-text-secondary);
		stroke-width: 1;
		vector-effect: non-scaling-stroke;
	}

	.y-max {
		position: absolute;
		top: 0;
		left: 0;
		transform: translateY(-50%);
		padding-right: 6px;
		background: var(--color-bg-primary);
		font-size: 11px;
		color: var(--color-text-muted);
		font-variant-numeric: tabular-nums;
	}

	.tooltip {
		position: absolute;
		top: 8px;
		margin-left: 12px;
		padding: 10px 12px;
		min-width: 160px;
		border-radius: 12px;
		border: 1px solid var(--color-border);
		background: var(--color-bg-elevated);
		box-shadow:
			0 1px 2px rgba(0, 0, 0, 0.05),
			0 4px 12px rgba(0, 0, 0, 0.08),
			0 12px 40px rgba(0, 0, 0, 0.06);
		pointer-events: none;
		font-size: 12.5px;
		color: var(--color-text-primary);
		font-variant-numeric: tabular-nums;
		z-index: 2;
	}

	.tooltip-left {
		transform: translateX(calc(-100% - 24px));
	}

	.tooltip p {
		margin: 0;
		line-height: 1.7;
		white-space: nowrap;
	}

	.tooltip-date {
		font-weight: 600;
	}

	.tooltip-muted {
		color: var(--color-text-secondary);
	}

	.swatch {
		display: inline-block;
		width: 10px;
		height: 10px;
		border-radius: 3px;
		margin-right: 6px;
		vertical-align: -1px;
	}

	.swatch-current {
		background: var(--color-primary);
	}

	.swatch-previous {
		background: var(--color-text-muted);
	}

	.axis {
		display: flex;
		justify-content: space-between;
		margin-top: 10px;
		font-size: 11.5px;
		color: var(--color-text-muted);
	}
</style>
