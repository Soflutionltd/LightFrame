/**
 * LIGHTFRAME — Mentions `@utilisateur` dans les commentaires éditoriaux.
 *
 * Partagé entre le serveur (résolution des destinataires d'alerte) et le navigateur
 * (autocomplétion `@` et mise en relief sûre sans injection HTML).
 */

export interface MentionCandidate {
	userId: string;
	name: string;
	username?: string | null;
	email: string;
}

export interface MentionableMember {
	id: string;
	name: string;
	handle: string;
}

export interface CommentBodySegment {
	text: string;
	isMention: boolean;
}

export interface ActiveMention {
	/** Position de départ du caractère `@` dans le texte. */
	start: number;
	/** Position actuelle du curseur. */
	end: number;
	/** Texte saisi après `@` (sans le `@`). */
	query: string;
}

const MAX_RECIPIENTS_PER_COMMENT = 10;

function stripDiacritics(value: string): string {
	return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

/** Normalise une chaîne pour la comparaison souple de mention (minuscules, ASCII, tirets). */
export function normalizeMentionKey(value: string): string {
	return stripDiacritics(value)
		.toLowerCase()
		.trim()
		.replace(/[^a-z0-9._-]+/g, '-')
		.replace(/^-+|-+$/g, '');
}

/** Identifiant `@handle` court et stable pour un membre (sans exposer son adresse complète). */
export function mentionHandle(member: Pick<MentionCandidate, 'name' | 'username' | 'email'>): string {
	const fromUsername = member.username ? normalizeMentionKey(member.username) : '';
	if (fromUsername.length >= 2) return fromUsername;
	const fromName = normalizeMentionKey(member.name);
	if (fromName.length >= 2) return fromName;
	const localPart = member.email.split('@')[0] ?? '';
	const fromEmail = normalizeMentionKey(localPart);
	if (fromEmail.length >= 2) return fromEmail;
	return 'membre';
}

/** Liste prête pour l'autocomplétion `@` dans l'éditeur (handles uniques, sans e-mail). */
export function toMentionableMembers(members: readonly MentionCandidate[]): MentionableMember[] {
	const used = new Set<string>();
	return members.map((member) => {
		const base = mentionHandle(member);
		let handle = base;
		let suffix = 2;
		while (used.has(handle)) {
			handle = `${base}-${suffix}`;
			suffix += 1;
		}
		used.add(handle);
		return { id: member.userId, name: member.name, handle };
	});
}

const MENTION_PATTERN = /(^|[\s([{,;:\u00a0])@(?:"([^"\n]{2,64})"|([\p{L}\p{N}][\p{L}\p{N}._-]{1,63}))/gu;

/** Extrait les jetons `@handle` ou `@"Prénom Nom"` d'un commentaire (ignore les adresses e-mail). */
export function extractMentionTokens(body: string): string[] {
	const tokens: string[] = [];
	const seen = new Set<string>();
	for (const match of body.matchAll(MENTION_PATTERN)) {
		const raw = (match[2] ?? match[3] ?? '').trim();
		const normalized = normalizeMentionKey(raw);
		if (!normalized || seen.has(normalized)) continue;
		seen.add(normalized);
		tokens.push(normalized);
	}
	return tokens;
}

/** Découpe le corps d'un commentaire en texte brut et segments `@mention` pour l'affichage sûr. */
export function splitCommentMentions(body: string): CommentBodySegment[] {
	const segments: CommentBodySegment[] = [];
	let cursor = 0;
	for (const match of body.matchAll(MENTION_PATTERN)) {
		const fullStart = match.index ?? 0;
		const prefix = match[1] ?? '';
		const mentionStart = fullStart + prefix.length;
		const mentionEnd = fullStart + match[0].length;
		if (mentionStart > cursor) {
			segments.push({ text: body.slice(cursor, mentionStart), isMention: false });
		}
		segments.push({ text: body.slice(mentionStart, mentionEnd), isMention: true });
		cursor = mentionEnd;
	}
	if (cursor < body.length) {
		segments.push({ text: body.slice(cursor), isMention: false });
	}
	return segments.length > 0 ? segments : [{ text: body, isMention: false }];
}

/** Détecte une mention `@...` en cours de saisie juste avant `cursor` dans un champ texte. */
export function activeMentionAt(text: string, cursor: number): ActiveMention | null {
	if (cursor < 1 || cursor > text.length) return null;
	const before = text.slice(0, cursor);
	const match = before.match(/(?:^|[\s([{,;:\u00a0])@([\p{L}\p{N}._-]{0,40})$/u);
	if (!match) return null;
	const query = match[1] ?? '';
	const start = cursor - query.length - 1;
	return { start, end: cursor, query };
}

/** Filtre les membres mentionnables selon ce qui est tapé après `@`. */
export function filterMentionableMembers(
	members: readonly MentionableMember[],
	query: string,
	limit = 6
): MentionableMember[] {
	const needle = normalizeMentionKey(query);
	if (!needle) return members.slice(0, limit);
	const matches = members.filter((member) => {
		const normalizedName = normalizeMentionKey(member.name);
		return member.handle.includes(needle) || normalizedName.includes(needle);
	});
	return matches.slice(0, limit);
}

/** Insère `@handle ` à la place de la mention active et rend le texte + la nouvelle position du curseur. */
export function insertMention(
	text: string,
	active: ActiveMention,
	handle: string
): { value: string; cursor: number } {
	const inserted = `@${handle} `;
	const value = `${text.slice(0, active.start)}${inserted}${text.slice(active.end)}`;
	return { value, cursor: active.start + inserted.length };
}

export interface CommentRecipientPlan {
	mentioned: MentionCandidate[];
	participants: MentionCandidate[];
}

/**
 * Détermine qui doit recevoir une alerte e-mail pour un commentaire :
 *   - `mentioned` : les membres nommément cités via `@...` (hors auteur) ;
 *   - `participants` : les autres membres déjà présents dans le fil (sur une réponse) ou le
 *     propriétaire du site (pour un commentaire laissé par un relecteur externe).
 */
export function resolveCommentRecipients(options: {
	body: string;
	members: readonly MentionCandidate[];
	authorId?: string | null;
	participantIds?: readonly string[];
	fallbackOwnerId?: string | null;
}): CommentRecipientPlan {
	const tokens = new Set(extractMentionTokens(options.body));
	const mentionables = toMentionableMembers(options.members);
	const handleByUserId = new Map(mentionables.map((item) => [item.id, item.handle]));
	const memberById = new Map(options.members.map((member) => [member.userId, member]));

	const mentioned: MentionCandidate[] = [];
	const seen = new Set<string>();
	if (options.authorId) seen.add(options.authorId);

	// 1) Correspondance exacte sur le handle unique attribué à chaque membre (évite d'alerter
	// un homonyme quand la mention vient de l'autocomplétion `@elodie-martin` vs `@elodie-martin-2`).
	const remainingTokens = new Set(tokens);
	for (const member of options.members) {
		const handle = handleByUserId.get(member.userId);
		if (!handle || !remainingTokens.has(handle)) continue;
		remainingTokens.delete(handle);
		if (seen.has(member.userId) || !member.email) continue;
		seen.add(member.userId);
		mentioned.push(member);
		if (mentioned.length >= MAX_RECIPIENTS_PER_COMMENT) break;
	}

	// 2) Correspondance souple (nom, prénom, identifiant, début d'adresse) pour les mentions saisies à la main.
	if (remainingTokens.size > 0 && mentioned.length < MAX_RECIPIENTS_PER_COMMENT) {
		for (const member of options.members) {
			if (seen.has(member.userId) || !member.email) continue;
			const aliases = new Set<string>([
				normalizeMentionKey(member.name),
				normalizeMentionKey(member.name.split(/\s+/)[0] ?? ''),
				member.username ? normalizeMentionKey(member.username) : '',
				normalizeMentionKey(member.email.split('@')[0] ?? '')
			]);
			aliases.delete('');
			let matched = false;
			for (const alias of aliases) {
				if (remainingTokens.has(alias)) {
					matched = true;
					break;
				}
			}
			if (matched) {
				seen.add(member.userId);
				mentioned.push(member);
				if (mentioned.length >= MAX_RECIPIENTS_PER_COMMENT) break;
			}
		}
	}

	const participants: MentionCandidate[] = [];
	const remainingBudget = () => MAX_RECIPIENTS_PER_COMMENT - mentioned.length - participants.length;

	for (const participantId of options.participantIds ?? []) {
		if (remainingBudget() <= 0) break;
		if (seen.has(participantId)) continue;
		const member = memberById.get(participantId);
		if (!member || !member.email) continue;
		seen.add(participantId);
		participants.push(member);
	}

	if (options.fallbackOwnerId && remainingBudget() > 0 && !seen.has(options.fallbackOwnerId)) {
		const owner = memberById.get(options.fallbackOwnerId);
		if (owner && owner.email) {
			seen.add(owner.userId);
			participants.push(owner);
		}
	}

	return { mentioned, participants };
}
