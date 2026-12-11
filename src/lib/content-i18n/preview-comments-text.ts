/**
 * LIGHTFRAME — Textes des commentaires laissés depuis l'aperçu, dans les 7 langues de site.
 *
 * À part des textes publics : ce fichier n'est chargé qu'avec le panneau de l'aperçu, jamais
 * par les visiteurs du site en ligne.
 */
import type { POPULAR_CONTENT_LANGS } from './lang.js';

type CorePublicLang = (typeof POPULAR_CONTENT_LANGS)[number];

const TEXTS = {
	title: { fr: 'Commentaires', en: 'Comments', de: 'Kommentare', it: 'Commenti', es: 'Comentarios', pt: 'Comentários', nl: 'Opmerkingen' },
	openCount: {
		fr: 'Commentaires ouverts : {count}',
		en: 'Open comments: {count}',
		de: 'Offene Kommentare: {count}',
		it: 'Commenti aperti: {count}',
		es: 'Comentarios abiertos: {count}',
		pt: 'Comentários abertos: {count}',
		nl: 'Open opmerkingen: {count}'
	},
	pick: {
		fr: 'Commenter un élément',
		en: 'Comment on an element',
		de: 'Element kommentieren',
		it: 'Commentare un elemento',
		es: 'Comentar un elemento',
		pt: 'Comentar um elemento',
		nl: 'Reageren op een element'
	},
	pickHint: {
		fr: 'Cliquez sur l’élément à commenter. Échap pour annuler.',
		en: 'Click the element to comment on. Press Escape to cancel.',
		de: 'Klicken Sie auf das Element, das Sie kommentieren möchten. Esc bricht ab.',
		it: 'Fare clic sull’elemento da commentare. Esc per annullare.',
		es: 'Haga clic en el elemento que desea comentar. Esc para cancelar.',
		pt: 'Clique no elemento a comentar. Esc para cancelar.',
		nl: 'Klik op het element waarop u wilt reageren. Esc om te annuleren.'
	},
	onPage: { fr: 'Toute la page', en: 'Whole page', de: 'Ganze Seite', it: 'Tutta la pagina', es: 'Toda la página', pt: 'Toda a página', nl: 'Hele pagina' },
	onBlock: {
		fr: 'Un élément de la page',
		en: 'An element of the page',
		de: 'Ein Element der Seite',
		it: 'Un elemento della pagina',
		es: 'Un elemento de la página',
		pt: 'Um elemento da página',
		nl: 'Een element van de pagina'
	},
	show: { fr: 'Voir l’élément', en: 'Show the element', de: 'Element anzeigen', it: 'Mostra l’elemento', es: 'Ver el elemento', pt: 'Ver o elemento', nl: 'Element tonen' },
	gone: { fr: 'Élément supprimé', en: 'Element removed', de: 'Element entfernt', it: 'Elemento rimosso', es: 'Elemento eliminado', pt: 'Elemento removido', nl: 'Element verwijderd' },
	placeholder: { fr: 'Votre remarque', en: 'Your comment', de: 'Ihr Kommentar', it: 'Scrivere un commento', es: 'Su comentario', pt: 'O seu comentário', nl: 'Uw opmerking' },
	send: { fr: 'Envoyer', en: 'Send', de: 'Senden', it: 'Invia', es: 'Enviar', pt: 'Enviar', nl: 'Verzenden' },
	reply: { fr: 'Répondre', en: 'Reply', de: 'Antworten', it: 'Rispondi', es: 'Responder', pt: 'Responder', nl: 'Beantwoorden' },
	resolve: {
		fr: 'Marquer comme réglé',
		en: 'Mark as resolved',
		de: 'Als erledigt markieren',
		it: 'Segna come risolto',
		es: 'Marcar como resuelto',
		pt: 'Marcar como resolvido',
		nl: 'Markeren als opgelost'
	},
	cancel: { fr: 'Annuler', en: 'Cancel', de: 'Abbrechen', it: 'Annulla', es: 'Cancelar', pt: 'Cancelar', nl: 'Annuleren' },
	close: { fr: 'Fermer', en: 'Close', de: 'Schließen', it: 'Chiudi', es: 'Cerrar', pt: 'Fechar', nl: 'Sluiten' },
	none: {
		fr: 'Aucun commentaire ouvert sur cette page.',
		en: 'No open comments on this page.',
		de: 'Keine offenen Kommentare auf dieser Seite.',
		it: 'Nessun commento aperto su questa pagina.',
		es: 'No hay comentarios abiertos en esta página.',
		pt: 'Nenhum comentário aberto nesta página.',
		nl: 'Geen open opmerkingen op deze pagina.'
	},
	failed: {
		fr: 'Le commentaire n’a pas pu être enregistré.',
		en: 'The comment could not be saved.',
		de: 'Der Kommentar konnte nicht gespeichert werden.',
		it: 'Impossibile salvare il commento.',
		es: 'No se pudo guardar el comentario.',
		pt: 'Não foi possível guardar o comentário.',
		nl: 'De opmerking kon niet worden opgeslagen.'
	},
	unavailable: {
		fr: 'Les commentaires ne sont pas disponibles.',
		en: 'Comments are unavailable.',
		de: 'Kommentare sind nicht verfügbar.',
		it: 'I commenti non sono disponibili.',
		es: 'Los comentarios no están disponibles.',
		pt: 'Os comentários não estão disponíveis.',
		nl: 'Opmerkingen zijn niet beschikbaar.'
	},
	assistant: { fr: 'Assistant', en: 'Assistant', de: 'Assistent', it: 'Assistente', es: 'Asistente', pt: 'Assistente', nl: 'Assistent' },
	reviewer: { fr: 'Relecteur', en: 'Reviewer', de: 'Prüfer', it: 'Revisore', es: 'Revisor', pt: 'Revisor', nl: 'Beoordelaar' },
	reviewerName: { fr: 'Votre nom', en: 'Your name', de: 'Ihr Name', it: 'Il tuo nome', es: 'Tu nombre', pt: 'O seu nome', nl: 'Uw naam' },
	reviewerNamePlaceholder: {
		fr: 'Prénom ou nom (requis pour commenter)',
		en: 'First or full name (required to comment)',
		de: 'Vor- oder Nachname (zum Kommentieren erforderlich)',
		it: 'Nome o cognome (richiesto per commentare)',
		es: 'Nombre o apellidos (obligatorio para comentar)',
		pt: 'Nome (obrigatório para comentar)',
		nl: 'Voor- of achternaam (verplicht om te reageren)'
	},
	mentionSuggestions: {
		fr: 'Membres à mentionner',
		en: 'Members to mention',
		de: 'Mitglieder zum Erwähnen',
		it: 'Membri da menzionare',
		es: 'Miembros para mencionar',
		pt: 'Membros a mencionar',
		nl: 'Leden om te vermelden'
	}
} as const satisfies Record<string, Record<CorePublicLang, string>>;

export type PreviewCommentsTextKey = keyof typeof TEXTS;

/** Texte du panneau dans une langue de site (anglais à défaut pour les langues étendues), variables `{nom}` remplacées. */
export function previewCommentsText(
	lang: string,
	key: PreviewCommentsTextKey,
	values: Record<string, string | number> = {}
): string {
	const texts: Record<string, string> = TEXTS[key];
	return (texts[lang] ?? texts.en).replace(/\{(\w+)\}/g, (_, name: string) => String(values[name] ?? ''));
}
