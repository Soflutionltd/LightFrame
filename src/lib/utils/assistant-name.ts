/**
 * Nom d'un assistant tel qu'il s'affiche sur la page d'accord.
 * Certains assistants ajoutent entre parenthèses le nom que la personne a donné à la connexion
 * (« Claude Code (mon-site) ») : la page nomme l'assistant, et dit déjà sur quel site il agira.
 */
export function assistantDisplayName(clientName: string | null | undefined): string | null {
	const name = clientName?.trim();
	if (!name) return null;
	const withoutLabel = name.replace(/\s*\([^()]*\)$/, '').trim();
	return withoutLabel || name;
}
