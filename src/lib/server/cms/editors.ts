/**
 * LIGHTFRAME — Nom des comptes cités dans l'historique et à la publication.
 * Les comptes vivent dans la base d'authentification (AUTH_DB), pas dans celle du contenu.
 *
 * Une écriture faite par un assistant IA est signée d'un identifiant à part, qui garde le compte
 * pour lequel il agit : l'historique dit alors « Claude, assistant IA de Ana », pas « Ana ».
 */

import { env } from 'cloudflare:workers';
import type { D1Like } from '#lib/db/d1-adapter.js';
import type { PageEditor } from '#lib/types/page.js';
import { m } from '#lib/paraglide/messages.js';

const ASSISTANT_PREFIX = 'assistant:';
const MAX_ASSISTANT_NAME = 60;

/** Signature d'une écriture faite par l'assistant `clientId` pour le compte `userId`. */
export function assistantEditorId(userId: string, clientId: string): string {
	return `${ASSISTANT_PREFIX}${userId}:${clientId}`;
}

/** Compte et assistant d'une signature d'assistant, ou `null` pour un compte ordinaire. */
export function parseAssistantEditorId(id: string): { userId: string; clientId: string } | null {
	if (!id.startsWith(ASSISTANT_PREFIX)) return null;
	// Un identifiant de compte ne contient pas de deux-points ; celui d'un assistant peut être une adresse.
	const rest = id.slice(ASSISTANT_PREFIX.length);
	const cut = rest.indexOf(':');
	if (cut <= 0 || cut === rest.length - 1) return null;
	return { userId: rest.slice(0, cut), clientId: rest.slice(cut + 1) };
}

async function namesIn(auth: D1Like, table: 'user' | 'oauthClient', key: 'id' | 'clientId', ids: string[]): Promise<Map<string, string>> {
	const names = new Map<string, string>();
	if (ids.length === 0) return names;
	const columns = table === 'user' ? 'id AS key, name, email AS fallback' : `clientId AS key, name, NULL AS fallback`;
	const { results } = await auth
		.prepare(`SELECT ${columns} FROM ${table} WHERE ${key} IN (${ids.map(() => '?').join(', ')})`)
		.bind(...ids)
		.all<{ key: string; name: string | null; fallback: string | null }>();
	for (const row of results ?? []) {
		const name = row.name?.trim() || row.fallback || '';
		if (name) names.set(row.key, name);
	}
	return names;
}

/**
 * Nom affiché de chaque auteur encore existant ; un compte supprimé est absent du résultat. Un
 * assistant dont le compte a disparu reste nommé : l'écriture a bien été faite par lui.
 */
export async function editorNamesFrom(auth: D1Like, ids: string[]): Promise<Map<string, PageEditor>> {
	const unique = [...new Set(ids)];
	const names = new Map<string, PageEditor>();
	if (unique.length === 0) return names;
	const assistants = new Map<string, { userId: string; clientId: string }>();
	for (const id of unique) {
		const parsed = parseAssistantEditorId(id);
		if (parsed) assistants.set(id, parsed);
	}
	const accountIds = [...new Set([...unique.filter((id) => !assistants.has(id)), ...[...assistants.values()].map((entry) => entry.userId)])];
	const clientIds = [...new Set([...assistants.values()].map((entry) => entry.clientId))];
	const [accounts, clients] = await Promise.all([
		namesIn(auth, 'user', 'id', accountIds),
		// Une instance sans la table des assistants connectés nomme quand même les comptes.
		clientIds.length > 0 ? namesIn(auth, 'oauthClient', 'clientId', clientIds).catch(() => new Map<string, string>()) : new Map<string, string>()
	]);
	for (const id of unique) {
		const assistant = assistants.get(id);
		if (!assistant) {
			const name = accounts.get(id);
			if (name) names.set(id, { id, name });
			continue;
		}
		const label = (clients.get(assistant.clientId) ?? m.hist_assistant_unnamed()).slice(0, MAX_ASSISTANT_NAME);
		const user = accounts.get(assistant.userId);
		names.set(id, { id, name: user ? m.hist_assistant_for({ assistant: label, user }) : m.hist_assistant({ assistant: label }), assistant: true });
	}
	return names;
}

export async function editorNames(ids: string[]): Promise<Map<string, PageEditor>> {
	if (ids.length === 0) return new Map();
	const auth = env.AUTH_DB;
	if (!auth) throw new Error('Noms des auteurs indisponibles : cette instance n’a pas de base de comptes (AUTH_DB).');
	return editorNamesFrom(auth, ids);
}
