/**
 * LIGHTFRAME - Widget Registry
 * Central registry of all available widgets with their definitions
 */

import type { WidgetDefinition, Block } from '#lib/types/index.js';
import { localizedDefaults } from '#lib/content-i18n/widget-defaults.js';

// Widget component imports (will be added as we create them)
import Hero from '#lib/components/widgets/Hero.svelte';
import Text from '#lib/components/widgets/Text.svelte';
import Heading from '#lib/components/widgets/Heading.svelte';
import Button from '#lib/components/widgets/Button.svelte';
import Image from '#lib/components/widgets/Image.svelte';
import Section from '#lib/components/widgets/Section.svelte';
import Container from '#lib/components/widgets/Container.svelte';
import Spacer from '#lib/components/widgets/Spacer.svelte';
import Divider from '#lib/components/widgets/Divider.svelte';
import BlogList from '#lib/components/widgets/BlogList.svelte';
import BlogPost from '#lib/components/widgets/BlogPost.svelte';
import CollectionGrid from '#lib/components/widgets/CollectionGrid.svelte';
import Grid from '#lib/components/widgets/Grid.svelte';
import Gallery from '#lib/components/widgets/Gallery.svelte';
import ArtworkGrid from '#lib/components/widgets/ArtworkGrid.svelte';
import HeroPremium from '#lib/components/widgets/HeroPremium.svelte';
import CatalogueArtist from '#lib/components/widgets/CatalogueArtist.svelte';
import CatalogueArtwork from '#lib/components/widgets/CatalogueArtwork.svelte';
import InquiryForm from '#lib/components/widgets/InquiryForm.svelte';
import Marquee from '#lib/components/widgets/Marquee.svelte';
import ArtistIndex from '#lib/components/widgets/ArtistIndex.svelte';
import ExhibitionTimeline from '#lib/components/widgets/ExhibitionTimeline.svelte';
import PressWall from '#lib/components/widgets/PressWall.svelte';
import Figures from '#lib/components/widgets/Figures.svelte';
import SplitFeature from '#lib/components/widgets/SplitFeature.svelte';
import SiteSearch from '#lib/components/widgets/SiteSearch.svelte';

// Component registry - maps component names to Svelte components
export const components: Record<string, typeof Hero> = {
  Hero,
  Text,
  Heading,
  Button,
  Image,
  Section,
  Container,
  Spacer,
  Divider,
  BlogList,
  BlogPost,
  CollectionGrid,
  Grid,
  Gallery,
  ArtworkGrid,
  HeroPremium,
  CatalogueArtist,
  CatalogueArtwork,
  InquiryForm,
  Marquee,
  ArtistIndex,
  ExhibitionTimeline,
  PressWall,
  Figures,
  SplitFeature,
  SiteSearch
};

// Widget definitions with props schemas
export const widgetDefinitions: WidgetDefinition[] = [
  // ============================================
  // LAYOUT WIDGETS
  // ============================================
  {
    id: 'section',
    name: 'Section',
    icon: 'layout',
    category: 'layout',
    description: 'Full-width section container',
    isContainer: true,
    defaultProps: {},
    defaultStyles: {
      padding: '60px 40px',
      backgroundColor: 'transparent'
    },
    propsSchema: [],
    stylesSchema: [
      { key: 'padding', label: 'Padding', type: 'spacing', default: '60px 40px' },
      { key: 'backgroundColor', label: 'Background', type: 'color', default: 'transparent' },
      { key: 'minHeight', label: 'Min Height', type: 'text', default: 'auto' }
    ]
  },
  {
    id: 'container',
    name: 'Container',
    icon: 'box',
    category: 'layout',
    description: 'Centered content container',
    isContainer: true,
    defaultProps: {
      maxWidth: '1200px'
    },
    defaultStyles: {
      margin: '0 auto',
      padding: '0 20px'
    },
    propsSchema: [
      { key: 'maxWidth', label: 'Max Width', type: 'text', default: '1200px' }
    ]
  },
  {
    id: 'spacer',
    name: 'Spacer',
    icon: 'move-vertical',
    category: 'layout',
    description: 'Vertical spacing',
    defaultProps: {
      height: '40px'
    },
    defaultStyles: {},
    propsSchema: [
      { key: 'height', label: 'Height', type: 'text', default: '40px' }
    ]
  },
  {
    id: 'divider',
    name: 'Divider',
    icon: 'minus',
    category: 'layout',
    description: 'Horizontal line separator',
    defaultProps: {},
    defaultStyles: {
      borderTop: '1px solid #e5e7eb',
      margin: '40px 0'
    },
    propsSchema: [],
    stylesSchema: [
      { key: 'borderTop', label: 'Border', type: 'text', default: '1px solid #e5e7eb' },
      { key: 'margin', label: 'Margin', type: 'spacing', default: '40px 0' }
    ]
  },

  // ============================================
  // BASIC WIDGETS
  // ============================================
  {
    id: 'heading',
    name: 'Heading',
    icon: 'type',
    category: 'basic',
    description: 'Title text (H1-H6)',
    defaultProps: {
      text: 'Your Heading Here',
      level: 'h2'
    },
    defaultStyles: {
      fontSize: '32px',
      fontWeight: '700',
      color: '#1f2937',
      marginBottom: '16px'
    },
    propsSchema: [
      { key: 'text', label: 'Text', type: 'text', default: 'Heading' },
      {
        key: 'level',
        label: 'Level',
        type: 'select',
        options: [
          { label: 'H1', value: 'h1' },
          { label: 'H2', value: 'h2' },
          { label: 'H3', value: 'h3' },
          { label: 'H4', value: 'h4' },
          { label: 'H5', value: 'h5' },
          { label: 'H6', value: 'h6' }
        ],
        default: 'h2'
      }
    ]
  },
  {
    id: 'text',
    name: 'Text',
    icon: 'align-left',
    category: 'basic',
    description: 'Paragraph text',
    defaultProps: {
      content: 'Lorem ipsum dolor sit amet, consectetur adipiscing elit. Sed do eiusmod tempor incididunt ut labore et dolore magna aliqua.'
    },
    defaultStyles: {
      fontSize: '16px',
      lineHeight: '1.7',
      color: '#4b5563'
    },
    propsSchema: [
      { key: 'content', label: 'Content', type: 'textarea', default: 'Enter your text here...' }
    ]
  },
  {
    id: 'button',
    name: 'Button',
    icon: 'mouse-pointer-click',
    category: 'basic',
    description: 'Clickable button',
    defaultProps: {
      text: 'Click Me',
      link: '#',
      variant: 'primary',
      size: 'md'
    },
    defaultStyles: {},
    propsSchema: [
      { key: 'text', label: 'Text', type: 'text', default: 'Click me' },
      { key: 'link', label: 'Link', type: 'link', default: '#' },
      {
        key: 'variant',
        label: 'Variant',
        type: 'select',
        options: [
          { label: 'Primary', value: 'primary' },
          { label: 'Secondary', value: 'secondary' },
          { label: 'Outline', value: 'outline' },
          { label: 'Ghost', value: 'ghost' }
        ],
        default: 'primary'
      },
      {
        key: 'size',
        label: 'Size',
        type: 'select',
        options: [
          { label: 'Small', value: 'sm' },
          { label: 'Medium', value: 'md' },
          { label: 'Large', value: 'lg' }
        ],
        default: 'md'
      }
    ]
  },
  {
    id: 'image',
    name: 'Image',
    icon: 'image',
    category: 'basic',
    description: 'Image element',
    defaultProps: {
      src: 'https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?w=800&h=600&fit=crop',
      alt: 'Image description'
    },
    defaultStyles: {
      width: '100%',
      borderRadius: '8px'
    },
    propsSchema: [
      { key: 'src', label: 'Image URL', type: 'image', default: '' },
      { key: 'alt', label: 'Alt Text', type: 'text', default: '' }
    ]
  },

  // ============================================
  // CONTENT WIDGETS
  // ============================================
  {
    id: 'hero',
    name: 'Hero',
    icon: 'layout-template',
    category: 'content',
    description: 'Hero section with title and CTA',
    defaultProps: {
      title: 'Welcome to Lightframe',
      subtitle: 'Build beautiful websites without code',
      buttonText: 'Get Started',
      buttonLink: '#',
      backgroundImage: ''
    },
    defaultStyles: {
      padding: '100px 40px',
      textAlign: 'center',
      backgroundColor: '#6366f1',
      color: '#ffffff'
    },
    propsSchema: [
      { key: 'title', label: 'Title', type: 'text', default: 'Welcome' },
      { key: 'subtitle', label: 'Subtitle', type: 'text', default: 'Your subtitle here' },
      { key: 'buttonText', label: 'Button Text', type: 'text', default: 'Get Started' },
      { key: 'buttonLink', label: 'Button Link', type: 'link', default: '#' },
      { key: 'backgroundImage', label: 'Background Image', type: 'image', default: '' }
    ]
  },

  // ============================================
  // CMS / CONTENT WIDGETS
  // ============================================
  {
    id: 'bloglist',
    name: 'BlogList',
    icon: 'list',
    category: 'content',
    description: 'Latest published blog posts as cards',
    defaultProps: {
      title: 'Latest Posts',
      count: 3,
      columns: 3,
      showExcerpt: true,
      showImage: true
    },
    defaultStyles: {
      padding: '40px 24px',
      maxWidth: '1200px',
      margin: '0 auto'
    },
    propsSchema: [
      { key: 'title', label: 'Title', type: 'text', default: 'Latest Posts' },
      { key: 'count', label: 'Post count', type: 'number', default: 3, min: 1, max: 12 },
      { key: 'columns', label: 'Columns', type: 'number', default: 3, min: 1, max: 6 },
      { key: 'showExcerpt', label: 'Show excerpt', type: 'toggle', default: true },
      { key: 'showImage', label: 'Show image', type: 'toggle', default: true }
    ],
    stylesSchema: [
      { key: 'padding', label: 'Padding', type: 'spacing', default: '40px 24px' },
      { key: 'maxWidth', label: 'Max width', type: 'text', default: '1200px' }
    ]
  },
  {
    id: 'sitesearch',
    name: 'SiteSearch',
    icon: 'search',
    category: 'content',
    description: 'Search box for the site; shows the results on the /search page',
    // Textes vides : ceux par défaut, dans la langue de la page.
    defaultProps: {
      title: '',
      placeholder: '',
      buttonText: ''
    },
    defaultStyles: {
      padding: '24px',
      maxWidth: '720px',
      margin: '0 auto'
    },
    propsSchema: [
      { key: 'title', label: 'Title', type: 'text', default: '' },
      { key: 'placeholder', label: 'Placeholder', type: 'text', default: '' },
      { key: 'buttonText', label: 'Button text', type: 'text', default: '' }
    ],
    stylesSchema: [
      { key: 'padding', label: 'Padding', type: 'spacing', default: '24px' },
      { key: 'maxWidth', label: 'Max width', type: 'text', default: '720px' }
    ]
  },
  {
    id: 'blogpost',
    name: 'BlogPost',
    icon: 'file-text',
    category: 'content',
    description: 'Single blog article layout',
    defaultProps: {
      title: 'Article title',
      content: 'Write the body of your article here. Use line breaks for paragraphs.',
      author: 'Author name',
      date: '2026-04-05',
      featuredImage:
        'https://images.unsplash.com/photo-1499750310107-5fef28a66643?w=1200&h=600&fit=crop',
      category: 'Design'
    },
    defaultStyles: {
      padding: '32px 24px'
    },
    propsSchema: [
      { key: 'title', label: 'Title', type: 'text', default: '' },
      { key: 'content', label: 'Content', type: 'textarea', default: '' },
      { key: 'author', label: 'Author', type: 'text', default: '' },
      { key: 'date', label: 'Date', type: 'text', default: '' },
      { key: 'featuredImage', label: 'Featured image', type: 'image', default: '' },
      { key: 'category', label: 'Category', type: 'text', default: '' }
    ]
  },
  {
    id: 'collectiongrid',
    name: 'CollectionGrid',
    icon: 'layout-grid',
    category: 'content',
    description: 'Collection items as cards (key/value rows)',
    defaultProps: {
      title: 'Items',
      columns: 3,
      layout: 'grid',
      items: [
        { name: 'Starter', price: '$12', detail: 'Soup + main' },
        { name: 'Chef', price: '$24', detail: 'Seasonal menu' },
        { name: 'Family', price: '$48', detail: 'Shared plates' }
      ]
    },
    defaultStyles: {
      padding: '40px 24px',
      maxWidth: '1200px',
      margin: '0 auto'
    },
    propsSchema: [
      { key: 'title', label: 'Title', type: 'text', default: 'Items' },
      { key: 'columns', label: 'Columns', type: 'number', default: 3, min: 1, max: 6 },
      {
        key: 'layout',
        label: 'Layout',
        type: 'select',
        options: [
          { label: 'Grid', value: 'grid' },
          { label: 'List', value: 'list' }
        ],
        default: 'grid'
      },
      { key: 'items', label: 'Items (JSON array)', type: 'array', default: [] }
    ]
  },
  {
    id: 'grid',
    name: 'Grid',
    icon: 'columns',
    category: 'layout',
    description: 'Multi-column CSS grid for nested blocks',
    isContainer: true,
    defaultProps: {
      columns: 3,
      gap: '20px'
    },
    defaultStyles: {
      padding: '0',
      width: '100%'
    },
    propsSchema: [
      { key: 'columns', label: 'Columns', type: 'number', default: 3, min: 1, max: 12 },
      { key: 'gap', label: 'Gap', type: 'text', default: '20px' }
    ]
  },
  {
    id: 'gallery',
    name: 'Gallery',
    icon: 'images',
    category: 'media',
    description: 'Image gallery (masonry-style columns)',
    defaultProps: {
      columns: 3,
      gap: '8px',
      images: [
        {
          src: 'https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?w=600&h=800&fit=crop',
          alt: 'Abstract'
        },
        {
          src: 'https://images.unsplash.com/photo-1634017839464-5c339ebe3cb4?w=600&h=500&fit=crop',
          alt: 'Gradient'
        },
        {
          src: 'https://images.unsplash.com/photo-1558591710-4b4a1ae0f04d?w=600&h=700&fit=crop',
          alt: 'Texture'
        }
      ]
    },
    defaultStyles: {
      padding: '24px 0',
      maxWidth: '1200px',
      margin: '0 auto'
    },
    propsSchema: [
      { key: 'columns', label: 'Columns', type: 'number', default: 3, min: 1, max: 6 },
      { key: 'gap', label: 'Gap', type: 'text', default: '8px' },
      { key: 'images', label: 'Images (JSON array)', type: 'array', default: [] }
    ]
  },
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
    id: 'marquee',
    name: 'Marquee',
    icon: 'minus',
    category: 'content',
    description: 'Bandeau en défilement continu : mots en très grand ou logos',
    defaultProps: {
      items: ['Peinture', 'Sculpture', 'Photographie'],
      variant: 'text',
      speed: 40,
      direction: 'left'
    },
    defaultStyles: {},
    propsSchema: [
      {
        key: 'items',
        label: 'Éléments (JSON : textes, ou objets text / image / href)',
        type: 'array',
        default: []
      },
      {
        key: 'variant',
        label: 'Type',
        type: 'select',
        options: [
          { label: 'Texte', value: 'text' },
          { label: 'Logos', value: 'logos' }
        ],
        default: 'text'
      },
      { key: 'speed', label: 'Durée d’un tour (s)', type: 'number', default: 40, min: 8, max: 180 },
      {
        key: 'direction',
        label: 'Sens',
        type: 'select',
        options: [
          { label: 'Vers la gauche', value: 'left' },
          { label: 'Vers la droite', value: 'right' }
        ],
        default: 'left'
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
    id: 'presswall',
    name: 'PressWall',
    icon: 'layout-grid',
    category: 'content',
    description: 'Mur de presse : logos, extraits et liens vers les articles',
    defaultProps: {
      title: 'Presse',
      columns: 4,
      items: [{ name: 'Titre de presse', logo: '', href: '', excerpt: '', date: '2025' }]
    },
    defaultStyles: {},
    propsSchema: [
      { key: 'title', label: 'Titre', type: 'text', default: 'Presse' },
      { key: 'columns', label: 'Colonnes (grand écran)', type: 'number', default: 4, min: 2, max: 6 },
      {
        key: 'items',
        label: 'Articles (JSON : name, logo, href, excerpt, date)',
        type: 'array',
        default: []
      }
    ]
  },
  {
    id: 'figures',
    name: 'Figures',
    icon: 'type',
    category: 'content',
    description: 'Chiffres clés en très grand, animés à l’apparition sur le site publié',
    defaultProps: {
      title: '',
      items: [
        { value: '12', label: 'Artistes représentés' },
        { value: '8', label: 'Expositions' }
      ]
    },
    defaultStyles: {},
    propsSchema: [
      { key: 'title', label: 'Titre', type: 'text', default: '' },
      {
        key: 'items',
        label: 'Chiffres (JSON : value, label, prefix, suffix)',
        type: 'array',
        default: []
      }
    ]
  },
  {
    id: 'splitfeature',
    name: 'SplitFeature',
    icon: 'columns',
    category: 'content',
    description: 'Image et texte côte à côte, avec parallaxe douce sur le site publié',
    defaultProps: {
      label: '',
      title: 'Un titre fort.',
      content: 'Un paragraphe de présentation.\n\nUne ligne vide sépare les paragraphes.',
      image: '',
      imageAlt: '',
      caption: '',
      imagePosition: 'left',
      ctaText: '',
      ctaLink: '#'
    },
    defaultStyles: {},
    propsSchema: [
      { key: 'label', label: 'Surtitre', type: 'text', default: '' },
      { key: 'title', label: 'Titre', type: 'text', default: '' },
      { key: 'content', label: 'Texte', type: 'textarea', default: '' },
      { key: 'image', label: 'Image', type: 'image', default: '' },
      { key: 'imageAlt', label: 'Texte alternatif', type: 'text', default: '' },
      { key: 'caption', label: 'Légende', type: 'text', default: '' },
      {
        key: 'imagePosition',
        label: 'Position de l’image',
        type: 'select',
        options: [
          { label: 'À gauche', value: 'left' },
          { label: 'À droite', value: 'right' }
        ],
        default: 'left'
      },
      { key: 'ctaText', label: 'Bouton : texte', type: 'text', default: '' },
      { key: 'ctaLink', label: 'Bouton : lien', type: 'link', default: '#' }
    ]
  },
  {
    id: 'inquiryform',
    name: 'InquiryForm',
    icon: 'mail',
    category: 'forms',
    description:
      'Formulaire de demande (intérêt pour une œuvre, contact). Enregistre le lead et notifie la galerie.',
    defaultProps: {
      title: 'Cette œuvre vous intéresse ?',
      description: 'Laissez-nous vos coordonnées, nous revenons vers vous rapidement.',
      submitLabel: 'Envoyer ma demande',
      successMessage:
        'Merci, votre demande est bien enregistrée. Nous vous répondons très vite.',
      messagePlaceholder: 'Votre message (facultatif)',
      showPhone: true,
      consentText: 'Vos informations servent uniquement à traiter votre demande.',
      subjectType: 'contact',
      subjectId: '',
      subjectLabel: ''
    },
    defaultStyles: {},
    propsSchema: [
      { key: 'title', label: 'Titre', type: 'text', default: 'Cette œuvre vous intéresse ?' },
      { key: 'description', label: 'Introduction', type: 'textarea', default: '' },
      { key: 'submitLabel', label: 'Libellé du bouton', type: 'text', default: 'Envoyer ma demande' },
      { key: 'successMessage', label: 'Message de confirmation', type: 'textarea', default: '' },
      { key: 'messagePlaceholder', label: 'Placeholder du message', type: 'text', default: '' },
      { key: 'showPhone', label: 'Champ téléphone', type: 'toggle', default: true },
      { key: 'consentText', label: 'Mention RGPD', type: 'textarea', default: '' },
      {
        key: 'subjectType',
        label: 'Type de demande',
        type: 'select',
        default: 'contact',
        options: [
          { label: 'Contact général', value: 'contact' },
          { label: 'Œuvre', value: 'artwork' },
          { label: 'Artiste', value: 'artist' },
          { label: 'Exposition', value: 'exhibition' }
        ]
      },
      { key: 'subjectLabel', label: 'Objet affiché', type: 'text', default: '' }
    ]
  },
  {
    id: 'heropremium',
    name: 'HeroPremium',
    icon: 'layout-template',
    category: 'content',
    description: 'Editorial hero: oversized light typography, generous whitespace, optional full-bleed image',
    defaultProps: {
      label: '',
      title: 'Une vision.\nUn espace.',
      subtitle: '',
      align: 'left',
      backgroundImage: '',
      ctaText: '',
      ctaLink: '#'
    },
    defaultStyles: {},
    propsSchema: [
      { key: 'label', label: 'Eyebrow label', type: 'text', default: '' },
      { key: 'title', label: 'Title (line breaks allowed)', type: 'textarea', default: 'Une vision.\nUn espace.' },
      { key: 'subtitle', label: 'Subtitle', type: 'textarea', default: '' },
      {
        key: 'align',
        label: 'Alignment',
        type: 'select',
        options: [
          { label: 'Left', value: 'left' },
          { label: 'Center', value: 'center' }
        ],
        default: 'left'
      },
      { key: 'backgroundImage', label: 'Background image', type: 'image', default: '' },
      { key: 'ctaText', label: 'CTA text', type: 'text', default: '' },
      { key: 'ctaLink', label: 'CTA link', type: 'link', default: '#' }
    ]
  },

  // ============================================
  // CATALOGUE WIDGETS (galerie d'art)
  // ============================================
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
    description: "Fiche d'œuvre : visuel + titre, année, technique, support, dimensions, prix, leasing. En vignette (grille) ou en notice (œuvre entière, prix en grand), avec numéro et bouton de demande",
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

// ============================================
// HELPER FUNCTIONS
// ============================================

/**
 * Get widget definition by ID
 */
export function getWidgetDefinition(id: string): WidgetDefinition | undefined {
  return widgetDefinitions.find(w => w.id === id);
}

/**
 * Get widgets by category
 */
export function getWidgetsByCategory(category: string): WidgetDefinition[] {
  return widgetDefinitions.filter(w => w.category === category);
}

/**
 * Get all widget categories
 */
export function getCategories(): string[] {
  return [...new Set(widgetDefinitions.map(w => w.category))];
}

/**
 * Create a new block instance from a widget definition. With `lang` (main language of the site),
 * the sample texts are written in that language.
 */
export function createBlockFromWidget(widgetId: string, lang?: string): Block | null {
  const widget = getWidgetDefinition(widgetId);
  if (!widget) return null;

  const block: Block = {
    id: crypto.randomUUID(),
    component: widget.name,
    props: lang ? localizedDefaults(widget.id, widget.defaultProps, lang) : { ...widget.defaultProps },
    styles: { ...widget.defaultStyles }
  };
  if (widget.isContainer) {
    block.children = [];
  }
  return block;
}

/** True if this block component can hold nested children (InnerBlocks). */
export function isContainerComponent(component: string): boolean {
  return widgetDefinitions.some((w) => w.name === component && w.isContainer);
}

/**
 * Get component by name
 */
export function getComponent(name: string): typeof Hero | undefined {
  return components[name];
}

/**
 * Category icons
 */
export const categoryIcons: Record<string, string> = {
  layout: 'layout',
  basic: 'type',
  media: 'image',
  content: 'file-text',
  forms: 'clipboard',
  navigation: 'menu'
};
