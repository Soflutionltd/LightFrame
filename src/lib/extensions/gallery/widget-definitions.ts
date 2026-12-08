/**
 * LIGHTFRAME — Gallery extension: editor widget definitions (no Svelte imports).
 */
import type { WidgetDefinition } from '#lib/types/index.js';

export const galleryWidgetDefinitions: WidgetDefinition[] = [
	{
		id: 'artworkgrid',
		name: 'ArtworkGrid',
		icon: 'layout-grid',
		category: 'content',
		description: 'Premium editorial grid of the site\u2019s artworks (auto-connected to published works)',
		defaultProps: {
			title: 'Sélection',
			columns: 2
		},
		defaultStyles: {},
		propsSchema: [
			{ key: 'title', label: 'Title', type: 'text', default: 'Sélection' },
			{ key: 'columns', label: 'Columns', type: 'number', default: 2, min: 1, max: 4 },
			{ key: 'artist', label: 'Artiste (filtre)', type: 'text', default: '' },
			{
				key: 'selection',
				label: 'Œuvres choisies (adresses des fiches, une par ligne ; vide = toutes)',
				type: 'textarea',
				default: ''
			},
			{ key: 'limit', label: 'Nombre max. (0 = toutes)', type: 'number', default: 0, min: 0, max: 60 },
			{
				key: 'layout',
				label: 'Mise en page',
				type: 'select',
				options: [
					{ label: 'Éditoriale (cadres décalés)', value: 'editorial' },
					{ label: 'Mosaïque (proportions réelles)', value: 'masonry' }
				],
				default: 'editorial'
			},
			{ key: 'moreText', label: 'Lien « voir tout » : texte', type: 'text', default: '' },
			{ key: 'moreLink', label: 'Lien « voir tout » : adresse', type: 'link', default: '' }
		]
	},
	{
		id: 'artistindex',
		name: 'ArtistIndex',
		icon: 'list',
		category: 'content',
		description:
			'Index des artistes en très grand ; une œuvre suit le curseur au survol (image auto depuis les œuvres publiées)',
		defaultProps: {
			title: 'Artistes',
			items: [
				{ name: "Nom de l'artiste", href: '#', meta: 'Peinture' },
				{ name: "Nom de l'artiste", href: '#', meta: 'Sculpture' }
			]
		},
		defaultStyles: {},
		propsSchema: [
			{ key: 'title', label: 'Titre', type: 'text', default: 'Artistes' },
			{
				key: 'items',
				label: 'Artistes (JSON : name, href, meta, image)',
				type: 'array',
				default: []
			}
		]
	},
	{
		id: 'exhibitiontimeline',
		name: 'ExhibitionTimeline',
		icon: 'columns',
		category: 'content',
		description:
			'Frise des expositions : une année par panneau, défilement horizontal épinglé sur le site publié',
		defaultProps: {
			title: 'Expositions',
			intro: '',
			items: [
				{ year: '2025', title: "Titre de l'exposition", place: 'Lieu', artists: 'Artistes', images: [] }
			]
		},
		defaultStyles: {},
		propsSchema: [
			{ key: 'title', label: 'Titre', type: 'text', default: 'Expositions' },
			{ key: 'intro', label: 'Introduction', type: 'textarea', default: '' },
			{
				key: 'items',
				label: 'Expositions (JSON : year, title, place, dates, artists, images[])',
				type: 'array',
				default: []
			}
		]
	},
	{
		id: 'catalogueartist',
		name: 'CatalogueArtist',
		icon: 'user',
		category: 'content',
		description: "En-tête d'un artiste du catalogue : numéro, nom, origine et biographie",
		defaultProps: {
			index: 'I',
			name: "Nom de l'artiste",
			origin: '1970, Ville, PAYS',
			bio: 'Biographie de l’artiste. Utilisez des retours à la ligne pour séparer les paragraphes.'
		},
		defaultStyles: {},
		propsSchema: [
			{ key: 'index', label: 'Numéro (chiffre romain)', type: 'text', default: 'I' },
			{ key: 'name', label: 'Nom', type: 'text', default: '' },
			{ key: 'origin', label: 'Origine (année, ville, pays)', type: 'text', default: '' },
			{ key: 'bio', label: 'Biographie', type: 'textarea', default: '' }
		]
	},
	{
		id: 'catalogueartwork',
		name: 'CatalogueArtwork',
		icon: 'image',
		category: 'content',
		description:
			"Fiche d'œuvre : visuel + titre, année, technique, support, dimensions, prix, leasing. En vignette (grille) ou en notice (œuvre entière, prix en grand), avec numéro et bouton de demande",
		defaultProps: {
			image: '',
			title: 'TITRE',
			year: '2025',
			technique: 'Technique mixte',
			support: 'Toile',
			dimensions: '100 x 100',
			price: '10 000 €',
			leasing: '250€/mois',
			reference: '',
			artist: '',
			layout: 'card',
			imageSide: 'left',
			askButton: false,
			askPage: ''
		},
		defaultStyles: {},
		propsSchema: [
			{ key: 'image', label: 'Image', type: 'image', default: '' },
			{ key: 'title', label: 'Titre', type: 'text', default: '' },
			{ key: 'year', label: 'Année', type: 'text', default: '' },
			{ key: 'technique', label: 'Technique', type: 'text', default: '' },
			{ key: 'support', label: 'Support', type: 'text', default: '' },
			{ key: 'dimensions', label: 'Dimensions', type: 'text', default: '' },
			{ key: 'price', label: 'Prix', type: 'text', default: '' },
			{ key: 'leasing', label: 'Leasing', type: 'text', default: '' },
			{ key: 'reference', label: 'Numéro au catalogue', type: 'text', default: '' },
			{ key: 'artist', label: 'Artiste (repris dans la demande)', type: 'text', default: '' },
			{
				key: 'layout',
				label: 'Présentation',
				type: 'select',
				options: [
					{ label: 'Vignette', value: 'card' },
					{ label: 'Notice (œuvre entière, prix en grand)', value: 'notice' }
				],
				default: 'card'
			},
			{
				key: 'imageSide',
				label: 'Côté de l’image (en notice)',
				type: 'select',
				options: [
					{ label: 'À gauche', value: 'left' },
					{ label: 'À droite', value: 'right' }
				],
				default: 'left'
			},
			{ key: 'askButton', label: 'Bouton « Demander cette œuvre »', type: 'toggle', default: false },
			{ key: 'askPage', label: 'Page du formulaire (vide : cette page)', type: 'text', default: '', placeholder: '/contact' }
		]
	}
];