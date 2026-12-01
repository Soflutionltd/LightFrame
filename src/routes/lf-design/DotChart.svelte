<!--
  Histogramme en matrice de points : une colonne par jour, la dernière mise en avant.
-->
<script lang="ts">
	let {
		values,
		rows = 7,
		label
	}: {
		values: number[];
		rows?: number;
		label: string;
	} = $props();

	const gap = 9;
	const radius = 2.2;

	let max = $derived(Math.max(...values, 1));
	let columns = $derived(
		values.map((value, index) => ({
			index,
			lit: Math.max(1, Math.round((value / max) * rows)),
			current: index === values.length - 1
		}))
	);
</script>

<svg
	class="dot-chart"
	viewBox="0 0 {values.length * gap} {rows * gap}"
	preserveAspectRatio="xMinYMax meet"
	role="img"
	aria-label={label}
>
	{#each columns as column (column.index)}
		{#each { length: rows } as _, row (row)}
			{@const lit = rows - row <= column.lit}
			<circle
				cx={column.index * gap + gap / 2}
				cy={row * gap + gap / 2}
				r={radius}
				class:lit
				class:current={column.current && lit}
			/>
		{/each}
	{/each}
</svg>

<style>
	.dot-chart {
		display: block;
		width: 100%;
		height: auto;
	}

	circle {
		fill: currentColor;
		opacity: 0.16;
	}

	circle.lit {
		opacity: 0.55;
	}

	circle.current {
		opacity: 1;
	}
</style>
