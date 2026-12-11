/**
 * LIGHTFRAME - Widget Registry
 * Central registry of all available widgets with their definitions
 */

import type { WidgetDefinition, Block } from '#lib/types/index.js';
import { localizedDefaults } from '#lib/content-i18n/widget-defaults.js';

import { extensionWidgetDefinitions } from '#lib/extensions/widget-definitions.js';

// Widget definitions with props schemas
const coreWidgetDefinitions: WidgetDefinition[] = [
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
      { key: 'alt', label: 'Alt Text', type: 'text', default: '' },
      { key: 'link', label: 'Link', type: 'link', default: '' }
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
      backgroundImage: '',
      overlayOpacity: 0.4,
      overlayCss: '',
      showOverlay: true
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
      { key: 'backgroundImage', label: 'Background Image', type: 'image', default: '' },
      { key: 'overlayOpacity', label: 'Overlay opacity (0–1)', type: 'text', default: '0.4' },
      { key: 'overlayCss', label: 'Overlay CSS (optional)', type: 'text', default: '' },
      { key: 'showOverlay', label: 'Show overlay on photo', type: 'toggle', default: true }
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
    description: 'Collection items as cards (live collection by slug or manual rows)',
    defaultProps: {
      title: 'Items',
      collectionSlug: '',
      limit: 0,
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
      { key: 'collectionSlug', label: 'Collection slug (live data)', type: 'text', default: '' },
      { key: 'limit', label: 'Max items (0 = all)', type: 'number', default: 0, min: 0, max: 100 },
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
      {
        key: 'items',
        label: 'Items',
        type: 'array',
        default: [],
        itemLabelKey: 'title',
        itemSchema: [
          { key: 'title', label: 'Title', type: 'text', default: '' },
          { key: 'description', label: 'Description', type: 'textarea', default: '' },
          { key: 'image', label: 'Image', type: 'image', default: '' },
          { key: 'link', label: 'Link', type: 'link', default: '' }
        ]
      }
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
      gap: '20px',
      alignItems: 'start',
      templateColumns: ''
    },
    defaultStyles: {
      padding: '0',
      width: '100%'
    },
    propsSchema: [
      { key: 'columns', label: 'Columns', type: 'number', default: 3, min: 1, max: 12 },
      { key: 'gap', label: 'Gap', type: 'text', default: '20px' },
      {
        key: 'alignItems',
        label: 'Vertical alignment',
        type: 'select',
        default: 'start',
        options: [
          { label: 'Top', value: 'start' },
          { label: 'Center', value: 'center' },
          { label: 'Bottom', value: 'end' },
          { label: 'Stretch', value: 'stretch' }
        ]
      },
      { key: 'templateColumns', label: 'Custom columns (CSS)', type: 'text', default: '' }
    ]
  },
  {
    id: 'gallery',
    name: 'Gallery',
    icon: 'images',
    category: 'media',
    description: 'Image gallery (masonry-style columns or regular grid)',
    defaultProps: {
      columns: 3,
      gap: '8px',
      layout: 'masonry',
      borderRadius: '10px',
      aspectRatio: '',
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
      {
        key: 'layout',
        label: 'Layout',
        type: 'select',
        default: 'masonry',
        options: [
          { label: 'Masonry', value: 'masonry' },
          { label: 'Grid', value: 'grid' }
        ]
      },
      { key: 'borderRadius', label: 'Border radius', type: 'text', default: '10px' },
      { key: 'aspectRatio', label: 'Aspect ratio', type: 'text', default: '' },
      {
        key: 'images',
        label: 'Images',
        type: 'array',
        default: [],
        itemLabelKey: 'alt',
        itemSchema: [
          { key: 'src', label: 'Image', type: 'image', default: '' },
          { key: 'alt', label: 'Alt text', type: 'text', default: '' }
        ]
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
        label: 'Éléments',
        type: 'array',
        default: [],
        itemLabelKey: 'text',
        itemSchema: [
          { key: 'text', label: 'Texte', type: 'text', default: '' },
          { key: 'image', label: 'Logo (image)', type: 'image', default: '' },
          { key: 'href', label: 'Lien', type: 'link', default: '' }
        ]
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
        label: 'Articles',
        type: 'array',
        default: [],
        itemLabelKey: 'name',
        itemSchema: [
          { key: 'name', label: 'Média / Titre', type: 'text', default: '' },
          { key: 'logo', label: 'Logo', type: 'image', default: '' },
          { key: 'href', label: 'Lien', type: 'link', default: '' },
          { key: 'excerpt', label: 'Extrait', type: 'textarea', default: '' },
          { key: 'date', label: 'Date', type: 'text', default: '' }
        ]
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
        label: 'Chiffres',
        type: 'array',
        default: [],
        itemLabelKey: 'label',
        itemSchema: [
          { key: 'prefix', label: 'Préfixe', type: 'text', default: '' },
          { key: 'value', label: 'Valeur', type: 'text', default: '0' },
          { key: 'suffix', label: 'Suffixe', type: 'text', default: '' },
          { key: 'label', label: 'Libellé', type: 'text', default: '' }
        ]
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
      subjectLabel: '',
      recipientEmail: '',
      variant: 'boxed'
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
        key: 'variant',
        label: 'Style',
        type: 'select',
        default: 'boxed',
        options: [
          { label: 'Encadré', value: 'boxed' },
          { label: 'Souligné minimaliste', value: 'underline' }
        ]
      },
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
      { key: 'subjectLabel', label: 'Objet affiché', type: 'text', default: '' },
      {
        key: 'recipientEmail',
        label: 'Destinataire e-mail (spécifique à ce formulaire)',
        type: 'text',
        default: '',
        placeholder: 'contact@exemple.fr'
      }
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
      overlayGradient: '',
      showOverlay: true,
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
      { key: 'overlayGradient', label: 'Overlay gradient CSS', type: 'text', default: '' },
      { key: 'showOverlay', label: 'Show overlay on photo', type: 'toggle', default: true },
      { key: 'ctaText', label: 'CTA text', type: 'text', default: '' },
      { key: 'ctaLink', label: 'CTA link', type: 'link', default: '#' }
    ]
  },
  // ============================================
  // TEMPLATE PARTS & MEDIA WIDGETS
  // ============================================
  {
    id: 'sitelogo',
    name: 'SiteLogo',
    icon: 'image',
    category: 'layout',
    description: 'Site logo or wordmark linking to the homepage',
    defaultProps: {
      src: '',
      text: '',
      href: '/',
      maxHeight: '44px',
      align: 'left'
    },
    defaultStyles: {},
    propsSchema: [
      { key: 'src', label: 'Logo image', type: 'image', default: '' },
      { key: 'text', label: 'Fallback text', type: 'text', default: '' },
      { key: 'href', label: 'Link', type: 'link', default: '/' },
      { key: 'maxHeight', label: 'Max height', type: 'text', default: '44px' },
      {
        key: 'align',
        label: 'Alignment',
        type: 'select',
        default: 'left',
        options: [
          { label: 'Left', value: 'left' },
          { label: 'Center', value: 'center' },
          { label: 'Right', value: 'right' }
        ]
      }
    ]
  },
  {
    id: 'navmenu',
    name: 'NavMenu',
    icon: 'menu',
    category: 'layout',
    description: 'Editable navigation menu with optional separators and mobile drawer',
    defaultProps: {
      menuSlug: 'primary',
      separator: 'none',
      uppercase: false,
      underlineActive: false,
      align: 'right',
      gap: '1.25rem',
      mobileMenu: true
    },
    defaultStyles: {},
    propsSchema: [
      {
        key: 'menuSlug',
        label: 'Menu',
        type: 'select',
        default: 'primary',
        options: [
          { label: 'Primary', value: 'primary' },
          { label: 'Footer', value: 'footer' },
          { label: 'Legal', value: 'legal' }
        ]
      },
      {
        key: 'separator',
        label: 'Separator',
        type: 'select',
        default: 'none',
        options: [
          { label: 'None', value: 'none' },
          { label: 'Slash (/)', value: 'slash' },
          { label: 'Dot (·)', value: 'dot' },
          { label: 'Pipe (|)', value: 'pipe' }
        ]
      },
      { key: 'uppercase', label: 'Uppercase', type: 'toggle', default: false },
      { key: 'underlineActive', label: 'Underline active link', type: 'toggle', default: false },
      {
        key: 'align',
        label: 'Alignment',
        type: 'select',
        default: 'right',
        options: [
          { label: 'Left', value: 'left' },
          { label: 'Center', value: 'center' },
          { label: 'Right', value: 'right' }
        ]
      },
      { key: 'gap', label: 'Gap', type: 'text', default: '1.25rem' },
      { key: 'mobileMenu', label: 'Mobile burger menu', type: 'toggle', default: true }
    ]
  },
  {
    id: 'languageswitcher',
    name: 'LanguageSwitcher',
    icon: 'globe',
    category: 'layout',
    description: 'Language selector with flags and dropdown, inline or pills layout',
    defaultProps: {
      style: 'dropdown',
      showFlags: true,
      labelMode: 'code',
      align: 'right',
      textColor: '',
      bgColor: '',
      borderRadius: '999px'
    },
    defaultStyles: {},
    propsSchema: [
      {
        key: 'style',
        label: 'Display style',
        type: 'select',
        default: 'dropdown',
        options: [
          { label: 'Dropdown (FR ▾)', value: 'dropdown' },
          { label: 'Inline list', value: 'inline' },
          { label: 'Pills', value: 'pills' }
        ]
      },
      { key: 'showFlags', label: 'Show flags', type: 'toggle', default: true },
      {
        key: 'labelMode',
        label: 'Label',
        type: 'select',
        default: 'code',
        options: [
          { label: 'Code (FR, EN)', value: 'code' },
          { label: 'Native name (Français)', value: 'name' },
          { label: 'Name + code', value: 'both' }
        ]
      },
      {
        key: 'align',
        label: 'Alignment',
        type: 'select',
        default: 'right',
        options: [
          { label: 'Left', value: 'left' },
          { label: 'Center', value: 'center' },
          { label: 'Right', value: 'right' }
        ]
      },
      { key: 'textColor', label: 'Text color', type: 'color', default: '' },
      { key: 'bgColor', label: 'Background color', type: 'color', default: '' },
      { key: 'borderRadius', label: 'Corner radius', type: 'text', default: '999px' }
    ]
  },
  {
    id: 'siderail',
    name: 'SideRail',
    icon: 'panel-left',
    category: 'layout',
    description: 'Fixed vertical label or link pinned to the edge of the screen',
    defaultProps: {
      text: '@account',
      href: '',
      side: 'left',
      offset: '24px'
    },
    defaultStyles: {},
    propsSchema: [
      { key: 'text', label: 'Text', type: 'text', default: '@account' },
      { key: 'href', label: 'Link', type: 'link', default: '' },
      {
        key: 'side',
        label: 'Side',
        type: 'select',
        default: 'left',
        options: [
          { label: 'Left', value: 'left' },
          { label: 'Right', value: 'right' }
        ]
      },
      { key: 'offset', label: 'Edge offset', type: 'text', default: '24px' }
    ]
  },
  {
    id: 'fadeslider',
    name: 'FadeSlider',
    icon: 'images',
    category: 'media',
    description: 'Cross-fade image slideshow with zero client hydration',
    defaultProps: {
      images: [],
      intervalMs: 4500,
      aspectRatio: '16 / 9',
      borderRadius: '0px',
      objectFit: 'cover'
    },
    defaultStyles: {},
    propsSchema: [
      {
        key: 'images',
        label: 'Images',
        type: 'array',
        default: [],
        itemLabelKey: 'alt',
        itemSchema: [
          { key: 'src', label: 'Image', type: 'image', default: '' },
          { key: 'alt', label: 'Alt text', type: 'text', default: '' }
        ]
      },
      { key: 'intervalMs', label: 'Interval (ms)', type: 'number', default: 4500, min: 1500, max: 30000 },
      { key: 'aspectRatio', label: 'Aspect ratio', type: 'text', default: '16 / 9' },
      { key: 'borderRadius', label: 'Border radius', type: 'text', default: '0px' },
      {
        key: 'objectFit',
        label: 'Fit',
        type: 'select',
        default: 'cover',
        options: [
          { label: 'Cover', value: 'cover' },
          { label: 'Contain', value: 'contain' }
        ]
      }
    ]
  },
  {
    id: 'video',
    name: 'Video',
    icon: 'play',
    category: 'media',
    description: 'YouTube, Vimeo or MP4 video with lightweight click-to-load facade',
    defaultProps: {
      url: '',
      title: 'Video',
      poster: '',
      aspectRatio: '16 / 9',
      borderRadius: '0px'
    },
    defaultStyles: {},
    propsSchema: [
      { key: 'url', label: 'Video URL (YouTube, Vimeo, MP4)', type: 'text', default: '' },
      { key: 'title', label: 'Accessible title', type: 'text', default: 'Video' },
      { key: 'poster', label: 'Poster image (optional)', type: 'image', default: '' },
      { key: 'aspectRatio', label: 'Aspect ratio', type: 'text', default: '16 / 9' },
      { key: 'borderRadius', label: 'Border radius', type: 'text', default: '0px' }
    ]
  },
  // ============================================
  // DESIGN & CONVERSION WIDGETS (100% static-safe)
  // ============================================
  {
    id: 'accordion',
    name: 'Accordion',
    icon: 'list',
    category: 'content',
    description: 'FAQ accordéon en HTML natif (<details>/<summary>), sans JavaScript',
    defaultProps: {
      title: 'Questions fréquentes',
      variant: 'bordered',
      openFirst: true,
      items: [
        { question: 'Comment fonctionne la livraison ?', answer: 'Nous expédions sous 48 h ouvrées avec suivi.' },
        { question: 'Puis-je modifier ma commande ?', answer: 'Oui, contactez-nous avant l’expédition.' }
      ]
    },
    defaultStyles: { padding: '24px 0' },
    propsSchema: [
      { key: 'title', label: 'Titre', type: 'text', default: 'Questions fréquentes' },
      {
        key: 'variant',
        label: 'Style',
        type: 'select',
        default: 'bordered',
        options: [
          { label: 'Encadré', value: 'bordered' },
          { label: 'Minimal', value: 'minimal' }
        ]
      },
      { key: 'openFirst', label: 'Ouvrir le premier élément', type: 'toggle', default: true },
      {
        key: 'items',
        label: 'Questions',
        type: 'array',
        default: [],
        itemLabelKey: 'question',
        itemSchema: [
          { key: 'question', label: 'Question', type: 'text', default: '' },
          { key: 'answer', label: 'Réponse', type: 'textarea', default: '' }
        ]
      }
    ]
  },
  {
    id: 'tabs',
    name: 'Tabs',
    icon: 'columns',
    category: 'content',
    description: 'Onglets interactifs en CSS pur (zéro JavaScript)',
    defaultProps: {
      align: 'left',
      items: [
        { label: 'Présentation', title: 'Une approche simple', content: 'Présentez votre offre clairement par onglets.' },
        { label: 'Détails', title: 'Tout est inclus', content: 'Ajoutez jusqu’à 6 onglets éditables visuellement.' }
      ]
    },
    defaultStyles: { padding: '24px 0' },
    propsSchema: [
      {
        key: 'align',
        label: 'Alignement',
        type: 'select',
        default: 'left',
        options: [
          { label: 'Gauche', value: 'left' },
          { label: 'Centré', value: 'center' }
        ]
      },
      {
        key: 'items',
        label: 'Onglets',
        type: 'array',
        default: [],
        itemLabelKey: 'label',
        itemSchema: [
          { key: 'label', label: 'Libellé de l’onglet', type: 'text', default: '' },
          { key: 'title', label: 'Titre du panneau', type: 'text', default: '' },
          { key: 'content', label: 'Contenu', type: 'textarea', default: '' }
        ]
      }
    ]
  },
  {
    id: 'iconcards',
    name: 'IconCards',
    icon: 'layout-grid',
    category: 'content',
    description: 'Grille de cartes fonctionnalités ou services avec badge',
    defaultProps: {
      title: 'Nos atouts',
      columns: 3,
      variant: 'card',
      items: [
        { badge: '01', title: 'Rapide', description: 'Pages statiques ultra légères sans script inutile.', link: '' },
        { badge: '02', title: 'Flexible', description: 'Personnalisez mise en page, couleurs et polices.', link: '' },
        { badge: '03', title: 'Fiable', description: 'Hébergement mondial et sauvegarde intégrée.', link: '' }
      ]
    },
    defaultStyles: { padding: '24px 0' },
    propsSchema: [
      { key: 'title', label: 'Titre', type: 'text', default: '' },
      { key: 'columns', label: 'Colonnes', type: 'number', default: 3, min: 1, max: 4 },
      {
        key: 'variant',
        label: 'Style',
        type: 'select',
        default: 'card',
        options: [
          { label: 'Cartes', value: 'card' },
          { label: 'Minimal', value: 'minimal' }
        ]
      },
      {
        key: 'items',
        label: 'Cartes',
        type: 'array',
        default: [],
        itemLabelKey: 'title',
        itemSchema: [
          { key: 'badge', label: 'Badge / Numéro', type: 'text', default: '' },
          { key: 'title', label: 'Titre', type: 'text', default: '' },
          { key: 'description', label: 'Description', type: 'textarea', default: '' },
          { key: 'link', label: 'Lien', type: 'link', default: '' }
        ]
      }
    ]
  },
  {
    id: 'testimonials',
    name: 'Testimonials',
    icon: 'align-left',
    category: 'content',
    description: 'Grille de témoignages et avis clients',
    defaultProps: {
      title: 'Ils nous font confiance',
      columns: 3,
      items: [
        { quote: 'Mise en ligne en une après-midi et performances impeccables.', author: 'Camille Laurent', role: 'Directrice créative', avatar: '' },
        { quote: 'Un éditeur clair que toute l’équipe maîtrise sans formation.', author: 'Thomas Moreau', role: 'Fondateur', avatar: '' },
        { quote: 'Notre site charge instantanément sur mobile.', author: 'Claire Bernard', role: 'Responsable produit', avatar: '' }
      ]
    },
    defaultStyles: { padding: '24px 0' },
    propsSchema: [
      { key: 'title', label: 'Titre', type: 'text', default: '' },
      { key: 'columns', label: 'Colonnes', type: 'number', default: 3, min: 1, max: 3 },
      {
        key: 'items',
        label: 'Témoignages',
        type: 'array',
        default: [],
        itemLabelKey: 'author',
        itemSchema: [
          { key: 'quote', label: 'Citation', type: 'textarea', default: '' },
          { key: 'author', label: 'Auteur', type: 'text', default: '' },
          { key: 'role', label: 'Fonction', type: 'text', default: '' },
          { key: 'avatar', label: 'Photo', type: 'image', default: '' }
        ]
      }
    ]
  },
  {
    id: 'pricingtable',
    name: 'PricingTable',
    icon: 'columns',
    category: 'content',
    description: 'Grille tarifaire responsive avec formule mise en avant',
    defaultProps: {
      title: 'Tarifs transparents',
      subtitle: 'Choisissez la formule adaptée à votre activité.',
      columns: 3,
      items: [
        { name: 'Essentiel', price: '19 €', period: '/ mois', description: 'Pour démarrer sereinement.', features: '1 site\nPages illimitées\nSupport par e-mail', ctaText: 'Choisir', ctaLink: '#contact', highlighted: false },
        { name: 'Pro', price: '49 €', period: '/ mois', description: 'Pour les équipes exigeantes.', features: 'Sites illimités\nDomaine personnalisé\nSupport prioritaire', ctaText: 'Démarrer', ctaLink: '#contact', highlighted: true },
        { name: 'Sur mesure', price: 'Devis', period: '', description: 'Accompagnement dédié.', features: 'Architecture dédiée\nSLA garanti\nFormation incluse', ctaText: 'Nous contacter', ctaLink: '#contact', highlighted: false }
      ]
    },
    defaultStyles: { padding: '24px 0' },
    propsSchema: [
      { key: 'title', label: 'Titre', type: 'text', default: '' },
      { key: 'subtitle', label: 'Sous-titre', type: 'text', default: '' },
      { key: 'columns', label: 'Colonnes', type: 'number', default: 3, min: 1, max: 4 },
      {
        key: 'items',
        label: 'Offres',
        type: 'array',
        default: [],
        itemLabelKey: 'name',
        itemSchema: [
          { key: 'name', label: 'Nom', type: 'text', default: '' },
          { key: 'price', label: 'Prix', type: 'text', default: '' },
          { key: 'period', label: 'Période', type: 'text', default: '/ mois' },
          { key: 'description', label: 'Description', type: 'text', default: '' },
          { key: 'features', label: 'Avantages (1 par ligne)', type: 'textarea', default: '' },
          { key: 'ctaText', label: 'Texte du bouton', type: 'text', default: 'Choisir' },
          { key: 'ctaLink', label: 'Lien du bouton', type: 'link', default: '#' },
          { key: 'highlighted', label: 'Mettre en avant', type: 'toggle', default: false }
        ]
      }
    ]
  },
  {
    id: 'announcementbar',
    name: 'AnnouncementBar',
    icon: 'minus',
    category: 'layout',
    description: 'Bandeau d’annonce pleine largeur avec lien d’action',
    defaultProps: {
      text: 'Nouvelle collection disponible dès aujourd’hui.',
      ctaText: 'Découvrir',
      ctaLink: '/',
      tone: 'primary'
    },
    defaultStyles: {},
    propsSchema: [
      { key: 'text', label: 'Message', type: 'text', default: '' },
      { key: 'ctaText', label: 'Texte du lien', type: 'text', default: '' },
      { key: 'ctaLink', label: 'Lien', type: 'link', default: '' },
      {
        key: 'tone',
        label: 'Teinte',
        type: 'select',
        default: 'primary',
        options: [
          { label: 'Principale', value: 'primary' },
          { label: 'Accent', value: 'accent' },
          { label: 'Sombre', value: 'dark' },
          { label: 'Claire', value: 'light' }
        ]
      }
    ]
  },
  {
    id: 'sociallinks',
    name: 'SocialLinks',
    icon: 'mouse-pointer-click',
    category: 'navigation',
    description: 'Liens vers vos réseaux sociaux et profils',
    defaultProps: {
      title: 'Suivez-nous',
      align: 'center',
      size: 'md',
      items: [
        { platform: 'Instagram', label: 'Instagram', href: 'https://instagram.com' },
        { platform: 'LinkedIn', label: 'LinkedIn', href: 'https://linkedin.com' }
      ]
    },
    defaultStyles: { padding: '16px 0' },
    propsSchema: [
      { key: 'title', label: 'Titre', type: 'text', default: '' },
      {
        key: 'align',
        label: 'Alignement',
        type: 'select',
        default: 'center',
        options: [
          { label: 'Gauche', value: 'left' },
          { label: 'Centré', value: 'center' },
          { label: 'Droite', value: 'right' }
        ]
      },
      {
        key: 'size',
        label: 'Taille',
        type: 'select',
        default: 'md',
        options: [
          { label: 'Petit', value: 'sm' },
          { label: 'Moyen', value: 'md' },
          { label: 'Grand', value: 'lg' }
        ]
      },
      {
        key: 'items',
        label: 'Réseaux',
        type: 'array',
        default: [],
        itemLabelKey: 'label',
        itemSchema: [
          { key: 'label', label: 'Nom affiché', type: 'text', default: '' },
          { key: 'href', label: 'Lien', type: 'link', default: '' }
        ]
      }
    ]
  },
  {
    id: 'embed',
    name: 'Embed',
    icon: 'layout',
    category: 'media',
    description: 'Carte (Google Maps, OpenStreetMap) ou module externe HTTPS sécurisé',
    defaultProps: {
      url: '',
      title: 'Carte interactive',
      height: '420px',
      borderRadius: '12px'
    },
    defaultStyles: {},
    propsSchema: [
      { key: 'url', label: 'URL HTTPS autorisée', type: 'text', default: '', placeholder: 'https://www.openstreetmap.org/export/embed.html?...' },
      { key: 'title', label: 'Titre accessible', type: 'text', default: 'Carte interactive' },
      { key: 'height', label: 'Hauteur', type: 'text', default: '420px' },
      { key: 'borderRadius', label: 'Arrondi', type: 'text', default: '12px' }
    ]
  },
  {
    id: 'customform',
    name: 'CustomForm',
    icon: 'mail',
    category: 'forms',
    description: 'Formulaire multi-champs personnalisable avec destinataire e-mail dédié',
    defaultProps: {
      title: 'Demande de devis',
      description: 'Décrivez votre besoin et nous revenons vers vous rapidement.',
      submitLabel: 'Envoyer',
      successMessage: 'Merci, votre demande a bien été envoyée.',
      consentText: 'Vos données servent uniquement à répondre à votre demande.',
      recipientEmail: '',
      fields: [
        { label: 'Société', type: 'text', placeholder: 'Nom de votre société', required: false },
        { label: 'Votre projet', type: 'textarea', placeholder: 'Parlez-nous de votre projet…', required: true }
      ]
    },
    defaultStyles: { padding: '24px 0' },
    propsSchema: [
      { key: 'title', label: 'Titre', type: 'text', default: 'Demande de devis' },
      { key: 'description', label: 'Introduction', type: 'textarea', default: '' },
      { key: 'submitLabel', label: 'Libellé du bouton', type: 'text', default: 'Envoyer' },
      { key: 'successMessage', label: 'Message de confirmation', type: 'textarea', default: '' },
      { key: 'consentText', label: 'Mention RGPD', type: 'textarea', default: '' },
      {
        key: 'recipientEmail',
        label: 'Destinataire e-mail (spécifique à ce formulaire)',
        type: 'text',
        default: '',
        placeholder: 'contact@exemple.fr'
      },
      {
        key: 'fields',
        label: 'Champs personnalisés',
        type: 'array',
        default: [],
        itemLabelKey: 'label',
        itemSchema: [
          { key: 'label', label: 'Libellé du champ', type: 'text', default: '' },
          {
            key: 'type',
            label: 'Type',
            type: 'select',
            default: 'text',
            options: [
              { label: 'Texte court', value: 'text' },
              { label: 'Texte long', value: 'textarea' },
              { label: 'Téléphone', value: 'tel' },
              { label: 'Nombre', value: 'number' },
              { label: 'Site web', value: 'url' }
            ]
          },
          { key: 'placeholder', label: 'Placeholder', type: 'text', default: '' },
          { key: 'required', label: 'Obligatoire', type: 'toggle', default: false }
        ]
      }
    ]
  },
  {
    id: 'collectionloop',
    name: 'CollectionLoop',
    icon: 'layout-grid',
    category: 'content',
    description: 'Boucle visuelle sur les éléments d’une collection CMS avec liaisons de champs',
    isContainer: true,
    defaultProps: {
      collectionSlug: '',
      limit: 6,
      columns: 3,
      gap: '24px'
    },
    defaultStyles: { width: '100%' },
    propsSchema: [
      { key: 'collectionSlug', label: 'Slug de la collection', type: 'text', default: '', placeholder: 'equipe' },
      { key: 'limit', label: 'Nombre max d’éléments', type: 'number', default: 6, min: 1, max: 100 },
      { key: 'columns', label: 'Colonnes', type: 'number', default: 3, min: 1, max: 6 },
      { key: 'gap', label: 'Écart', type: 'text', default: '24px' }
    ]
  },
  {
    id: 'syncedpart',
    name: 'SyncedPart',
    icon: 'layout-template',
    category: 'layout',
    description: 'Instance d’un composant synchronisé réutilisable du site',
    defaultProps: {
      componentSlug: '',
      label: ''
    },
    defaultStyles: {},
    propsSchema: [
      { key: 'componentSlug', label: 'Slug du composant', type: 'text', default: '', placeholder: 'bandeau-cta' },
      { key: 'label', label: 'Nom affiché', type: 'text', default: '' }
    ]
  }
];

export const widgetDefinitions: WidgetDefinition[] = [
  ...coreWidgetDefinitions,
  ...extensionWidgetDefinitions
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
