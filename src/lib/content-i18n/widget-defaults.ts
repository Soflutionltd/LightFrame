/**
 * LIGHTFRAME — Textes d'exemple d'un widget inséré dans l'éditeur, dans la langue du site.
 *
 * La définition d'un widget (src/lib/utils/widgets.ts) garde ses textes d'origine, qui servent
 * aussi à la génération par IA. À l'insertion, chaque texte listé ici est remplacé par celui de la
 * langue principale du site. Un chemin `items.0.name` désigne un champ d'un élément de liste.
 */
import { publicText, type PublicLang } from './public-text.js';

type Texts = readonly [fr: string, en: string, de: string, it: string, es: string, pt: string, nl: string];

const ORDER: readonly PublicLang[] = ['fr', 'en', 'de', 'it', 'es', 'pt', 'nl'];

/** Texte des textes fixes du site public (formulaire), déjà traduits dans les 7 langues. */
const fromPublic = (key: Parameters<typeof publicText>[1]): Texts =>
	ORDER.map((lang) => publicText(lang, key)) as unknown as Texts;

const ARTIST_NAME: Texts = ['Nom de l’artiste', 'Artist name', 'Name des Künstlers', 'Nome dell’artista', 'Nombre del artista', 'Nome do artista', 'Naam van de kunstenaar'];
const PAINTING: Texts = ['Peinture', 'Painting', 'Malerei', 'Pittura', 'Pintura', 'Pintura', 'Schilderkunst'];
const SCULPTURE: Texts = ['Sculpture', 'Sculpture', 'Skulptur', 'Scultura', 'Escultura', 'Escultura', 'Beeldhouwkunst'];
const EXHIBITIONS: Texts = ['Expositions', 'Exhibitions', 'Ausstellungen', 'Mostre', 'Exposiciones', 'Exposições', 'Tentoonstellingen'];
const ARTISTS: Texts = ['Artistes', 'Artists', 'Künstler', 'Artisti', 'Artistas', 'Artistas', 'Kunstenaars'];

const DEFAULTS: Record<string, Record<string, Texts>> = {
	heading: {
		text: ['Votre titre ici', 'Your heading here', 'Ihre Überschrift hier', 'Il tuo titolo qui', 'Tu título aquí', 'O seu título aqui', 'Uw titel hier']
	},
	text: {
		content: [
			'Écrivez votre texte ici. Présentez votre activité, votre démarche ou votre actualité en quelques phrases.',
			'Write your text here. Introduce your work, your approach or your news in a few sentences.',
			'Schreiben Sie hier Ihren Text. Stellen Sie Ihre Tätigkeit, Ihren Ansatz oder Ihre Neuigkeiten in wenigen Sätzen vor.',
			'Scrivi qui il tuo testo. Presenta la tua attività, il tuo approccio o le tue novità in poche frasi.',
			'Escribe aquí tu texto. Presenta tu actividad, tu enfoque o tus novedades en unas pocas frases.',
			'Escreva aqui o seu texto. Apresente a sua atividade, a sua abordagem ou as suas novidades em poucas frases.',
			'Schrijf hier uw tekst. Stel uw werk, uw aanpak of uw nieuws in een paar zinnen voor.'
		]
	},
	button: {
		text: ['En savoir plus', 'Learn more', 'Mehr erfahren', 'Scopri di più', 'Saber más', 'Saber mais', 'Meer weten']
	},
	image: {
		alt: ['Description de l’image', 'Image description', 'Bildbeschreibung', 'Descrizione dell’immagine', 'Descripción de la imagen', 'Descrição da imagem', 'Beschrijving van de afbeelding']
	},
	hero: {
		title: ['Bienvenue', 'Welcome', 'Willkommen', 'Benvenuti', 'Bienvenido', 'Bem-vindo', 'Welkom'],
		subtitle: [
			'Présentez votre site en une phrase.',
			'Introduce your site in one sentence.',
			'Stellen Sie Ihre Website in einem Satz vor.',
			'Presenta il tuo sito in una frase.',
			'Presenta tu sitio en una frase.',
			'Apresente o seu site numa frase.',
			'Stel uw site in één zin voor.'
		],
		buttonText: ['Découvrir', 'Discover', 'Entdecken', 'Scopri', 'Descubrir', 'Descobrir', 'Ontdekken']
	},
	bloglist: {
		title: ['Derniers articles', 'Latest posts', 'Neueste Beiträge', 'Ultimi articoli', 'Últimas entradas', 'Últimos artigos', 'Laatste berichten']
	},
	blogpost: {
		title: ['Titre de l’article', 'Post title', 'Titel des Beitrags', 'Titolo dell’articolo', 'Título de la entrada', 'Título do artigo', 'Titel van het bericht'],
		content: [
			'Écrivez ici le corps de l’article. Les retours à la ligne séparent les paragraphes.',
			'Write the body of your post here. Line breaks separate paragraphs.',
			'Schreiben Sie hier den Text des Beitrags. Zeilenumbrüche trennen die Absätze.',
			'Scrivi qui il corpo dell’articolo. Gli a capo separano i paragrafi.',
			'Escribe aquí el cuerpo de la entrada. Los saltos de línea separan los párrafos.',
			'Escreva aqui o corpo do artigo. As quebras de linha separam os parágrafos.',
			'Schrijf hier de tekst van het bericht. Regeleinden scheiden de alinea’s.'
		],
		author: ['Nom de l’auteur', 'Author name', 'Name des Autors', 'Nome dell’autore', 'Nombre del autor', 'Nome do autor', 'Naam van de auteur'],
		category: ['Actualité', 'News', 'Aktuelles', 'Notizie', 'Noticias', 'Notícias', 'Nieuws']
	},
	collectiongrid: {
		title: ['Notre offre', 'Our offer', 'Unser Angebot', 'La nostra offerta', 'Nuestra oferta', 'A nossa oferta', 'Ons aanbod'],
		'items.0.name': ['Formule découverte', 'Discovery', 'Einstieg', 'Formula scoperta', 'Fórmula descubrimiento', 'Fórmula descoberta', 'Kennismaking'],
		'items.0.detail': ['Pour commencer', 'To get started', 'Für den Anfang', 'Per iniziare', 'Para empezar', 'Para começar', 'Om te beginnen'],
		'items.0.price': ['12 €', '$12', '12 €', '12 €', '12 €', '12 €', '€ 12'],
		'items.1.name': ['Formule complète', 'Complete', 'Komplett', 'Formula completa', 'Fórmula completa', 'Fórmula completa', 'Compleet'],
		'items.1.detail': ['Le plus choisi', 'Most popular', 'Am beliebtesten', 'La più scelta', 'La más elegida', 'A mais escolhida', 'Meest gekozen'],
		'items.1.price': ['24 €', '$24', '24 €', '24 €', '24 €', '24 €', '€ 24'],
		'items.2.name': ['Formule sur mesure', 'Tailored', 'Maßgeschneidert', 'Formula su misura', 'Fórmula a medida', 'Fórmula à medida', 'Op maat'],
		'items.2.detail': ['Selon vos besoins', 'Built around your needs', 'Nach Ihren Bedürfnissen', 'Secondo le tue esigenze', 'Según tus necesidades', 'De acordo com as suas necessidades', 'Naar uw wensen'],
		'items.2.price': ['48 €', '$48', '48 €', '48 €', '48 €', '48 €', '€ 48']
	},
	gallery: {
		'images.0.alt': ['Abstraction', 'Abstract', 'Abstraktion', 'Astrazione', 'Abstracción', 'Abstração', 'Abstractie'],
		'images.1.alt': ['Dégradé', 'Gradient', 'Farbverlauf', 'Sfumatura', 'Degradado', 'Gradiente', 'Kleurverloop'],
		'images.2.alt': ['Texture', 'Texture', 'Textur', 'Superficie', 'Textura', 'Textura', 'Textuur']
	},
	artworkgrid: {
		title: ['Sélection', 'Selection', 'Auswahl', 'Selezione', 'Selección', 'Seleção', 'Selectie']
	},
	marquee: {
		'items.0': PAINTING,
		'items.1': SCULPTURE,
		'items.2': ['Photographie', 'Photography', 'Fotografie', 'Fotografia', 'Fotografía', 'Fotografia', 'Fotografie']
	},
	artistindex: {
		title: ARTISTS,
		'items.0.name': ARTIST_NAME,
		'items.0.meta': PAINTING,
		'items.1.name': ARTIST_NAME,
		'items.1.meta': SCULPTURE
	},
	exhibitiontimeline: {
		title: EXHIBITIONS,
		'items.0.title': ['Titre de l’exposition', 'Exhibition title', 'Titel der Ausstellung', 'Titolo della mostra', 'Título de la exposición', 'Título da exposição', 'Titel van de tentoonstelling'],
		'items.0.place': ['Lieu', 'Venue', 'Ort', 'Luogo', 'Lugar', 'Local', 'Locatie'],
		'items.0.artists': ARTISTS
	},
	presswall: {
		title: ['Presse', 'Press', 'Presse', 'Stampa', 'Prensa', 'Imprensa', 'Pers'],
		'items.0.name': ['Titre de presse', 'Publication name', 'Name der Publikation', 'Nome della testata', 'Nombre del medio', 'Nome da publicação', 'Naam van de publicatie']
	},
	figures: {
		'items.0.label': ['Artistes représentés', 'Artists represented', 'Vertretene Künstler', 'Artisti rappresentati', 'Artistas representados', 'Artistas representados', 'Vertegenwoordigde kunstenaars'],
		'items.1.label': EXHIBITIONS
	},
	splitfeature: {
		title: ['Un titre fort.', 'A strong headline.', 'Eine starke Überschrift.', 'Un titolo forte.', 'Un título potente.', 'Um título forte.', 'Een sterke titel.'],
		content: [
			'Un paragraphe de présentation.\n\nUne ligne vide sépare les paragraphes.',
			'An introductory paragraph.\n\nA blank line separates paragraphs.',
			'Ein einleitender Absatz.\n\nEine Leerzeile trennt die Absätze.',
			'Un paragrafo di presentazione.\n\nUna riga vuota separa i paragrafi.',
			'Un párrafo de presentación.\n\nUna línea en blanco separa los párrafos.',
			'Um parágrafo de apresentação.\n\nUma linha em branco separa os parágrafos.',
			'Een inleidende alinea.\n\nEen lege regel scheidt de alinea’s.'
		]
	},
	inquiryform: {
		title: fromPublic('formTitle'),
		description: fromPublic('formDescription'),
		submitLabel: fromPublic('formSubmit'),
		successMessage: fromPublic('formSuccess'),
		messagePlaceholder: fromPublic('formMessagePlaceholder'),
		consentText: fromPublic('formConsent')
	},
	heropremium: {
		title: ['Une vision.\nUn espace.', 'A vision.\nA space.', 'Eine Vision.\nEin Raum.', 'Una visione.\nUno spazio.', 'Una visión.\nUn espacio.', 'Uma visão.\nUm espaço.', 'Een visie.\nEen ruimte.']
	},
	catalogueartist: {
		name: ARTIST_NAME,
		origin: ['1970, Ville, PAYS', '1970, City, COUNTRY', '1970, Stadt, LAND', '1970, Città, PAESE', '1970, Ciudad, PAÍS', '1970, Cidade, PAÍS', '1970, Stad, LAND'],
		bio: [
			'Biographie de l’artiste. Utilisez des retours à la ligne pour séparer les paragraphes.',
			'Artist biography. Use line breaks to separate paragraphs.',
			'Biografie des Künstlers. Trennen Sie Absätze mit Zeilenumbrüchen.',
			'Biografia dell’artista. Usa gli a capo per separare i paragrafi.',
			'Biografía del artista. Usa saltos de línea para separar los párrafos.',
			'Biografia do artista. Use quebras de linha para separar os parágrafos.',
			'Biografie van de kunstenaar. Gebruik regeleinden om alinea’s te scheiden.'
		]
	},
	catalogueartwork: {
		title: ['TITRE', 'TITLE', 'TITEL', 'TITOLO', 'TÍTULO', 'TÍTULO', 'TITEL'],
		technique: ['Technique mixte', 'Mixed media', 'Mischtechnik', 'Tecnica mista', 'Técnica mixta', 'Técnica mista', 'Gemengde techniek'],
		support: ['Toile', 'Canvas', 'Leinwand', 'Tela', 'Lienzo', 'Tela', 'Doek'],
		dimensions: ['100 x 100', '100 x 100', '100 x 100', '100 x 100', '100 x 100', '100 x 100', '100 x 100'],
		price: ['10 000 €', '€10,000', '10.000 €', '10.000 €', '10.000 €', '10 000 €', '€ 10.000'],
		leasing: ['250 €/mois', '€250/month', '250 €/Monat', '250 €/mese', '250 €/mes', '250 €/mês', '€ 250/maand']
	}
};

/** Écrit `value` au chemin `items.0.name` d'une copie des propriétés ; un chemin absent est ignoré. */
function writePath(target: Record<string, unknown>, path: string, value: string): void {
	const parts = path.split('.');
	let node: unknown = target;
	for (const part of parts.slice(0, -1)) {
		if (node === null || typeof node !== 'object') return;
		node = (node as Record<string, unknown>)[part];
	}
	const last = parts[parts.length - 1];
	if (node === null || typeof node !== 'object' || !(last in (node as object))) return;
	(node as Record<string, unknown>)[last] = value;
}

/** Propriétés par défaut d'un widget, textes d'exemple dans la langue donnée. */
export function localizedDefaults(widgetId: string, defaults: Record<string, unknown>, lang: string): Record<string, unknown> {
	const props = structuredClone(defaults);
	const texts = DEFAULTS[widgetId];
	const index = ORDER.indexOf(lang as PublicLang);
	if (!texts || index < 0) return props;
	for (const [path, values] of Object.entries(texts)) writePath(props, path, values[index]);
	return props;
}

/** Chemins traduits par widget, pour les tests. */
export const LOCALIZED_DEFAULT_PATHS: Record<string, string[]> = Object.fromEntries(
	Object.entries(DEFAULTS).map(([widgetId, texts]) => [widgetId, Object.keys(texts)])
);
