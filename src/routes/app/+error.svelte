<!-- LIGHTFRAME - Erreur dans l'administration. -->
<script lang="ts">
  import { page } from '$app/state';
  import AdminError from '#lib/components/app/AdminError.svelte';
  import { m } from '#lib/paraglide/messages.js';
</script>

<AdminError href={page.data.monoSite ? '/admin' : '/app'} label={m.common_back_to_admin()} />
