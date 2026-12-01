<!--
  LIGHTFRAME — OAuth / legacy callback URL: Better Auth uses /api/auth/* internally
-->
<script lang="ts">
  import { browser } from '$app/env';
  import { goto } from '$app/navigation';
  import { m } from '#lib/paraglide/messages.js';

  $effect(() => {
    if (browser) void goto('/app');
  });
</script>

<svelte:head>
  <title>{m.auth_redirecting()} | Lightframe</title>
</svelte:head>

<p class="msg">{m.auth_redirecting()}</p>

<style>
  .msg {
    margin: 0;
    padding: 48px 16px;
    text-align: center;
    font-size: 0.9375rem;
    color: var(--color-text-secondary);
  }
</style>
