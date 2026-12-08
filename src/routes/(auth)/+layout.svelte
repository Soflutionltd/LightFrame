<!--
  LIGHTFRAME — Auth layout (light theme, centered card)
-->
<script lang="ts">
  import '#lib/styles/admin.css';
  import type { Snippet } from 'svelte';
  import AdminChrome from '#lib/components/app/AdminChrome.svelte';
  import BrandHead from '#lib/components/brand/BrandHead.svelte';
  import LightframeLogo from '#lib/components/brand/LightframeLogo.svelte';
  import { m } from '#lib/paraglide/messages.js';

  let { children }: { children: Snippet } = $props();
</script>

<BrandHead />
<AdminChrome />

<div class="auth-shell lf-ambient">
  <div class="auth-card">
    <a href="/" class="auth-brand" aria-label={m.common_home_link()}>
      <LightframeLogo height={34} aria-hidden="true" />
    </a>
    {@render children()}
  </div>
</div>

<style>
  .auth-shell {
    min-height: 100vh;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 48px 24px;
  }

  .auth-card {
    width: 100%;
    max-width: 440px;
    padding: 40px 36px;
    background: var(--glass-bg-active);
    -webkit-backdrop-filter: blur(40px) saturate(190%);
    backdrop-filter: blur(40px) saturate(190%);
    border: 1px solid var(--glass-border);
    border-radius: var(--radius-2xl);
    box-shadow:
      var(--shadow-xl),
      inset 0 1px 0 var(--glass-highlight);
  }

  .auth-brand {
    display: flex;
    justify-content: center;
    margin-bottom: 32px;
    color: var(--color-text-primary);
    text-decoration: none;
  }
</style>
