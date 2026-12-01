/**
 * LIGHTFRAME - Travail pas encore arrivé au serveur, déclaré par les éditeurs ouverts.
 *
 * Sert à ne jamais recharger l'admin (nouvelle version installée) ni fermer l'onglet
 * pendant qu'une saisie attend encore d'être enregistrée.
 */

import { untrack } from 'svelte';

const sources = new Set<() => boolean>();
/** Change à chaque inscription ou départ, pour que `hasUnsavedWork` se recalcule. */
let generation = $state(0);

/** Écrit sans lire de façon suivie : un `$effect` qui s'inscrit ne dépend pas du compteur. */
function bumpGeneration(): void {
	generation = untrack(() => generation) + 1;
}

function warnBeforeLeaving(event: BeforeUnloadEvent): void {
	if (hasUnsavedWork()) event.preventDefault();
}

/**
 * Déclare une source de travail non enregistré (lue de façon réactive).
 * Renvoie la fonction qui la retire, à appeler quand l'éditeur se ferme.
 */
export function trackUnsavedWork(hasUnsaved: () => boolean): () => void {
	if (sources.size === 0) window.addEventListener('beforeunload', warnBeforeLeaving);
	sources.add(hasUnsaved);
	bumpGeneration();
	return () => {
		sources.delete(hasUnsaved);
		bumpGeneration();
		if (sources.size === 0) window.removeEventListener('beforeunload', warnBeforeLeaving);
	};
}

/** Vrai tant qu'un éditeur ouvert a une saisie pas encore enregistrée. */
export function hasUnsavedWork(): boolean {
	void generation;
	for (const hasUnsaved of sources) {
		if (hasUnsaved()) return true;
	}
	return false;
}
