/**
 * LIGHTFRAME — Contenu multilingue : quelles propriétés d'un bloc portent du texte affiché.
 *
 * Une propriété de type « texte » peut aussi porter une valeur technique (largeur, date, filtre) :
 * la liste est donc explicite, widget par widget. Un test la compare au catalogue : une propriété
 * de texte ajoutée à un widget doit être rangée ici, d'un côté ou de l'autre.
 */

/** Propriétés traduites, par identifiant de widget (nom du composant en minuscules). */
export const TEXT_PROPS: Record<string, readonly string[]> = {
	heading: ['text'],
	text: ['content'],
	button: ['text'],
	image: ['alt'],
	hero: ['title', 'subtitle', 'buttonText'],
	bloglist: ['title'],
	sitesearch: ['title', 'placeholder', 'buttonText'],
	blogpost: ['title', 'content', 'author', 'category'],
	collectiongrid: ['title'],
	artworkgrid: ['title', 'moreText'],
	artistindex: ['title'],
	exhibitiontimeline: ['title', 'intro'],
	presswall: ['title'],
	figures: ['title'],
	splitfeature: ['label', 'title', 'content', 'imageAlt', 'caption', 'ctaText'],
	inquiryform: ['title', 'description', 'submitLabel', 'successMessage', 'messagePlaceholder', 'consentText', 'subjectLabel'],
	heropremium: ['label', 'title', 'subtitle', 'ctaText'],
	catalogueartist: ['origin', 'bio'],
	catalogueartwork: ['technique', 'support', 'dimensions', 'price', 'leasing'],
	sitelogo: ['text'],
	siderail: ['text'],
	video: ['title'],
	accordion: ['title'],
	iconcards: ['title'],
	testimonials: ['title'],
	pricingtable: ['title', 'subtitle'],
	announcementbar: ['text', 'ctaText'],
	sociallinks: ['title'],
	embed: ['title'],
	customform: ['title', 'description', 'submitLabel', 'successMessage', 'consentText']
};

/**
 * Propriétés traduites qui portent une donnée exacte (prix, dimensions, date) : quand l'original
 * change, l'ancienne traduction n'est plus affichée, l'original l'est jusqu'à la nouvelle.
 */
export const STRICT_PROPS: Record<string, readonly string[]> = {
	catalogueartwork: ['dimensions', 'price', 'leasing']
};

/** Propriétés de type texte qui ne se traduisent pas : valeurs techniques, noms propres, filtres. */
export const FIXED_PROPS: Record<string, readonly string[]> = {
	section: ['minHeight'],
	container: ['maxWidth'],
	spacer: ['height'],
	divider: ['borderTop'],
	grid: ['gap', 'templateColumns'],
	gallery: ['gap', 'borderRadius', 'aspectRatio'],
	bloglist: ['maxWidth'],
	blogpost: ['date'],
	collectiongrid: ['collectionSlug'],
	artworkgrid: ['artist', 'selection'],
	catalogueartist: ['index', 'name'],
	catalogueartwork: ['title', 'year', 'reference', 'artist', 'askPage'],
	hero: ['overlayOpacity', 'overlayCss'],
	heropremium: ['overlayGradient'],
	sitelogo: ['maxHeight'],
	navmenu: ['gap'],
	languageswitcher: ['borderRadius'],
	siderail: ['offset'],
	fadeslider: ['aspectRatio', 'borderRadius'],
	video: ['url', 'aspectRatio', 'borderRadius'],
	inquiryform: ['recipientEmail'],
	embed: ['url', 'height', 'borderRadius'],
	customform: ['recipientEmail'],
	collectionloop: ['collectionSlug', 'gap'],
	syncedpart: ['componentSlug', 'label']
};

/**
 * Listes saisies en JSON : clés des éléments qui portent du texte affiché. `*` : l'élément est
 * lui-même une chaîne, ou toutes ses valeurs textuelles sont affichées.
 */
export const LIST_TEXT: Record<string, Record<string, readonly string[]>> = {
	collectiongrid: { items: ['*'] },
	gallery: { images: ['alt'] },
	fadeslider: { images: ['alt'] },
	artistindex: { items: ['meta'] },
	marquee: { items: ['*', 'text', 'alt'] },
	exhibitiontimeline: { items: ['title', 'place', 'dates'] },
	presswall: { items: ['excerpt', 'date'] },
	figures: { items: ['label', 'prefix', 'suffix'] },
	accordion: { items: ['question', 'answer'] },
	tabs: { items: ['label', 'title', 'content'] },
	iconcards: { items: ['badge', 'title', 'description'] },
	testimonials: { items: ['quote', 'author', 'role'] },
	pricingtable: { items: ['name', 'price', 'period', 'description', 'features', 'ctaText'] },
	sociallinks: { items: ['label'] },
	customform: { fields: ['label', 'placeholder'] }
};

export const widgetIdOf = (component: string) => component.toLowerCase();
