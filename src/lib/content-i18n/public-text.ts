/**
 * LIGHTFRAME — Textes fixes du site public, dans les 7 langues de site.
 *
 * Distincts des textes de l'administration (Paraglide) : ils suivent la langue de la page servie,
 * pas celle du compte connecté. La page publique fixe la langue dans un contexte Svelte ; les
 * composants affichés hors du site public (éditeur) retombent sur le français.
 */
import { getContext, setContext } from 'svelte';
import { EXTRA_CONTENT_LANGS, type CONTENT_LANGS } from './lang.js';

export type PublicLang = (typeof CONTENT_LANGS)[number];

const TEXTS = {
	print: ['Imprimer', 'Print', 'Drucken', 'Stampa', 'Imprimir', 'Imprimir', 'Afdrukken'],
	printCatalogue: ['Imprimer le catalogue', 'Print the catalogue', 'Katalog drucken', 'Stampa il catalogo', 'Imprimir el catálogo', 'Imprimir o catálogo', 'Catalogus afdrukken'],
	edit: ['Modifier', 'Edit', 'Bearbeiten', 'Modifica', 'Editar', 'Editar', 'Bewerken'],
	editPage: ['Modifier cette page', 'Edit this page', 'Diese Seite bearbeiten', 'Modifica questa pagina', 'Editar esta página', 'Editar esta página', 'Deze pagina bewerken'],
	previewBadge: ['Aperçu · brouillons non publiés', 'Preview · unpublished drafts', 'Vorschau · unveröffentlichte Entwürfe', 'Anteprima · bozze non pubblicate', 'Vista previa · borradores sin publicar', 'Pré-visualização · rascunhos não publicados', 'Voorbeeld · niet-gepubliceerde concepten'],
	previewLive: ['en direct', 'live', 'live', 'in diretta', 'en directo', 'em direto', 'live'],
	previewDevices: ['Taille d’écran de l’aperçu', 'Preview screen size', 'Bildschirmgröße der Vorschau', 'Dimensione dello schermo dell’anteprima', 'Tamaño de pantalla de la vista previa', 'Tamanho do ecrã da pré-visualização', 'Schermgrootte van het voorbeeld'],
	previewDesktop: ['Ordinateur', 'Desktop', 'Desktop', 'Computer', 'Ordenador', 'Computador', 'Computer'],
	previewTablet: ['Tablette', 'Tablet', 'Tablet', 'Tablet', 'Tableta', 'Tablet', 'Tablet'],
	previewPhone: ['Mobile', 'Mobile', 'Mobil', 'Mobile', 'Móvil', 'Telemóvel', 'Mobiel'],
	previewUndo: ['Annuler', 'Undo', 'Rückgängig', 'Annulla', 'Deshacer', 'Desfazer', 'Ongedaan maken'],
	previewRedo: ['Rétablir', 'Redo', 'Wiederholen', 'Ripeti', 'Rehacer', 'Refazer', 'Opnieuw uitvoeren'],
	previewPublish: ['Publier', 'Publish', 'Veröffentlichen', 'Pubblica', 'Publicar', 'Publicar', 'Publiceren'],
	previewExit: ['Quitter l’aperçu', 'Exit preview', 'Vorschau beenden', 'Esci dall’anteprima', 'Salir de la vista previa', 'Sair da pré-visualização', 'Voorbeeld sluiten'],
	previewPublishConfirm: ['Mettre cette page en ligne ? Les visiteurs la verront tout de suite.', 'Put this page online? Visitors will see it at once.', 'Diese Seite online stellen? Besucher sehen sie sofort.', 'Mettere online questa pagina? I visitatori la vedranno subito.', '¿Poner esta página en línea? Los visitantes la verán enseguida.', 'Colocar esta página online? Os visitantes vão vê-la de imediato.', 'Deze pagina online zetten? Bezoekers zien de pagina meteen.'],
	previewPublished: ['Page publiée', 'Page published', 'Seite veröffentlicht', 'Pagina pubblicata', 'Página publicada', 'Página publicada', 'Pagina gepubliceerd'],
	previewForbidden: ['Votre rôle sur ce site ne permet pas cette action.', 'Your role on this site does not allow this.', 'Ihre Rolle auf dieser Website erlaubt das nicht.', 'Il Suo ruolo su questo sito non lo consente.', 'Su rol en este sitio no lo permite.', 'A sua função neste site não o permite.', 'Je rol op deze site staat dit niet toe.'],
	previewActionFailed: ['Action impossible. Rechargez la page et réessayez.', 'That did not work. Reload the page and try again.', 'Das hat nicht geklappt. Laden Sie die Seite neu und versuchen Sie es erneut.', 'Operazione non riuscita. Ricarichi la pagina e riprovi.', 'No se pudo hacer. Recargue la página e inténtelo de nuevo.', 'Não foi possível. Recarregue a página e tente novamente.', 'Dat is niet gelukt. Laad de pagina opnieuw en probeer het nog eens.'],
	mainNav: ['Navigation principale', 'Main navigation', 'Hauptnavigation', 'Navigazione principale', 'Navegación principal', 'Navegação principal', 'Hoofdnavigatie'],
	mobileNav: ['Navigation principale (mobile)', 'Main navigation (mobile)', 'Hauptnavigation (mobil)', 'Navigazione principale (mobile)', 'Navegación principal (móvil)', 'Navegação principal (telemóvel)', 'Hoofdnavigatie (mobiel)'],
	menuOpen: ['Ouvrir le menu', 'Open the menu', 'Menü öffnen', 'Apri il menu', 'Abrir el menú', 'Abrir o menu', 'Menu openen'],
	menuClose: ['Fermer le menu', 'Close the menu', 'Menü schließen', 'Chiudi il menu', 'Cerrar el menú', 'Fechar o menu', 'Menu sluiten'],
	rights: ['Tous droits réservés', 'All rights reserved', 'Alle Rechte vorbehalten', 'Tutti i diritti riservati', 'Todos los derechos reservados', 'Todos os direitos reservados', 'Alle rechten voorbehouden'],
	language: ['Langue', 'Language', 'Sprache', 'Lingua', 'Idioma', 'Idioma', 'Taal'],
	postsEmpty: ['Les articles publiés apparaîtront ici.', 'Published posts will appear here.', 'Veröffentlichte Beiträge erscheinen hier.', 'Gli articoli pubblicati appariranno qui.', 'Las entradas publicadas aparecerán aquí.', 'Os artigos publicados aparecerão aqui.', 'Gepubliceerde berichten verschijnen hier.'],
	pagination: ['Pagination', 'Pagination', 'Seitennavigation', 'Paginazione', 'Paginación', 'Paginação', 'Paginering'],
	collectionEmpty: ['Aucun élément dans cette collection.', 'No items in this collection.', 'Keine Einträge in dieser Sammlung.', 'Nessun elemento in questa collezione.', 'No hay elementos en esta colección.', 'Nenhum elemento nesta coleção.', 'Geen items in deze collectie.'],
	seeArtwork: ['Voir l’œuvre {title}', 'See the artwork {title}', 'Werk ansehen: {title}', 'Vedi l’opera {title}', 'Ver la obra {title}', 'Ver a obra {title}', 'Bekijk het werk {title}'],
	view: ['vue {n}', 'view {n}', 'Ansicht {n}', 'immagine {n}', 'vista {n}', 'vista {n}', 'weergave {n}'],
	technique: ['Technique', 'Technique', 'Technik', 'Tecnica', 'Técnica', 'Técnica', 'Techniek'],
	support: ['Support', 'Medium', 'Träger', 'Supporto', 'Soporte', 'Suporte', 'Ondergrond'],
	dimensions: ['Dimensions', 'Dimensions', 'Maße', 'Dimensioni', 'Dimensiones', 'Dimensões', 'Afmetingen'],
	year: ['Année', 'Year', 'Jahr', 'Anno', 'Año', 'Ano', 'Jaar'],
	price: ['Prix', 'Price', 'Preis', 'Prezzo', 'Precio', 'Preço', 'Prijs'],
	leasing: ['Leasing', 'Leasing', 'Leasing', 'Leasing', 'Leasing', 'Leasing', 'Lease'],
	artwork: ['Œuvre', 'Artwork', 'Werk', 'Opera', 'Obra', 'Obra', 'Werk'],
	artworkNumber: ['N° {n}', 'No. {n}', 'Nr. {n}', 'N. {n}', 'N.º {n}', 'N.º {n}', 'Nr. {n}'],
	artworkNumberInline: ['n° {n}', 'no. {n}', 'Nr. {n}', 'n. {n}', 'n.º {n}', 'n.º {n}', 'nr. {n}'],
	askArtwork: ['Demander cette œuvre', 'Ask about this artwork', 'Dieses Werk anfragen', 'Richiedi quest’opera', 'Solicitar esta obra', 'Pedir esta obra', 'Dit werk aanvragen'],
	addImage: ['Ajouter une image', 'Add an image', 'Bild hinzufügen', 'Aggiungi un’immagine', 'Añadir una imagen', 'Adicionar uma imagem', 'Afbeelding toevoegen'],
	soldShort: ['Vendue', 'Sold', 'Verkauft', 'Venduta', 'Vendida', 'Vendida', 'Verkocht'],
	formSentTitle: ['Demande envoyée', 'Request sent', 'Anfrage gesendet', 'Richiesta inviata', 'Solicitud enviada', 'Pedido enviado', 'Aanvraag verzonden'],
	galleryEmpty: ['Aucune image.', 'No images.', 'Keine Bilder.', 'Nessuna immagine.', 'No hay imágenes.', 'Nenhuma imagem.', 'Geen afbeeldingen.'],
	sold: ['Œuvre vendue', 'Sold', 'Verkauft', 'Venduta', 'Vendida', 'Vendida', 'Verkocht'],
	priceOnRequest: ['Prix sur demande', 'Price on request', 'Preis auf Anfrage', 'Prezzo su richiesta', 'Precio a consultar', 'Preço sob consulta', 'Prijs op aanvraag'],
	honeypot: ['Ne pas remplir', 'Do not fill in', 'Nicht ausfüllen', 'Non compilare', 'No rellenar', 'Não preencher', 'Niet invullen'],
	subject: ['Objet :', 'Subject:', 'Betreff:', 'Oggetto:', 'Asunto:', 'Assunto:', 'Onderwerp:'],
	name: ['Nom et prénom', 'Full name', 'Vor- und Nachname', 'Nome e cognome', 'Nombre y apellidos', 'Nome completo', 'Voor- en achternaam'],
	email: ['E-mail', 'Email', 'E-Mail', 'E-mail', 'Correo electrónico', 'E-mail', 'E-mail'],
	phone: ['Téléphone', 'Phone', 'Telefon', 'Telefono', 'Teléfono', 'Telefone', 'Telefoon'],
	message: ['Message', 'Message', 'Nachricht', 'Messaggio', 'Mensaje', 'Mensagem', 'Bericht'],
	sending: ['Envoi…', 'Sending…', 'Wird gesendet…', 'Invio…', 'Enviando…', 'A enviar…', 'Verzenden…'],
	formTitle: ['Cette œuvre vous intéresse ?', 'Interested in this artwork?', 'Interessiert Sie dieses Werk?', 'Le interessa quest’opera?', '¿Le interesa esta obra?', 'Esta obra interessa-lhe?', 'Geïnteresseerd in dit werk?'],
	formDescription: [
		'Laissez-nous vos coordonnées, nous revenons vers vous rapidement.',
		'Leave us your details and we will get back to you shortly.',
		'Hinterlassen Sie uns Ihre Kontaktdaten, wir melden uns schnell bei Ihnen.',
		'Ci lasci i suoi recapiti, la ricontatteremo rapidamente.',
		'Déjenos sus datos y le responderemos enseguida.',
		'Deixe-nos os seus contactos, respondemos-lhe rapidamente.',
		'Laat uw gegevens achter, wij nemen snel contact met u op.'
	],
	formSubmit: ['Envoyer ma demande', 'Send my request', 'Anfrage senden', 'Invia la richiesta', 'Enviar mi solicitud', 'Enviar o meu pedido', 'Mijn aanvraag versturen'],
	formSuccess: [
		'Merci, votre demande est bien enregistrée. Nous vous répondons très vite.',
		'Thank you, your request has been received. We will reply very soon.',
		'Vielen Dank, Ihre Anfrage ist eingegangen. Wir antworten Ihnen sehr bald.',
		'Grazie, la sua richiesta è stata registrata. Le risponderemo al più presto.',
		'Gracias, hemos recibido su solicitud. Le responderemos muy pronto.',
		'Agradecemos o seu contacto: o seu pedido foi registado. Respondemos-lhe muito em breve.',
		'Bedankt, uw aanvraag is ontvangen. We antwoorden u zeer snel.'
	],
	formMessagePlaceholder: ['Votre message (facultatif)', 'Your message (optional)', 'Ihre Nachricht (optional)', 'Il suo messaggio (facoltativo)', 'Su mensaje (opcional)', 'A sua mensagem (opcional)', 'Uw bericht (optioneel)'],
	formConsent: [
		'Vos informations servent uniquement à traiter votre demande.',
		'Your details are only used to handle your request.',
		'Ihre Angaben dienen ausschließlich der Bearbeitung Ihrer Anfrage.',
		'I suoi dati servono solo a gestire la sua richiesta.',
		'Sus datos solo se usan para tramitar su solicitud.',
		'Os seus dados servem apenas para tratar o seu pedido.',
		'Uw gegevens worden alleen gebruikt om uw aanvraag te behandelen.'
	],
	errName: ['Merci d’indiquer votre nom.', 'Please enter your name.', 'Bitte geben Sie Ihren Namen an.', 'Indichi il suo nome.', 'Indique su nombre.', 'Indique o seu nome.', 'Vul uw naam in.'],
	errEmail: ['Adresse e-mail invalide.', 'Invalid email address.', 'Ungültige E-Mail-Adresse.', 'Indirizzo e-mail non valido.', 'Dirección de correo no válida.', 'Endereço de e-mail inválido.', 'Ongeldig e-mailadres.'],
	search: ['Rechercher', 'Search', 'Suchen', 'Cerca', 'Buscar', 'Pesquisar', 'Zoeken'],
	searchPlaceholder: ['Rechercher sur le site', 'Search the site', 'Website durchsuchen', 'Cerca nel sito', 'Buscar en el sitio', 'Pesquisar no site', 'Zoeken op de site'],
	searchHint: ['Saisissez au moins deux lettres.', 'Type at least two letters.', 'Geben Sie mindestens zwei Buchstaben ein.', 'Digiti almeno due lettere.', 'Escriba al menos dos letras.', 'Escreva pelo menos duas letras.', 'Voer minstens twee letters in.'],
	searchNone: ['Aucun résultat pour « {q} ».', 'No results for “{q}”.', 'Keine Ergebnisse für „{q}“.', 'Nessun risultato per «{q}».', 'No hay resultados para «{q}».', 'Nenhum resultado para «{q}».', 'Geen resultaten voor “{q}”.'],
	searchOne: ['1 résultat pour « {q} »', '1 result for “{q}”', '1 Ergebnis für „{q}“', '1 risultato per «{q}»', '1 resultado para «{q}»', '1 resultado para «{q}»', '1 resultaat voor “{q}”'],
	searchMany: ['{n} résultats pour « {q} »', '{n} results for “{q}”', '{n} Ergebnisse für „{q}“', '{n} risultati per «{q}»', '{n} resultados para «{q}»', '{n} resultados para «{q}»', '{n} resultaten voor “{q}”'],
	kindPage: ['Page', 'Page', 'Seite', 'Pagina', 'Página', 'Página', 'Pagina'],
	kindPost: ['Article', 'Post', 'Beitrag', 'Articolo', 'Entrada', 'Artigo', 'Bericht'],
	home: ['Accueil', 'Home', 'Startseite', 'Home', 'Inicio', 'Início', 'Home'],
	newPage: ['Nouvelle page', 'New page', 'Neue Seite', 'Nuova pagina', 'Nueva página', 'Nova página', 'Nieuwe pagina'],
	seedHeroTitle: ['Bienvenue', 'Welcome', 'Willkommen', 'Benvenuti', 'Bienvenido', 'Bem-vindo', 'Welkom'],
	seedHeroSubtitle: [
		'Votre nouveau site. Modifiez ce texte pour commencer.',
		'Your new site. Edit this text to get started.',
		'Ihre neue Website. Bearbeiten Sie diesen Text, um zu beginnen.',
		'Il tuo nuovo sito. Modifica questo testo per iniziare.',
		'Tu nuevo sitio. Edita este texto para empezar.',
		'O seu novo site. Edite este texto para começar.',
		'Uw nieuwe site. Bewerk deze tekst om te beginnen.'
	],
	discover: ['Découvrir', 'Discover', 'Entdecken', 'Scopri', 'Descubrir', 'Descobrir', 'Ontdekken'],
	comments: ['Commentaires', 'Comments', 'Kommentare', 'Commenti', 'Comentarios', 'Comentários', 'Reacties'],
	commentsCount: ['{n} commentaires', '{n} comments', '{n} Kommentare', '{n} commenti', '{n} comentarios', '{n} comentários', '{n} reacties'],
	commentsOne: ['1 commentaire', '1 comment', '1 Kommentar', '1 commento', '1 comentario', '1 comentário', '1 reactie'],
	commentsNone: ['Aucun commentaire pour l’instant.', 'No comments yet.', 'Noch keine Kommentare.', 'Ancora nessun commento.', 'Todavía no hay comentarios.', 'Ainda não há comentários.', 'Nog geen reacties.'],
	commentLeave: ['Laisser un commentaire', 'Leave a comment', 'Kommentar schreiben', 'Lasci un commento', 'Deje un comentario', 'Deixe um comentário', 'Laat een reactie achter'],
	commentName: ['Nom', 'Name', 'Name', 'Nome', 'Nombre', 'Nome', 'Naam'],
	commentEmail: ['E-mail (jamais publié)', 'Email (never published)', 'E-Mail (wird nie veröffentlicht)', 'E-mail (mai pubblicata)', 'Correo electrónico (nunca se publica)', 'E-mail (nunca publicado)', 'E-mail (wordt nooit gepubliceerd)'],
	commentContent: ['Commentaire', 'Comment', 'Kommentar', 'Commento', 'Comentario', 'Comentário', 'Reactie'],
	commentSubmit: ['Envoyer le commentaire', 'Post comment', 'Kommentar senden', 'Invia il commento', 'Enviar comentario', 'Enviar comentário', 'Reactie versturen'],
	commentModeration: [
		'Les commentaires sont publiés après validation.',
		'Comments are published once approved.',
		'Kommentare werden nach Prüfung veröffentlicht.',
		'I commenti vengono pubblicati dopo la verifica.',
		'Los comentarios se publican tras su revisión.',
		'Os comentários são publicados após validação.',
		'Reacties worden na goedkeuring gepubliceerd.'
	],
	commentPending: [
		'Merci ! Votre commentaire sera publié après validation.',
		'Thank you! Your comment will appear once approved.',
		'Danke! Ihr Kommentar erscheint nach der Prüfung.',
		'Grazie! Il suo commento sarà pubblicato dopo la verifica.',
		'¡Gracias! Su comentario se publicará tras su revisión.',
		'Agradecemos o seu comentário: será publicado após validação.',
		'Bedankt! Uw reactie verschijnt na goedkeuring.'
	],
	commentReply: ['Répondre', 'Reply', 'Antworten', 'Rispondi', 'Responder', 'Responder', 'Beantwoorden'],
	commentReplyTo: ['Réponse à {name}', 'Replying to {name}', 'Antwort an {name}', 'Risposta a {name}', 'Respuesta a {name}', 'Resposta a {name}', 'Antwoord aan {name}'],
	commentCancelReply: ['Annuler la réponse', 'Cancel reply', 'Antwort abbrechen', 'Annulla la risposta', 'Cancelar la respuesta', 'Cancelar a resposta', 'Antwoord annuleren'],
	commentStaff: ['Équipe du site', 'Site team', 'Team der Website', 'Team del sito', 'Equipo del sitio', 'Equipa do site', 'Team van de site'],
	errCommentShort: ['Votre commentaire est vide.', 'Your comment is empty.', 'Ihr Kommentar ist leer.', 'Il suo commento è vuoto.', 'Su comentario está vacío.', 'O seu comentário está vazio.', 'Uw reactie is leeg.'],
	errCommentLong: [
		'Votre commentaire dépasse {max} caractères.',
		'Your comment is longer than {max} characters.',
		'Ihr Kommentar ist länger als {max} Zeichen.',
		'Il suo commento supera i {max} caratteri.',
		'Su comentario supera los {max} caracteres.',
		'O seu comentário ultrapassa {max} caracteres.',
		'Uw reactie is langer dan {max} tekens.'
	],
	errTooMany: [
		'Trop de commentaires envoyés. Réessayez dans quelques minutes.',
		'Too many comments sent. Please try again in a few minutes.',
		'Zu viele Kommentare gesendet. Bitte versuchen Sie es in einigen Minuten erneut.',
		'Troppi commenti inviati. Riprovi tra qualche minuto.',
		'Demasiados comentarios enviados. Vuelva a intentarlo en unos minutos.',
		'Demasiados comentários enviados. Tente novamente dentro de alguns minutos.',
		'Te veel reacties verstuurd. Probeer het over enkele minuten opnieuw.'
	],
	errBot: [
		'La vérification anti-robot n’a pas abouti. Merci de renvoyer le formulaire.',
		'The anti-bot check failed. Please send the form again.',
		'Die Prüfung gegen Bots ist fehlgeschlagen. Bitte senden Sie das Formular erneut.',
		'La verifica anti-bot non è riuscita. Invii di nuovo il modulo.',
		'La verificación anti-bots ha fallado. Vuelva a enviar el formulario.',
		'A verificação anti-robô falhou. Envie novamente o formulário.',
		'De controle tegen robots is mislukt. Verstuur het formulier opnieuw.'
	],
	errSave: [
		'L’envoi n’a pas pu être enregistré. Merci de réessayer.',
		'Your message could not be saved. Please try again.',
		'Die Nachricht konnte nicht gespeichert werden. Bitte versuchen Sie es erneut.',
		'Impossibile salvare il messaggio. Riprovi.',
		'No se ha podido guardar el mensaje. Vuelva a intentarlo.',
		'Não foi possível guardar a mensagem. Tente novamente.',
		'Het bericht kon niet worden opgeslagen. Probeer het opnieuw.'
	],
	shop: ['Boutique', 'Shop', 'Shop', 'Negozio', 'Tienda', 'Loja', 'Winkel'],
	shopEmpty: ['Aucun produit pour l’instant.', 'No products yet.', 'Noch keine Produkte.', 'Ancora nessun prodotto.', 'Todavía no hay productos.', 'Ainda não há produtos.', 'Nog geen producten.'],
	addToCart: ['Ajouter au panier', 'Add to cart', 'In den Warenkorb', 'Aggiungi al carrello', 'Añadir al carrito', 'Adicionar ao carrinho', 'In winkelwagen'],
	addedToCart: ['Ajouté au panier', 'Added to cart', 'Zum Warenkorb hinzugefügt', 'Aggiunto al carrello', 'Añadido al carrito', 'Adicionado ao carrinho', 'Toegevoegd aan winkelwagen'],
	viewCart: ['Voir le panier', 'View cart', 'Warenkorb ansehen', 'Vedi il carrello', 'Ver el carrito', 'Ver o carrinho', 'Bekijk winkelwagen'],
	cart: ['Panier', 'Cart', 'Warenkorb', 'Carrello', 'Carrito', 'Carrinho', 'Winkelwagen'],
	cartEmpty: ['Votre panier est vide.', 'Your cart is empty.', 'Ihr Warenkorb ist leer.', 'Il suo carrello è vuoto.', 'Su carrito está vacío.', 'O seu carrinho está vazio.', 'Uw winkelwagen is leeg.'],
	continueShopping: ['Continuer mes achats', 'Continue shopping', 'Weiter einkaufen', 'Continua gli acquisti', 'Seguir comprando', 'Continuar a comprar', 'Verder winkelen'],
	quantity: ['Quantité', 'Quantity', 'Menge', 'Quantità', 'Cantidad', 'Quantidade', 'Aantal'],
	remove: ['Retirer', 'Remove', 'Entfernen', 'Rimuovi', 'Quitar', 'Remover', 'Verwijderen'],
	subtotal: ['Sous-total', 'Subtotal', 'Zwischensumme', 'Subtotale', 'Subtotal', 'Subtotal', 'Subtotaal'],
	shipping: ['Livraison', 'Shipping', 'Versand', 'Spedizione', 'Envío', 'Envio', 'Verzending'],
	shippingFree: ['Offerte', 'Free', 'Kostenlos', 'Gratuita', 'Gratis', 'Grátis', 'Gratis'],
	vatIncluded: ['dont TVA {amount}', 'incl. VAT {amount}', 'inkl. MwSt. {amount}', 'di cui IVA {amount}', 'IVA incluido {amount}', 'IVA incluído {amount}', 'incl. btw {amount}'],
	total: ['Total', 'Total', 'Gesamt', 'Totale', 'Total', 'Total', 'Totaal'],
	checkoutEmail: ['E-mail pour la confirmation', 'Email for the confirmation', 'E-Mail für die Bestätigung', 'E-mail per la conferma', 'Correo para la confirmación', 'E-mail para a confirmação', 'E-mail voor de bevestiging'],
	payCard: ['Payer par carte', 'Pay by card', 'Mit Karte bezahlen', 'Paga con carta', 'Pagar con tarjeta', 'Pagar com cartão', 'Betalen met kaart'],
	payPaypal: ['Payer avec PayPal', 'Pay with PayPal', 'Mit PayPal bezahlen', 'Paga con PayPal', 'Pagar con PayPal', 'Pagar com PayPal', 'Betalen met PayPal'],
	payUnavailable: ['Le paiement en ligne n’est pas encore ouvert.', 'Online payment is not open yet.', 'Die Online-Zahlung ist noch nicht verfügbar.', 'Il pagamento online non è ancora disponibile.', 'El pago en línea aún no está disponible.', 'O pagamento online ainda não está disponível.', 'Online betalen is nog niet mogelijk.'],
	outOfStock: ['Épuisé', 'Sold out', 'Ausverkauft', 'Esaurito', 'Agotado', 'Esgotado', 'Uitverkocht'],
	digitalProduct: ['Téléchargement', 'Download', 'Download', 'Download', 'Descarga', 'Ficheiro digital', 'Download'],
	errCheckout: ['Le paiement n’a pas pu démarrer. Merci de réessayer.', 'Payment could not start. Please try again.', 'Die Zahlung konnte nicht gestartet werden. Bitte versuchen Sie es erneut.', 'Impossibile avviare il pagamento. Riprovi.', 'No se ha podido iniciar el pago. Vuelva a intentarlo.', 'Não foi possível iniciar o pagamento. Tente novamente.', 'De betaling kon niet starten. Probeer het opnieuw.'],
	errStock: ['Un produit du panier n’est plus disponible en cette quantité.', 'A product in your cart is no longer available in that quantity.', 'Ein Produkt im Warenkorb ist in dieser Menge nicht mehr verfügbar.', 'Un prodotto del carrello non è più disponibile in questa quantità.', 'Un producto del carrito ya no está disponible en esa cantidad.', 'Um produto do carrinho já não está disponível nessa quantidade.', 'Een product in uw winkelwagen is niet meer in die hoeveelheid beschikbaar.'],
	errUnavailable: ['Un produit du panier n’est plus en vente.', 'A product in your cart is no longer for sale.', 'Ein Produkt im Warenkorb wird nicht mehr verkauft.', 'Un prodotto del carrello non è più in vendita.', 'Un producto del carrito ya no está a la venta.', 'Um produto do carrinho já não está à venda.', 'Een product in uw winkelwagen is niet meer te koop.'],
	orderTitle: ['Commande n° {number}', 'Order no. {number}', 'Bestellung Nr. {number}', 'Ordine n. {number}', 'Pedido n.º {number}', 'Encomenda n.º {number}', 'Bestelling nr. {number}'],
	orderPending: ['Paiement en attente de confirmation. Cette page se met à jour dès qu’il est reçu.', 'Payment awaiting confirmation. This page updates as soon as it is received.', 'Zahlung wartet auf Bestätigung. Diese Seite aktualisiert sich, sobald sie eingegangen ist.', 'Pagamento in attesa di conferma. Questa pagina si aggiorna appena viene ricevuto.', 'Pago pendiente de confirmación. Esta página se actualiza en cuanto se recibe.', 'Pagamento a aguardar confirmação. Esta página atualiza-se assim que for recebido.', 'Betaling wacht op bevestiging. Deze pagina wordt bijgewerkt zodra die binnen is.'],
	orderPaid: ['Merci ! Votre paiement est reçu. Un e-mail de confirmation vous a été envoyé.', 'Thank you! Your payment has been received. A confirmation email has been sent.', 'Vielen Dank! Ihre Zahlung ist eingegangen. Eine Bestätigung wurde per E-Mail gesendet.', 'Grazie! Il pagamento è stato ricevuto. Le è stata inviata un’e-mail di conferma.', '¡Gracias! Hemos recibido su pago. Le hemos enviado un correo de confirmación.', 'Obrigado! O seu pagamento foi recebido. Foi-lhe enviado um e-mail de confirmação.', 'Bedankt! Uw betaling is ontvangen. Er is een bevestiging per e-mail verstuurd.'],
	orderShipped: ['Votre commande est expédiée.', 'Your order has been shipped.', 'Ihre Bestellung wurde versandt.', 'Il suo ordine è stato spedito.', 'Su pedido ha sido enviado.', 'A sua encomenda foi enviada.', 'Uw bestelling is verzonden.'],
	orderCancelled: ['Cette commande est annulée.', 'This order has been cancelled.', 'Diese Bestellung wurde storniert.', 'Questo ordine è stato annullato.', 'Este pedido ha sido cancelado.', 'Esta encomenda foi cancelada.', 'Deze bestelling is geannuleerd.'],
	orderRefunded: ['Cette commande est remboursée.', 'This order has been refunded.', 'Diese Bestellung wurde erstattet.', 'Questo ordine è stato rimborsato.', 'Este pedido ha sido reembolsado.', 'Esta encomenda foi reembolsada.', 'Deze bestelling is terugbetaald.'],
	download: ['Télécharger {title}', 'Download {title}', '{title} herunterladen', 'Scarica {title}', 'Descargar {title}', 'Transferir {title}', '{title} downloaden'],
	downloadsHelp: ['Les liens de téléchargement sont dans votre e-mail de confirmation, valables 7 jours.', 'Download links are in your confirmation email, valid for 7 days.', 'Die Download-Links stehen in Ihrer Bestätigungs-E-Mail und sind 7 Tage gültig.', 'I link per il download sono nell’e-mail di conferma, validi 7 giorni.', 'Los enlaces de descarga están en su correo de confirmación, válidos 7 días.', 'As ligações de transferência estão no seu e-mail de confirmação, válidas durante 7 dias.', 'De downloadlinks staan in uw bevestigingsmail en zijn 7 dagen geldig.'],
	downloadNotFound: ['Lien de téléchargement introuvable.', 'Download link not found.', 'Download-Link nicht gefunden.', 'Link per il download non trovato.', 'Enlace de descarga no encontrado.', 'Ligação de transferência não encontrada.', 'Downloadlink niet gevonden.'],
	downloadExpired: [
		'Ce lien a expiré ou a déjà servi autant de fois que permis. Écrivez-nous pour en recevoir un nouveau.',
		'This link has expired or has been used as many times as allowed. Write to us for a new one.',
		'Dieser Link ist abgelaufen oder wurde so oft wie erlaubt genutzt. Schreiben Sie uns für einen neuen.',
		'Questo link è scaduto o è già stato usato il numero massimo di volte. Ci scriva per riceverne uno nuovo.',
		'Este enlace ha caducado o ya se ha usado tantas veces como se permite. Escríbanos para recibir uno nuevo.',
		'Esta ligação expirou ou já foi usada as vezes permitidas. Escreva-nos para receber uma nova.',
		'Deze link is verlopen of al zo vaak gebruikt als toegestaan. Schrijf ons voor een nieuwe.'
	],
	errSubject: ['Type de demande inconnu.', 'Unknown request type.', 'Unbekannte Anfrageart.', 'Tipo di richiesta sconosciuto.', 'Tipo de solicitud desconocido.', 'Tipo de pedido desconhecido.', 'Onbekend type aanvraag.']
} as const satisfies Record<string, readonly [string, string, string, string, string, string, string]>;

export type PublicTextKey = keyof typeof TEXTS;
const ORDER = ['fr', 'en', 'de', 'it', 'es', 'pt', 'nl'] as const;
export const FALLBACK_LANG: PublicLang = 'fr';

function indexOf(lang: string): number {
	const index = ORDER.indexOf(lang as (typeof ORDER)[number]);
	if (index >= 0) return index;
	// Les 20 langues supplémentaires supportées par Lingojet replient sur l'anglais (index 1) ;
	// un code inconnu reste sur FALLBACK_LANG ('fr', index 0).
	return (EXTRA_CONTENT_LANGS as readonly string[]).includes(lang) ? 1 : 0;
}

/** Texte fixe dans une langue de site, variables `{nom}` remplacées. */
export function publicText(lang: string, key: PublicTextKey, values: Record<string, string | number> = {}): string {
	return TEXTS[key][indexOf(lang)].replace(/\{(\w+)\}/g, (_, name: string) => String(values[name] ?? ''));
}

/** Nom d'une langue dans cette langue (« English », « Deutsch »), pour le sélecteur. */
export function languageAutonym(lang: string): string {
	const name = new Intl.DisplayNames([lang], { type: 'language' }).of(lang) ?? lang;
	return name.charAt(0).toLocaleUpperCase(lang) + name.slice(1);
}

export interface SiteLocale {
	lang: string;
	/** Préfixe des adresses de la langue servie : '' pour la principale, `/en` sinon. */
	prefix: string;
	alternates: Array<{ lang: string; href: string }>;
	/** Vrai quand la redirection automatique par langue navigateur est active (pose `lf_lang` au clic). */
	autoDetect?: boolean;
	/** Vrai hors page publique (canvas du constructeur) pour afficher un aperçu du sélecteur. */
	inEditor?: boolean;
}

const KEY = Symbol('lf-site-locale');
const DEFAULT_LOCALE: SiteLocale = { lang: FALLBACK_LANG, prefix: '', alternates: [], inEditor: true };

export function setSiteLocale(locale: () => SiteLocale): void {
	setContext(KEY, locale);
}

/** Langue de la page publique en cours ; le français hors du site public. */
export function siteLocale(): () => SiteLocale {
	return getContext<(() => SiteLocale) | undefined>(KEY) ?? (() => DEFAULT_LOCALE);
}

/** Lien interne dans la langue servie : `/blog` devient `/en/blog`. */
export function localHref(locale: SiteLocale, path: string): string {
	if (!locale.prefix || !path.startsWith('/') || path.startsWith('//')) return path;
	return path === '/' ? locale.prefix : `${locale.prefix}${path}`;
}
