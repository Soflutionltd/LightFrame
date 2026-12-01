import { overwriteGetLocale } from '#lib/paraglide/runtime.js';

// Les tests comparent des textes français : la langue ne dépend ni de la machine ni du navigateur simulé.
overwriteGetLocale(() => 'fr');
