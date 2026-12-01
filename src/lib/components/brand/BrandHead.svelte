<!--
  LIGHTFRAME - Icônes de l'onglet et de l'écran d'accueil iOS, pour les pages de Lightframe seulement.
  Les sites publiés n'incluent pas ce composant : ils gardent leur propre identité.
-->
<script lang="ts">
  import favicon from '#lib/assets/favicon.svg';
  import appleTouchIcon from '#lib/assets/apple-touch-icon.png';
</script>

<svelte:head>
  <link rel="icon" type="image/svg+xml" href={favicon} />
  <link rel="apple-touch-icon" href={appleTouchIcon} />
</svelte:head>
