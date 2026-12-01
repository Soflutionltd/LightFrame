<!--
  LIGHTFRAME — Extension Galerie d'art : chiffres du catalogue, en tête de la page Œuvres.
-->
<script lang="ts">
  import type { Artwork } from '#lib/supabase/artworks.js';
  import { m } from '#lib/paraglide/messages.js';
  import { getLocale } from '#lib/i18n.js';

  let { artworks }: { artworks: Artwork[] } = $props();

  let onlineCount = $derived(artworks.filter((a) => a.status === 'published').length);
  let soldCount = $derived(artworks.filter((a) => a.status === 'sold').length);
  /** Un total par devise : additionner des euros et des dollars donnerait un chiffre faux. */
  let catalogValue = $derived.by(() => {
    const totals = new Map<string, number>();
    for (const artwork of artworks) {
      if (artwork.status !== 'published' || artwork.price == null) continue;
      const currency = artwork.currency || 'EUR';
      totals.set(currency, (totals.get(currency) ?? 0) + artwork.price);
    }
    const entries = totals.size ? [...totals] : [['EUR', 0] as const];
    return entries.map(([currency, total]) => money(currency).format(total)).join(' + ');
  });

  const locale = getLocale();

  function money(currency: string): Intl.NumberFormat {
    return new Intl.NumberFormat(locale, { style: 'currency', currency, maximumFractionDigits: 0 });
  }
</script>

<dl class="metrics" aria-label={m.art_metrics_label()}>
  <div class="metric">
    <dt>{m.art_metric_online()}</dt>
    <dd class="lf-numeral">{onlineCount}</dd>
  </div>
  <div class="metric">
    <dt>{m.art_tab_sold()}</dt>
    <dd class="lf-numeral">{soldCount}</dd>
  </div>
  <div class="metric">
    <dt>{m.art_metric_value()}</dt>
    <dd class="lf-numeral">{catalogValue}</dd>
  </div>
  <div class="metric">
    <dt>{m.art_metric_total()}</dt>
    <dd class="lf-numeral">{artworks.length}</dd>
  </div>
</dl>

<style>
  .metrics {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 12px;
    margin: 0 0 20px;
  }

  .metric {
    padding: 14px 16px;
    border-radius: var(--radius-xl);
    background: var(--color-bg-elevated);
    box-shadow:
      var(--shadow-xs),
      inset 0 1px 0 var(--glass-highlight);
  }

  .metric dt {
    font-size: 12px;
    font-weight: 600;
    color: var(--color-text-muted);
  }

  .metric dd {
    margin: 6px 0 0;
    font-size: 28px;
    color: var(--color-text-primary);
    white-space: nowrap;
  }

  @media (max-width: 1024px) {
    .metrics {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }

  @media (max-width: 768px) {
    .metric dd {
      font-size: 22px;
    }
  }
</style>
