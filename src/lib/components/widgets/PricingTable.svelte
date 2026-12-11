<!--
  LIGHTFRAME - PricingTable Widget
  Responsive plans grid with highlighted tier & theme tokens (100% static-safe).
-->
<script lang="ts">
  import { blockStyle } from '#lib/utils/block-style.js';
  import { safeLinkHref } from '#lib/utils/rich-text.js';

  interface PricingPlan {
    name?: string;
    price?: string;
    period?: string;
    description?: string;
    features?: string;
    ctaText?: string;
    ctaLink?: string;
    highlighted?: boolean;
  }

  let {
    title = '',
    subtitle = '',
    columns = 3,
    items = [] as PricingPlan[],
    styles = {}
  }: {
    title?: string;
    subtitle?: string;
    columns?: number;
    items?: PricingPlan[];
    styles?: Record<string, string>;
  } = $props();

  let inlineStyles = $derived(blockStyle(styles));
  let safeCols = $derived(Math.max(1, Math.min(4, Number(columns) || 3)));
  let safeItems = $derived(Array.isArray(items) ? items : []);

  function featureLines(raw?: string): string[] {
    if (!raw) return [];
    return raw
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);
  }
</script>

<div class="lf-pricing" style={inlineStyles}>
  {#if title || subtitle}
    <header class="lf-pricing-head">
      {#if title}
        <h2 class="lf-pricing-title">{title}</h2>
      {/if}
      {#if subtitle}
        <p class="lf-pricing-sub">{subtitle}</p>
      {/if}
    </header>
  {/if}

  <div class="lf-pricing-grid" style:--cols={safeCols}>
    {#each safeItems as plan, idx (idx)}
      {@const href = plan.ctaLink ? (safeLinkHref(plan.ctaLink) ?? '#') : '#'}
      <article class="lf-plan" class:is-featured={Boolean(plan.highlighted)}>
        <div class="lf-plan-top">
          <h3 class="lf-plan-name">{plan.name || 'Plan'}</h3>
          <div class="lf-plan-price-row">
            <span class="lf-plan-price">{plan.price || '0 €'}</span>
            {#if plan.period}
              <span class="lf-plan-period">{plan.period}</span>
            {/if}
          </div>
          {#if plan.description}
            <p class="lf-plan-desc">{plan.description}</p>
          {/if}
        </div>

        {#if featureLines(plan.features).length > 0}
          <ul class="lf-plan-features">
            {#each featureLines(plan.features) as line, i (i)}
              <li>{line}</li>
            {/each}
          </ul>
        {/if}

        {#if plan.ctaText}
          <a class="lf-plan-cta" {href}>{plan.ctaText}</a>
        {/if}
      </article>
    {/each}
  </div>
</div>

<style>
  .lf-pricing {
    width: 100%;
    color: var(--site-text, #111111);
  }

  .lf-pricing-head {
    text-align: center;
    max-width: 640px;
    margin: 0 auto 2.25rem;
  }

  .lf-pricing-title {
    margin: 0 0 0.6rem;
    font-family: var(--site-font-heading, inherit);
    font-size: clamp(1.6rem, 3vw, 2.4rem);
  }

  .lf-pricing-sub {
    margin: 0;
    color: var(--site-muted, #64748b);
    line-height: 1.6;
  }

  .lf-pricing-grid {
    display: grid;
    grid-template-columns: repeat(var(--cols, 3), minmax(0, 1fr));
    gap: 1.25rem;
    align-items: stretch;
  }

  @media (max-width: 860px) {
    .lf-pricing-grid {
      grid-template-columns: 1fr;
    }
  }

  .lf-plan {
    display: flex;
    flex-direction: column;
    gap: 1.25rem;
    padding: 1.75rem;
    border: 1px solid var(--site-border, #e5e7eb);
    border-radius: var(--site-radius, 14px);
    background: var(--site-bg, #ffffff);
  }

  .lf-plan.is-featured {
    border-color: var(--site-primary, #111111);
    box-shadow: 0 16px 36px rgba(15, 23, 42, 0.08);
  }

  .lf-plan-name {
    margin: 0 0 0.5rem;
    font-size: 1.05rem;
    font-weight: 600;
  }

  .lf-plan-price-row {
    display: flex;
    align-items: baseline;
    gap: 0.35rem;
  }

  .lf-plan-price {
    font-family: var(--site-font-heading, inherit);
    font-size: 2.25rem;
    font-weight: 700;
    line-height: 1.1;
  }

  .lf-plan-period {
    color: var(--site-muted, #64748b);
    font-size: 0.9rem;
  }

  .lf-plan-desc {
    margin: 0.6rem 0 0;
    font-size: 0.92rem;
    color: var(--site-muted, #64748b);
    line-height: 1.5;
  }

  .lf-plan-features {
    margin: 0;
    padding: 0;
    list-style: none;
    display: flex;
    flex-direction: column;
    gap: 0.55rem;
    font-size: 0.92rem;
  }

  .lf-plan-features li::before {
    content: '✓ ';
    color: var(--site-primary, #111111);
    font-weight: 700;
  }

  .lf-plan-cta {
    margin-top: auto;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    padding: 0.8rem 1.15rem;
    border-radius: var(--site-radius, 8px);
    border: 1px solid var(--site-primary, #111111);
    color: var(--site-primary, #111111);
    text-decoration: none;
    font-weight: 600;
    font-size: 0.92rem;
  }

  .lf-plan.is-featured .lf-plan-cta {
    background: var(--site-primary, #111111);
    color: var(--site-on-primary, #ffffff);
  }
</style>
