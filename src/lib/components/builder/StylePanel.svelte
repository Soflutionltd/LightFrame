<!--
  LIGHTFRAME - Panneau Design complet pour un bloc (mode Design).
  Gère les styles Desktop / Tablette / Mobile, l'état `:hover`, la visibilité par appareil,
  le Layout (Flex/Grid/Dimensions), l'Espacement, le Fond & Apparence (tokens du thème,
  dégradés, bordures, ombres, opacité), la Typographie et les Effets/Transitions.
  Tout compile en CSS pur côté site publié (zéro JS ajouté).
-->
<script lang="ts">
  import { Monitor, Tablet, Smartphone, EyeOff, RotateCcw } from '@lucide/svelte';
  import type { Block, BlockAnimationType, Device, Site } from '#lib/types/index.js';
  import { m } from '#lib/paraglide/messages.js';

  interface Props {
    block: Block;
    globalStyles?: Site['global_styles'];
    activeDevice?: Device;
    onDeviceChange?: (device: Device) => void;
    onUpdateStyles: (styles: Record<string, string>) => void;
    onUpdateBlock: (updates: Partial<Block>) => void;
  }

  let {
    block,
    globalStyles = undefined,
    activeDevice = 'desktop',
    onDeviceChange,
    onUpdateStyles,
    onUpdateBlock
  }: Props = $props();

  let stateMode = $state<'normal' | 'hover'>('normal');

  let currentDevice = $derived<Device>(activeDevice);

  // Sur tablette ou mobile on édite l'état normal (le survol tactile n'est pas pertinent).
  $effect(() => {
    if (currentDevice !== 'desktop' && stateMode === 'hover') {
      stateMode = 'normal';
    }
  });

  let activeStyles = $derived.by<Record<string, string>>(() => {
    if (currentDevice === 'desktop') {
      return stateMode === 'hover' ? (block.hoverStyles ?? {}) : (block.styles ?? {});
    }
    return block.responsive?.[currentDevice]?.styles ?? {};
  });

  let hasTabletOverrides = $derived(
    Object.values(block.responsive?.tablet?.styles ?? {}).some((v) => Boolean(v?.trim())) ||
      block.visibility?.tablet === false
  );
  let hasMobileOverrides = $derived(
    Object.values(block.responsive?.mobile?.styles ?? {}).some((v) => Boolean(v?.trim())) ||
      block.visibility?.mobile === false
  );
  let hasHoverStyles = $derived(
    Object.values(block.hoverStyles ?? {}).some((v) => Boolean(v?.trim()))
  );
  let isHiddenOnDevice = $derived(block.visibility?.[currentDevice] === false);
  let hasActiveValues = $derived(Object.values(activeStyles).some((v) => Boolean(v?.trim())));

  function setDevice(dev: Device) {
    onDeviceChange?.(dev);
  }

  function setStyle(key: string, value: string) {
    const cleaned = value;
    if (currentDevice === 'desktop') {
      if (stateMode === 'hover') {
        const next: Record<string, string> = { ...(block.hoverStyles ?? {}) };
        if (cleaned.trim()) next[key] = cleaned;
        else delete next[key];
        onUpdateBlock({ hoverStyles: Object.keys(next).length ? next : undefined });
      } else {
        onUpdateStyles({ [key]: cleaned });
      }
      return;
    }

    const prevResponsive = block.responsive ?? {};
    const prevDevice = prevResponsive[currentDevice] ?? {};
    const nextDeviceStyles: Record<string, string> = { ...(prevDevice.styles ?? {}) };
    if (cleaned.trim()) nextDeviceStyles[key] = cleaned;
    else delete nextDeviceStyles[key];

    onUpdateBlock({
      responsive: {
        ...prevResponsive,
        [currentDevice]: {
          ...prevDevice,
          styles: nextDeviceStyles
        }
      }
    });
  }

  function toggleHidden(hidden: boolean) {
    const next = { ...(block.visibility ?? {}) };
    if (hidden) next[currentDevice] = false;
    else delete next[currentDevice];
    onUpdateBlock({ visibility: Object.keys(next).length ? next : undefined });
  }

  function resetCurrentView() {
    if (currentDevice === 'desktop') {
      if (stateMode === 'hover') {
        onUpdateBlock({ hoverStyles: undefined });
      } else {
        onUpdateBlock({ styles: {} });
      }
      return;
    }
    const prevResponsive = { ...(block.responsive ?? {}) };
    if (prevResponsive[currentDevice]) {
      prevResponsive[currentDevice] = { ...prevResponsive[currentDevice], styles: {} };
    }
    onUpdateBlock({ responsive: prevResponsive });
  }

  const paddingPresets = [
    { label: m.pp_none, value: '0' },
    { label: m.pp_compact, value: '24px' },
    { label: m.pp_normal, value: '48px 24px' },
    { label: m.pp_wide, value: '80px 40px' },
    { label: m.pp_extra_wide, value: '120px 40px' }
  ];

  const radiusPresets = ['0', '6px', '12px', '24px', '999px'];

  const shadowPresets = [
    { label: m.sp_shadow_none, value: '' },
    { label: m.sp_shadow_sm, value: '0 2px 8px rgba(15, 23, 42, 0.06)' },
    { label: m.sp_shadow_md, value: '0 10px 28px rgba(15, 23, 42, 0.1)' },
    { label: m.sp_shadow_lg, value: '0 24px 48px rgba(15, 23, 42, 0.16)' }
  ];

  const alignOptions = [
    { label: m.pp_left, value: 'left' },
    { label: m.pp_center, value: 'center' },
    { label: m.pp_right, value: 'right' }
  ];

  let themeSwatches = $derived.by(() => {
    const colors = (globalStyles?.colors ?? {}) as Record<string, string | undefined>;
    return [
      { label: m.pp_none(), value: '', preview: 'transparent' },
      { label: m.sp_theme_bg(), value: 'var(--site-bg)', preview: colors.background || '#ffffff' },
      { label: m.sp_theme_primary(), value: 'var(--site-primary)', preview: colors.primary || '#111111' },
      { label: m.sp_theme_accent(), value: 'var(--site-accent)', preview: colors.accent || '#2563eb' },
      { label: m.pp_light(), value: '#f5f5f4', preview: '#f5f5f4' },
      { label: m.pp_dark(), value: '#111111', preview: '#111111' }
    ];
  });

  let isFlexOrGrid = $derived(
    activeStyles.display === 'flex' ||
      activeStyles.display === 'inline-flex' ||
      activeStyles.display === 'grid'
  );
</script>

<div class="sp-root">
  <!-- Sélecteur d'appareil (Responsive) -->
  <div class="sp-device-bar" role="group" aria-label={m.sp_device_group()}>
    <button
      type="button"
      class="sp-dev-btn"
      class:active={currentDevice === 'desktop'}
      onclick={() => setDevice('desktop')}
    >
      <Monitor size={13} />
      <span>{m.sp_device_desktop()}</span>
    </button>
    <button
      type="button"
      class="sp-dev-btn"
      class:active={currentDevice === 'tablet'}
      onclick={() => setDevice('tablet')}
    >
      <Tablet size={13} />
      <span>{m.sp_device_tablet()}</span>
      {#if hasTabletOverrides}<span class="sp-dot"></span>{/if}
    </button>
    <button
      type="button"
      class="sp-dev-btn"
      class:active={currentDevice === 'mobile'}
      onclick={() => setDevice('mobile')}
    >
      <Smartphone size={13} />
      <span>{m.sp_device_mobile()}</span>
      {#if hasMobileOverrides}<span class="sp-dot"></span>{/if}
    </button>
  </div>

  <!-- État Normal / Survol + Masquer sur cet appareil -->
  <div class="sp-context-row">
    {#if currentDevice === 'desktop'}
      <div class="sp-state-tabs">
        <button
          type="button"
          class="sp-pill"
          class:active={stateMode === 'normal'}
          onclick={() => (stateMode = 'normal')}
        >
          {m.sp_state_normal()}
        </button>
        <button
          type="button"
          class="sp-pill"
          class:active={stateMode === 'hover'}
          onclick={() => (stateMode = 'hover')}
        >
          {m.sp_state_hover()}
          {#if hasHoverStyles}<span class="sp-dot"></span>{/if}
        </button>
      </div>
    {/if}

    <label class="sp-hide-toggle">
      <input
        type="checkbox"
        checked={isHiddenOnDevice}
        onchange={(e) => toggleHidden(e.currentTarget.checked)}
      />
      <EyeOff size={12} />
      <span>{m.sp_hide_on_device()}</span>
    </label>
  </div>

  <!-- Section Espacement -->
  <details class="sp-sec" open>
    <summary>{m.sp_sec_spacing()}</summary>
    <div class="sp-body">
      <div class="sp-preset-grid">
        {#each paddingPresets as preset}
          <button
            type="button"
            class="sp-preset"
            class:active={(activeStyles.padding ?? '') === preset.value}
            onclick={() => setStyle('padding', preset.value)}
          >
            {preset.label()}
          </button>
        {/each}
      </div>

      <div class="sp-two-col">
        <div class="sp-field">
          <label class="sp-label" for="sp-padding">{m.pp_padding()}</label>
          <input
            id="sp-padding"
            type="text"
            class="sp-input"
            value={activeStyles.padding ?? ''}
            placeholder="24px 32px"
            oninput={(e) => setStyle('padding', e.currentTarget.value)}
          />
        </div>
        <div class="sp-field">
          <label class="sp-label" for="sp-margin">{m.pp_margin()}</label>
          <input
            id="sp-margin"
            type="text"
            class="sp-input"
            value={activeStyles.margin ?? ''}
            placeholder="0 auto"
            oninput={(e) => setStyle('margin', e.currentTarget.value)}
          />
        </div>
      </div>
    </div>
  </details>

  <!-- Section Fond & Apparence -->
  <details class="sp-sec" open>
    <summary>{m.sp_sec_appearance()}</summary>
    <div class="sp-body">
      <div class="sp-field">
        <span class="sp-label">{m.pp_background()}</span>
        <div class="sp-swatches">
          {#each themeSwatches as sw}
            <button
              type="button"
              class="sp-swatch"
              class:active={(activeStyles.backgroundColor ?? '') === sw.value}
              style:background={sw.preview}
              title={sw.label}
              aria-label={sw.label}
              onclick={() => setStyle('backgroundColor', sw.value)}
            >
              {#if sw.value === ''}<span class="sp-swatch-none"></span>{/if}
            </button>
          {/each}
          <label class="sp-swatch sp-swatch-custom" title={m.pp_custom_color()}>
            <input
              type="color"
              value={activeStyles.backgroundColor?.startsWith('#') ? activeStyles.backgroundColor : '#ffffff'}
              oninput={(e) => setStyle('backgroundColor', e.currentTarget.value)}
            />
          </label>
        </div>
      </div>

      <div class="sp-field">
        <label class="sp-label" for="sp-gradient">{m.sp_gradient()}</label>
        <input
          id="sp-gradient"
          type="text"
          class="sp-input"
          value={activeStyles.backgroundImage ?? ''}
          placeholder="linear-gradient(135deg, #111, #333)"
          oninput={(e) => setStyle('backgroundImage', e.currentTarget.value)}
        />
      </div>

      <div class="sp-field">
        <label class="sp-label" for="sp-border">{m.sp_border()}</label>
        <input
          id="sp-border"
          type="text"
          class="sp-input"
          value={activeStyles.border ?? ''}
          placeholder="1px solid var(--site-border)"
          oninput={(e) => setStyle('border', e.currentTarget.value)}
        />
      </div>

      <div class="sp-field">
        <label class="sp-label" for="sp-radius">{m.pp_radius()}</label>
        <div class="sp-preset-row">
          {#each radiusPresets as r}
            <button
              type="button"
              class="sp-preset"
              class:active={(activeStyles.borderRadius ?? '') === r}
              onclick={() => setStyle('borderRadius', r)}
            >
              {r}
            </button>
          {/each}
        </div>
        <input
          id="sp-radius"
          type="text"
          class="sp-input"
          value={activeStyles.borderRadius ?? ''}
          placeholder="12px"
          oninput={(e) => setStyle('borderRadius', e.currentTarget.value)}
        />
      </div>

      <div class="sp-field">
        <span class="sp-label">{m.sp_shadow()}</span>
        <div class="sp-preset-grid">
          {#each shadowPresets as sh}
            <button
              type="button"
              class="sp-preset"
              class:active={(activeStyles.boxShadow ?? '') === sh.value}
              onclick={() => setStyle('boxShadow', sh.value)}
            >
              {sh.label()}
            </button>
          {/each}
        </div>
      </div>

      <div class="sp-field">
        <label class="sp-label" for="sp-opacity">
          {m.sp_opacity()} ({activeStyles.opacity || '1'})
        </label>
        <input
          id="sp-opacity"
          type="range"
          min="0"
          max="1"
          step="0.05"
          value={activeStyles.opacity ? Number(activeStyles.opacity) : 1}
          oninput={(e) => setStyle('opacity', e.currentTarget.value === '1' ? '' : e.currentTarget.value)}
        />
      </div>
    </div>
  </details>

  <!-- Section Layout & Dimensions -->
  <details class="sp-sec">
    <summary>{m.sp_sec_layout()}</summary>
    <div class="sp-body">
      <div class="sp-two-col">
        <div class="sp-field">
          <label class="sp-label" for="sp-display">{m.sp_display()}</label>
          <select
            id="sp-display"
            class="sp-select"
            value={activeStyles.display ?? ''}
            onchange={(e) => setStyle('display', e.currentTarget.value)}
          >
            <option value="">{m.pp_inherited()}</option>
            <option value="block">block</option>
            <option value="flex">flex</option>
            <option value="inline-flex">inline-flex</option>
            <option value="grid">grid</option>
          </select>
        </div>

        <div class="sp-field">
          <label class="sp-label" for="sp-gap">{m.sp_gap()}</label>
          <input
            id="sp-gap"
            type="text"
            class="sp-input"
            value={activeStyles.gap ?? ''}
            placeholder="16px"
            oninput={(e) => setStyle('gap', e.currentTarget.value)}
          />
        </div>
      </div>

      {#if isFlexOrGrid}
        <div class="sp-two-col">
          <div class="sp-field">
            <label class="sp-label" for="sp-dir">{m.sp_direction()}</label>
            <select
              id="sp-dir"
              class="sp-select"
              value={activeStyles.flexDirection ?? ''}
              onchange={(e) => setStyle('flexDirection', e.currentTarget.value)}
            >
              <option value="">{m.pp_inherited()}</option>
              <option value="row">row</option>
              <option value="column">column</option>
              <option value="row-reverse">row-reverse</option>
              <option value="column-reverse">column-reverse</option>
            </select>
          </div>
          <div class="sp-field">
            <label class="sp-label" for="sp-align">{m.sp_align_items()}</label>
            <select
              id="sp-align"
              class="sp-select"
              value={activeStyles.alignItems ?? ''}
              onchange={(e) => setStyle('alignItems', e.currentTarget.value)}
            >
              <option value="">{m.pp_inherited()}</option>
              <option value="stretch">stretch</option>
              <option value="flex-start">start</option>
              <option value="center">center</option>
              <option value="flex-end">end</option>
            </select>
          </div>
        </div>

        <div class="sp-field">
          <label class="sp-label" for="sp-justify">{m.sp_justify()}</label>
          <select
            id="sp-justify"
            class="sp-select"
            value={activeStyles.justifyContent ?? ''}
            onchange={(e) => setStyle('justifyContent', e.currentTarget.value)}
          >
            <option value="">{m.pp_inherited()}</option>
            <option value="flex-start">start</option>
            <option value="center">center</option>
            <option value="flex-end">end</option>
            <option value="space-between">space-between</option>
            <option value="space-around">space-around</option>
          </select>
        </div>
      {/if}

      <div class="sp-two-col">
        <div class="sp-field">
          <label class="sp-label" for="sp-width">{m.sp_width()}</label>
          <input
            id="sp-width"
            type="text"
            class="sp-input"
            value={activeStyles.width ?? ''}
            placeholder="100%"
            oninput={(e) => setStyle('width', e.currentTarget.value)}
          />
        </div>
        <div class="sp-field">
          <label class="sp-label" for="sp-max-width">{m.sp_max_width()}</label>
          <input
            id="sp-max-width"
            type="text"
            class="sp-input"
            value={activeStyles.maxWidth ?? ''}
            placeholder="1200px"
            oninput={(e) => setStyle('maxWidth', e.currentTarget.value)}
          />
        </div>
      </div>

      <div class="sp-two-col">
        <div class="sp-field">
          <label class="sp-label" for="sp-min-height">{m.sp_min_height()}</label>
          <input
            id="sp-min-height"
            type="text"
            class="sp-input"
            value={activeStyles.minHeight ?? ''}
            placeholder="320px"
            oninput={(e) => setStyle('minHeight', e.currentTarget.value)}
          />
        </div>
        <div class="sp-field">
          <label class="sp-label" for="sp-overflow">{m.sp_overflow()}</label>
          <select
            id="sp-overflow"
            class="sp-select"
            value={activeStyles.overflow ?? ''}
            onchange={(e) => setStyle('overflow', e.currentTarget.value)}
          >
            <option value="">{m.pp_inherited()}</option>
            <option value="visible">visible</option>
            <option value="hidden">hidden</option>
            <option value="auto">auto</option>
          </select>
        </div>
      </div>

      <div class="sp-field">
        <label class="sp-label" for="sp-position">{m.sp_position()}</label>
        <select
          id="sp-position"
          class="sp-select"
          value={activeStyles.position ?? ''}
          onchange={(e) => setStyle('position', e.currentTarget.value)}
        >
          <option value="">{m.pp_inherited()}</option>
          <option value="relative">relative</option>
          <option value="sticky">sticky</option>
        </select>
      </div>
    </div>
  </details>

  <!-- Section Typographie -->
  <details class="sp-sec">
    <summary>{m.sp_sec_typography()}</summary>
    <div class="sp-body">
      <div class="sp-field">
        <span class="sp-label">{m.pp_text_align()}</span>
        <div class="sp-preset-row">
          {#each alignOptions as opt}
            <button
              type="button"
              class="sp-preset"
              class:active={(activeStyles.textAlign ?? '') === opt.value}
              onclick={() => setStyle('textAlign', opt.value)}
            >
              {opt.label()}
            </button>
          {/each}
        </div>
      </div>

      <div class="sp-field">
        <label class="sp-label" for="sp-font-family">{m.sp_font_family()}</label>
        <select
          id="sp-font-family"
          class="sp-select"
          value={activeStyles.fontFamily ?? ''}
          onchange={(e) => setStyle('fontFamily', e.currentTarget.value)}
        >
          <option value="">{m.pp_inherited()}</option>
          <option value="var(--site-font-heading)">{m.sp_font_heading()}</option>
          <option value="var(--site-font-body)">{m.sp_font_body()}</option>
          <option value="ui-monospace, SFMono-Regular, monospace">{m.sp_font_mono()}</option>
        </select>
      </div>

      <div class="sp-two-col">
        <div class="sp-field">
          <label class="sp-label" for="sp-font-size">{m.pp_font_size()}</label>
          <input
            id="sp-font-size"
            type="text"
            class="sp-input"
            value={activeStyles.fontSize ?? ''}
            placeholder="1.125rem"
            oninput={(e) => setStyle('fontSize', e.currentTarget.value)}
          />
        </div>
        <div class="sp-field">
          <label class="sp-label" for="sp-font-weight">{m.sp_font_weight()}</label>
          <select
            id="sp-font-weight"
            class="sp-select"
            value={activeStyles.fontWeight ?? ''}
            onchange={(e) => setStyle('fontWeight', e.currentTarget.value)}
          >
            <option value="">{m.pp_inherited()}</option>
            <option value="300">300</option>
            <option value="400">400</option>
            <option value="500">500</option>
            <option value="600">600</option>
            <option value="700">700</option>
            <option value="800">800</option>
          </select>
        </div>
      </div>

      <div class="sp-two-col">
        <div class="sp-field">
          <label class="sp-label" for="sp-line-height">{m.sp_line_height()}</label>
          <input
            id="sp-line-height"
            type="text"
            class="sp-input"
            value={activeStyles.lineHeight ?? ''}
            placeholder="1.5"
            oninput={(e) => setStyle('lineHeight', e.currentTarget.value)}
          />
        </div>
        <div class="sp-field">
          <label class="sp-label" for="sp-letter-spacing">{m.sp_letter_spacing()}</label>
          <input
            id="sp-letter-spacing"
            type="text"
            class="sp-input"
            value={activeStyles.letterSpacing ?? ''}
            placeholder="0.04em"
            oninput={(e) => setStyle('letterSpacing', e.currentTarget.value)}
          />
        </div>
      </div>

      <div class="sp-field">
        <label class="sp-label" for="sp-transform-case">{m.sp_text_transform()}</label>
        <select
          id="sp-transform-case"
          class="sp-select"
          value={activeStyles.textTransform ?? ''}
          onchange={(e) => setStyle('textTransform', e.currentTarget.value)}
        >
          <option value="">{m.pp_inherited()}</option>
          <option value="none">normal</option>
          <option value="uppercase">UPPERCASE</option>
          <option value="capitalize">Capitalize</option>
        </select>
      </div>

      <div class="sp-field">
        <label class="sp-label" for="sp-color">{m.pp_text_color()}</label>
        <div class="sp-color-row">
          <input
            type="color"
            class="sp-color-picker"
            value={activeStyles.color?.startsWith('#') ? activeStyles.color : '#111111'}
            oninput={(e) => setStyle('color', e.currentTarget.value)}
          />
          <input
            id="sp-color"
            type="text"
            class="sp-input"
            value={activeStyles.color ?? ''}
            placeholder={m.pp_inherited()}
            oninput={(e) => setStyle('color', e.currentTarget.value)}
          />
        </div>
      </div>
    </div>
  </details>

  <!-- Section Effets & Transitions -->
  <details class="sp-sec">
    <summary>{m.sp_sec_effects()}</summary>
    <div class="sp-body">
      <div class="sp-field">
        <label class="sp-label" for="sp-transition">{m.sp_transition()}</label>
        <select
          id="sp-transition"
          class="sp-select"
          value={activeStyles.transition ?? ''}
          onchange={(e) => setStyle('transition', e.currentTarget.value)}
        >
          <option value="">{m.pp_none()}</option>
          <option value="all 150ms ease">150ms ease</option>
          <option value="all 250ms ease">250ms ease</option>
          <option value="all 400ms cubic-bezier(0.22, 1, 0.36, 1)">400ms smooth</option>
        </select>
      </div>

      <div class="sp-field">
        <label class="sp-label" for="sp-transform">{m.sp_transform()}</label>
        <input
          id="sp-transform"
          type="text"
          class="sp-input"
          value={activeStyles.transform ?? ''}
          placeholder="translateY(-4px)"
          oninput={(e) => setStyle('transform', e.currentTarget.value)}
        />
      </div>
    </div>
  </details>

  <!-- Section Animation d'apparition au scroll -->
  <details class="sp-sec">
    <summary>{m.sp_sec_animation()}</summary>
    <div class="sp-body">
      <div class="sp-field">
        <label class="sp-label" for="sp-anim-type">{m.sp_anim_type()}</label>
        <select
          id="sp-anim-type"
          class="sp-select"
          value={block.animation?.type ?? 'none'}
          onchange={(e) => {
            const type = e.currentTarget.value as BlockAnimationType;
            if (type === 'none') {
              onUpdateBlock({ animation: undefined });
            } else {
              onUpdateBlock({
                animation: {
                  type,
                  durationMs: block.animation?.durationMs ?? 550,
                  delayMs: block.animation?.delayMs ?? 0
                }
              });
            }
          }}
        >
          <option value="none">{m.pp_none()}</option>
          <option value="fade-in">{m.sp_anim_fade()}</option>
          <option value="slide-up">{m.sp_anim_slide_up()}</option>
          <option value="slide-left">{m.sp_anim_slide_left()}</option>
          <option value="slide-right">{m.sp_anim_slide_right()}</option>
          <option value="scale-in">{m.sp_anim_scale()}</option>
        </select>
      </div>

      {#if block.animation?.type && block.animation.type !== 'none'}
        <div class="sp-two-col">
          <div class="sp-field">
            <label class="sp-label" for="sp-anim-dur">{m.sp_anim_duration()}</label>
            <input
              id="sp-anim-dur"
              type="number"
              class="sp-input"
              min="100"
              max="3000"
              step="50"
              value={block.animation.durationMs ?? 550}
              oninput={(e) =>
                onUpdateBlock({
                  animation: {
                    type: block.animation!.type,
                    durationMs: Number(e.currentTarget.value) || 550,
                    delayMs: block.animation?.delayMs ?? 0
                  }
                })}
            />
          </div>
          <div class="sp-field">
            <label class="sp-label" for="sp-anim-delay">{m.sp_anim_delay()}</label>
            <input
              id="sp-anim-delay"
              type="number"
              class="sp-input"
              min="0"
              max="2000"
              step="50"
              value={block.animation.delayMs ?? 0}
              oninput={(e) =>
                onUpdateBlock({
                  animation: {
                    type: block.animation!.type,
                    durationMs: block.animation?.durationMs ?? 550,
                    delayMs: Number(e.currentTarget.value) || 0
                  }
                })}
            />
          </div>
        </div>
      {/if}
    </div>
  </details>

  {#if hasActiveValues}
    <button type="button" class="sp-reset" onclick={resetCurrentView}>
      <RotateCcw size={12} />
      <span>{m.sp_reset_view()}</span>
    </button>
  {/if}
</div>

<style>
  .sp-root {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .sp-device-bar {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 4px;
    padding: 3px;
    border-radius: 9px;
    background: var(--lf-surface, #f1f5f9);
    border: 1px solid var(--lf-border, #e2e8f0);
  }

  .sp-dev-btn {
    position: relative;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 4px;
    padding: 6px 4px;
    border: 0;
    border-radius: 6px;
    background: transparent;
    color: var(--lf-muted, #64748b);
    font-size: 11px;
    font-weight: 500;
    cursor: pointer;
  }

  .sp-dev-btn.active {
    background: var(--lf-bg, #ffffff);
    color: var(--lf-ink, #0f172a);
    box-shadow: 0 1px 2px rgba(15, 23, 42, 0.08);
  }

  .sp-dot {
    width: 6px;
    height: 6px;
    border-radius: 999px;
    background: var(--lf-accent, #2563eb);
    display: inline-block;
  }

  .sp-context-row {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .sp-state-tabs {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 4px;
  }

  .sp-pill {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 5px;
    padding: 5px 8px;
    border: 1px solid var(--lf-border, #e2e8f0);
    border-radius: 7px;
    background: var(--lf-bg, #ffffff);
    color: var(--lf-muted, #64748b);
    font-size: 11px;
    font-weight: 500;
    cursor: pointer;
  }

  .sp-pill.active {
    border-color: var(--lf-accent, #2563eb);
    color: var(--lf-ink, #0f172a);
    background: var(--lf-surface, #f8fafc);
  }

  .sp-hide-toggle {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 11px;
    color: var(--lf-muted, #64748b);
    cursor: pointer;
  }

  .sp-sec {
    border: 1px solid var(--lf-border, #e2e8f0);
    border-radius: 9px;
    background: var(--lf-bg, #ffffff);
    overflow: hidden;
  }

  .sp-sec summary {
    padding: 9px 11px;
    font-size: 12px;
    font-weight: 600;
    color: var(--lf-ink, #0f172a);
    cursor: pointer;
    user-select: none;
    list-style: none;
  }

  .sp-sec summary::-webkit-details-marker {
    display: none;
  }

  .sp-body {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 0 11px 11px;
    border-top: 1px solid var(--lf-border, #e2e8f0);
    padding-top: 10px;
  }

  .sp-field {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .sp-two-col {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 8px;
  }

  .sp-label {
    font-size: 11px;
    font-weight: 500;
    color: var(--lf-muted, #64748b);
  }

  .sp-input,
  .sp-select {
    width: 100%;
    min-width: 0;
    padding: 6px 8px;
    border: 1px solid var(--lf-border, #e2e8f0);
    border-radius: 6px;
    background: var(--lf-bg, #ffffff);
    color: var(--lf-ink, #0f172a);
    font-size: 12px;
  }

  .sp-preset-grid {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
  }

  .sp-preset-row {
    display: flex;
    gap: 4px;
  }

  .sp-preset {
    flex: 1;
    min-width: 44px;
    padding: 5px 6px;
    border: 1px solid var(--lf-border, #e2e8f0);
    border-radius: 6px;
    background: var(--lf-surface, #f8fafc);
    color: var(--lf-ink, #0f172a);
    font-size: 11px;
    cursor: pointer;
    text-align: center;
  }

  .sp-preset.active {
    border-color: var(--lf-accent, #2563eb);
    background: rgba(37, 99, 235, 0.08);
    color: var(--lf-accent, #2563eb);
    font-weight: 600;
  }

  .sp-swatches {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    align-items: center;
  }

  .sp-swatch {
    position: relative;
    width: 24px;
    height: 24px;
    border-radius: 999px;
    border: 1px solid var(--lf-border, #cbd5e1);
    cursor: pointer;
    padding: 0;
    overflow: hidden;
  }

  .sp-swatch.active {
    box-shadow: 0 0 0 2px #ffffff, 0 0 0 4px var(--lf-accent, #2563eb);
  }

  .sp-swatch-none {
    position: absolute;
    inset: 0;
    background: linear-gradient(
      135deg,
      transparent 44%,
      #ef4444 45%,
      #ef4444 55%,
      transparent 56%
    );
  }

  .sp-swatch-custom {
    background: conic-gradient(#ef4444, #f59e0b, #10b981, #3b82f6, #8b5cf6, #ef4444);
  }

  .sp-swatch-custom input {
    opacity: 0;
    width: 100%;
    height: 100%;
    cursor: pointer;
  }

  .sp-color-row {
    display: flex;
    gap: 6px;
    align-items: center;
  }

  .sp-color-picker {
    width: 30px;
    height: 30px;
    padding: 2px;
    border: 1px solid var(--lf-border, #e2e8f0);
    border-radius: 6px;
    background: transparent;
    cursor: pointer;
  }

  .sp-reset {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 5px;
    width: 100%;
    padding: 7px 10px;
    border: 1px solid var(--lf-border, #e2e8f0);
    border-radius: 7px;
    background: transparent;
    color: var(--lf-muted, #64748b);
    font-size: 11px;
    cursor: pointer;
  }

  .sp-reset:hover {
    color: #dc2626;
    border-color: #fecaca;
  }
</style>
