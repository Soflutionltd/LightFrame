<!-- LIGHTFRAME - Erreur sur une page de connexion ou d'invitation. -->
<script lang="ts">
  import AdminError from '#lib/components/app/AdminError.svelte';
  import { m } from '#lib/paraglide/messages.js';
</script>

<AdminError href="/login" label={m.auth_back_to_sign_in()} />
