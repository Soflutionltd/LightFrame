<!--
  LIGHTFRAME - Outils globaux de l'admin (palette de commandes, notifications).
  Monté par les layouts de l'administration, jamais par le layout racine : SvelteKit lie à chaque
  page la feuille de style d'un composant que son layout importe, même à la demande.
-->
<script lang="ts">
  import CommandPalette from './CommandPalette.svelte';
  import ConfirmDialog from './ConfirmDialog.svelte';
  import ToastContainer from './ToastContainer.svelte';
</script>

<CommandPalette />
<ConfirmDialog />
<ToastContainer />
