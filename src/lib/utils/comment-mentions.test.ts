import { describe, expect, it } from 'vitest';
import {
	activeMentionAt,
	extractMentionTokens,
	filterMentionableMembers,
	insertMention,
	resolveCommentRecipients,
	splitCommentMentions,
	toMentionableMembers,
	type MentionCandidate
} from './comment-mentions';

const MEMBERS: MentionCandidate[] = [
	{ userId: 'u1', name: 'Camille Laurent', username: 'camille', email: 'camille@exemple.fr' },
	{ userId: 'u2', name: 'Élodie Martin', username: null, email: 'elodie@exemple.fr' },
	{ userId: 'u3', name: 'Élodie Martin', username: null, email: 'elodie.m@exemple.fr' }
];

describe('comment-mentions', () => {
	it('génère des handles uniques sans exposer d’adresse e-mail', () => {
		expect(toMentionableMembers(MEMBERS)).toEqual([
			{ id: 'u1', name: 'Camille Laurent', handle: 'camille' },
			{ id: 'u2', name: 'Élodie Martin', handle: 'elodie-martin' },
			{ id: 'u3', name: 'Élodie Martin', handle: 'elodie-martin-2' }
		]);
	});

	it('extrait les mentions sans confondre avec une adresse e-mail', () => {
		expect(extractMentionTokens('Peux-tu voir @camille ? Écrire à contact@exemple.fr sinon @"Élodie Martin".')).toEqual([
			'camille',
			'elodie-martin'
		]);
	});

	it('découpe un texte en segments sûrs pour la mise en relief', () => {
		expect(splitCommentMentions('Bonjour @camille, merci !')).toEqual([
			{ text: 'Bonjour ', isMention: false },
			{ text: '@camille', isMention: true },
			{ text: ', merci !', isMention: false }
		]);
	});

	it('détecte et complète une mention en cours de frappe', () => {
		const text = 'À vérifier avec @elo';
		const active = activeMentionAt(text, text.length);
		expect(active).toEqual({ start: 16, end: 20, query: 'elo' });
		const filtered = filterMentionableMembers(toMentionableMembers(MEMBERS), active!.query);
		expect(filtered.map((m) => m.handle)).toEqual(['elodie-martin', 'elodie-martin-2']);
		expect(insertMention(text, active!, 'elodie-martin')).toEqual({
			value: 'À vérifier avec @elodie-martin ',
			cursor: 31
		});
	});

	it('résout mentions et participants sans notifier l’auteur ni dupliquer', () => {
		const plan = resolveCommentRecipients({
			body: 'Merci @camille et @elodie-martin',
			members: MEMBERS,
			authorId: 'u1',
			participantIds: ['u1', 'u2', 'u3']
		});
		expect(plan.mentioned.map((m) => m.userId)).toEqual(['u2']);
		expect(plan.participants.map((m) => m.userId)).toEqual(['u3']);
	});

	it('notifie le propriétaire par défaut sur un commentaire de relecteur externe', () => {
		const plan = resolveCommentRecipients({
			body: 'Le titre mériterait d’être raccourci.',
			members: MEMBERS,
			authorId: null,
			fallbackOwnerId: 'u1'
		});
		expect(plan.mentioned).toEqual([]);
		expect(plan.participants.map((m) => m.userId)).toEqual(['u1']);
	});
});
