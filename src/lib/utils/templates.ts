/**
 * LIGHTFRAME — Starter page templates (block trees for editor / published sites)
 */

import type { Block } from '#lib/types/index.js';

export interface PageTemplate {
  id: string;
  name: string;
  description: string;
  category: string;
  /** Reserved for previews; empty until assets are wired */
  thumbnail: string;
  content: { blocks: Block[] };
}

function blk(
  id: string,
  component: string,
  props: Record<string, unknown> = {},
  styles: Record<string, string> = {},
  children?: Block[]
): Block {
  const node: Block = { id, component, props, styles };
  if (children?.length) {
    node.children = children;
  }
  return node;
}

const cardShell: Record<string, string> = {
  padding: '28px',
  borderRadius: '12px',
  border: '1px solid rgba(0, 0, 0, 0.06)',
  backgroundColor: '#ffffff'
};

export const templates: PageTemplate[] = [
  {
    id: 'landing',
    name: 'Landing Page',
    description: 'Hero, grille de trois arguments et bloc CTA.',
    category: 'marketing',
    thumbnail: '',
    content: {
      blocks: [
        blk('tpl-landing-hero', 'Hero', {
          title: 'Ship pages that feel intentional',
          subtitle: 'Structure, typography, and motion — without fighting the canvas.',
          buttonText: 'Start building',
          buttonLink: '#',
          backgroundImage: ''
        }),
        blk(
          'tpl-landing-section-features',
          'Section',
          {},
          { padding: '72px 32px', backgroundColor: '#f4f4f5' },
          [
            blk(
              'tpl-landing-features-inner',
              'Container',
              { maxWidth: '1100px' },
              { margin: '0 auto', padding: '0 20px' },
              [
                blk(
                  'tpl-landing-features-h',
                  'Heading',
                  { text: 'Why teams pick this stack', level: 'h2' },
                  { fontSize: '36px', fontWeight: '700', marginBottom: '40px', textAlign: 'center' }
                ),
                blk(
                  'tpl-landing-features-grid',
                  'Grid',
                  { columns: 3, gap: '24px' },
                  {},
                  [
                    blk(
                      'tpl-landing-card-1',
                      'Container',
                      { maxWidth: '100%' },
                      cardShell,
                      [
                        blk(
                          'tpl-landing-c1-h',
                          'Heading',
                          { text: 'Composable blocks', level: 'h3' },
                          { fontSize: '20px', fontWeight: '700', marginBottom: '12px' }
                        ),
                        blk(
                          'tpl-landing-c1-t',
                          'Text',
                          {
                            content:
                              'Assemble heroes, grids, and copy in a tree that stays readable in code and in the builder.'
                          },
                          { fontSize: '15px', lineHeight: '1.65', color: '#52525b' }
                        )
                      ]
                    ),
                    blk(
                      'tpl-landing-card-2',
                      'Container',
                      { maxWidth: '100%' },
                      cardShell,
                      [
                        blk(
                          'tpl-landing-c2-h',
                          'Heading',
                          { text: 'Design tokens via styles', level: 'h3' },
                          { fontSize: '20px', fontWeight: '700', marginBottom: '12px' }
                        ),
                        blk(
                          'tpl-landing-c2-t',
                          'Text',
                          {
                            content:
                              'Inline style maps per block map cleanly to future themes without magic strings everywhere.'
                          },
                          { fontSize: '15px', lineHeight: '1.65', color: '#52525b' }
                        )
                      ]
                    ),
                    blk(
                      'tpl-landing-card-3',
                      'Container',
                      { maxWidth: '100%' },
                      cardShell,
                      [
                        blk(
                          'tpl-landing-c3-h',
                          'Heading',
                          { text: 'Publish-ready output', level: 'h3' },
                          { fontSize: '20px', fontWeight: '700', marginBottom: '12px' }
                        ),
                        blk(
                          'tpl-landing-c3-t',
                          'Text',
                          {
                            content:
                              'The same block tree renders on the public site with zero duplicate markup paths.'
                          },
                          { fontSize: '15px', lineHeight: '1.65', color: '#52525b' }
                        )
                      ]
                    )
                  ]
                )
              ]
            )
          ]
        ),
        blk(
          'tpl-landing-cta-section',
          'Section',
          {},
          { padding: '80px 32px', backgroundColor: '#18181b' },
          [
            blk(
              'tpl-landing-cta-inner',
              'Container',
              { maxWidth: '640px' },
              { margin: '0 auto', textAlign: 'center', padding: '0 20px' },
              [
                blk(
                  'tpl-landing-cta-h',
                  'Heading',
                  { text: 'Ready to prototype your next launch?', level: 'h2' },
                  { fontSize: '32px', fontWeight: '800', color: '#fafafa', marginBottom: '20px' }
                ),
                blk(
                  'tpl-landing-cta-btn',
                  'Button',
                  { text: 'Book a walkthrough', link: '#', variant: 'primary', size: 'lg' },
                  {}
                )
              ]
            )
          ]
        )
      ]
    }
  },
  {
    id: 'business',
    name: 'Business',
    description: 'Hero, à propos, services et coordonnées.',
    category: 'business',
    thumbnail: '',
    content: {
      blocks: [
        blk('tpl-biz-hero', 'Hero', {
          title: 'Clarity for growing brands',
          subtitle: 'Positioning, web presence, and ongoing creative support — one calm system.',
          buttonText: 'Contact',
          buttonLink: '#',
          backgroundImage: ''
        }),
        blk(
          'tpl-biz-about',
          'Section',
          {},
          { padding: '64px 32px' },
          [
            blk(
              'tpl-biz-about-inner',
              'Container',
              { maxWidth: '1100px' },
              { margin: '0 auto' },
              [
                blk(
                  'tpl-biz-about-h',
                  'Heading',
                  { text: 'About', level: 'h2' },
                  { fontSize: '32px', fontWeight: '700', marginBottom: '32px' }
                ),
                blk(
                  'tpl-biz-about-grid',
                  'Grid',
                  { columns: 2, gap: '40px' },
                  {},
                  [
                    blk(
                      'tpl-biz-about-img',
                      'Image',
                      {
                        src: 'https://images.unsplash.com/photo-1497366216548-37526070297c?w=900&h=700&fit=crop',
                        alt: 'Studio workspace'
                      },
                      { width: '100%', borderRadius: '12px' }
                    ),
                    blk(
                      'tpl-biz-about-copy',
                      'Container',
                      { maxWidth: '100%' },
                      { padding: '8px 0 0 0' },
                      [
                        blk(
                          'tpl-biz-about-lead',
                          'Heading',
                          { text: 'Studio-led, outcome-driven', level: 'h3' },
                          { fontSize: '22px', fontWeight: '700', marginBottom: '16px' }
                        ),
                        blk(
                          'tpl-biz-about-text',
                          'Text',
                          {
                            content:
                              'We pair strategic narrative with precise execution: identity, site, and campaign surfaces that stay aligned as you scale.'
                          },
                          { fontSize: '16px', lineHeight: '1.75', color: '#3f3f46' }
                        )
                      ]
                    )
                  ]
                )
              ]
            )
          ]
        ),
        blk(
          'tpl-biz-services',
          'Section',
          {},
          { padding: '64px 32px', backgroundColor: '#fafafa' },
          [
            blk(
              'tpl-biz-svc-inner',
              'Container',
              { maxWidth: '1100px' },
              { margin: '0 auto' },
              [
                blk(
                  'tpl-biz-svc-h',
                  'Heading',
                  { text: 'Services', level: 'h2' },
                  { fontSize: '32px', fontWeight: '700', marginBottom: '32px', textAlign: 'center' }
                ),
                blk(
                  'tpl-biz-svc-grid',
                  'Grid',
                  { columns: 3, gap: '24px' },
                  {},
                  [
                    blk(
                      'tpl-biz-s1',
                      'Container',
                      { maxWidth: '100%' },
                      cardShell,
                      [
                        blk(
                          'tpl-biz-s1-h',
                          'Heading',
                          { text: 'Brand systems', level: 'h3' },
                          { fontSize: '18px', fontWeight: '700', marginBottom: '10px' }
                        ),
                        blk(
                          'tpl-biz-s1-t',
                          'Text',
                          {
                            content: 'Voice, type, color, and components documented for internal and agency use.'
                          },
                          { fontSize: '15px', lineHeight: '1.65', color: '#52525b' }
                        )
                      ]
                    ),
                    blk(
                      'tpl-biz-s2',
                      'Container',
                      { maxWidth: '100%' },
                      cardShell,
                      [
                        blk(
                          'tpl-biz-s2-h',
                          'Heading',
                          { text: 'Websites', level: 'h3' },
                          { fontSize: '18px', fontWeight: '700', marginBottom: '10px' }
                        ),
                        blk(
                          'tpl-biz-s2-t',
                          'Text',
                          {
                            content: 'Marketing sites and landing flows tuned for speed, SEO, and crisp storytelling.'
                          },
                          { fontSize: '15px', lineHeight: '1.65', color: '#52525b' }
                        )
                      ]
                    ),
                    blk(
                      'tpl-biz-s3',
                      'Container',
                      { maxWidth: '100%' },
                      cardShell,
                      [
                        blk(
                          'tpl-biz-s3-h',
                          'Heading',
                          { text: 'Content ops', level: 'h3' },
                          { fontSize: '18px', fontWeight: '700', marginBottom: '10px' }
                        ),
                        blk(
                          'tpl-biz-s3-t',
                          'Text',
                          {
                            content: 'Editorial calendars, CMS structure, and reusable blocks for non-dev updates.'
                          },
                          { fontSize: '15px', lineHeight: '1.65', color: '#52525b' }
                        )
                      ]
                    )
                  ]
                )
              ]
            )
          ]
        ),
        blk(
          'tpl-biz-contact',
          'Section',
          {},
          { padding: '64px 32px' },
          [
            blk(
              'tpl-biz-contact-inner',
              'Container',
              { maxWidth: '720px' },
              { margin: '0 auto' },
              [
                blk(
                  'tpl-biz-contact-h',
                  'Heading',
                  { text: 'Contact', level: 'h2' },
                  { fontSize: '28px', fontWeight: '700', marginBottom: '16px' }
                ),
                blk(
                  'tpl-biz-contact-t',
                  'Text',
                  {
                    content:
                      'hello@studio.example\n+33 1 23 45 67 89\nParis — meetings by appointment.'
                  },
                  { fontSize: '16px', lineHeight: '1.8', color: '#3f3f46', whiteSpace: 'pre-line' }
                )
              ]
            )
          ]
        )
      ]
    }
  },
  {
    id: 'portfolio',
    name: 'Portfolio',
    description: 'Hero minimal, galerie et texte de présentation.',
    category: 'portfolio',
    thumbnail: '',
    content: {
      blocks: [
        blk(
          'tpl-port-hero',
          'Hero',
          {
            title: 'Selected work',
            subtitle: 'Interfaces, identities, and experiments.',
            buttonText: '',
            buttonLink: '#',
            backgroundImage: ''
          },
          { padding: '56px 32px', minHeight: '280px', backgroundColor: '#0a0a0b', color: '#fafafa' }
        ),
        blk(
          'tpl-port-gallery-wrap',
          'Container',
          { maxWidth: '1200px' },
          { margin: '0 auto', padding: '48px 24px' },
          [
            blk('tpl-port-gallery', 'Gallery', { columns: 3, gap: '10px' }, {})
          ]
        ),
        blk(
          'tpl-port-about',
          'Section',
          {},
          { padding: '48px 32px 80px' },
          [
            blk(
              'tpl-port-about-inner',
              'Container',
              { maxWidth: '640px' },
              { margin: '0 auto', padding: '0 20px' },
              [
                blk(
                  'tpl-port-about-h',
                  'Heading',
                  { text: 'About the practice', level: 'h2' },
                  { fontSize: '28px', fontWeight: '700', marginBottom: '16px' }
                ),
                blk(
                  'tpl-port-about-t',
                  'Text',
                  {
                    content:
                      'Cross-disciplinary projects across product UI, campaign sites, and print. Each engagement starts with constraints: timeline, audience, and the smallest set of bold moves that will matter.'
                  },
                  { fontSize: '16px', lineHeight: '1.75', color: '#3f3f46' }
                )
              ]
            )
          ]
        )
      ]
    }
  },
  {
    id: 'blog',
    name: 'Blog',
    description: 'Hero compact et liste d’articles.',
    category: 'blog',
    thumbnail: '',
    content: {
      blocks: [
        blk(
          'tpl-blog-hero',
          'Hero',
          {
            title: 'Journal',
            subtitle: 'Notes on layout, performance, and craft.',
            buttonText: 'Subscribe',
            buttonLink: '#',
            backgroundImage: ''
          },
          { padding: '48px 32px', minHeight: '240px', backgroundColor: '#27272a', color: '#fafafa' }
        ),
        blk(
          'tpl-blog-list-wrap',
          'Container',
          { maxWidth: '1100px' },
          { margin: '0 auto', padding: '40px 24px 80px' },
          [
            blk(
              'tpl-blog-list',
              'BlogList',
              { title: 'Latest posts', count: 3, columns: 3, showExcerpt: true, showImage: true },
              {}
            )
          ]
        )
      ]
    }
  },
  {
    id: 'restaurant',
    name: 'Restaurant',
    description: 'Hero visuel, carte, témoignage et contact.',
    category: 'restaurant',
    thumbnail: '',
    content: {
      blocks: [
        blk(
          'tpl-rest-hero',
          'Hero',
          {
            title: 'Maison Nord',
            subtitle: 'Seasonal plates · natural wine · Thursday–Sunday',
            buttonText: 'Reserve',
            buttonLink: '#',
            backgroundImage:
              'https://images.unsplash.com/photo-1414235077428-338989a2e8c0?w=1600&h=900&fit=crop'
          },
          { padding: '96px 32px', minHeight: '420px', color: '#fafafa' }
        ),
        blk(
          'tpl-rest-menu',
          'Section',
          {},
          { padding: '56px 32px' },
          [
            blk(
              'tpl-rest-menu-inner',
              'Container',
              { maxWidth: '900px' },
              { margin: '0 auto' },
              [
                blk(
                  'tpl-rest-menu-h',
                  'Heading',
                  { text: 'Menu', level: 'h2' },
                  { fontSize: '32px', fontWeight: '700', marginBottom: '24px', textAlign: 'center' }
                ),
                blk(
                  'tpl-rest-menu-grid',
                  'CollectionGrid',
                  {
                    title: '',
                    columns: 2,
                    layout: 'list',
                    items: [
                      { course: 'Entrée', name: 'Beets, ricotta, hazelnut', price: '14' },
                      { course: 'Plat', name: 'Line-caught fish, fennel, citrus', price: '32' },
                      { course: 'Plat', name: 'Dry-aged beef, smoked butter, jus', price: '38' },
                      { course: 'Dessert', name: 'Olive oil cake, poached pear', price: '12' }
                    ]
                  },
                  {}
                )
              ]
            )
          ]
        ),
        blk(
          'tpl-rest-quote',
          'Section',
          {},
          { padding: '56px 32px', backgroundColor: '#f4f4f5' },
          [
            blk(
              'tpl-rest-quote-inner',
              'Container',
              { maxWidth: '720px' },
              { margin: '0 auto', textAlign: 'center' },
              [
                blk(
                  'tpl-rest-quote-h',
                  'Heading',
                  { text: '“A room that feels both sharp and warm.”', level: 'h3' },
                  { fontSize: '22px', fontWeight: '700', lineHeight: '1.4', marginBottom: '12px' }
                ),
                blk(
                  'tpl-rest-quote-t',
                  'Text',
                  { content: '— Le Monde, Tables 2026' },
                  { fontSize: '15px', color: '#71717a' }
                )
              ]
            )
          ]
        ),
        blk(
          'tpl-rest-contact',
          'Section',
          {},
          { padding: '56px 32px 80px' },
          [
            blk(
              'tpl-rest-contact-inner',
              'Container',
              { maxWidth: '560px' },
              { margin: '0 auto', textAlign: 'center' },
              [
                blk(
                  'tpl-rest-contact-h',
                  'Heading',
                  { text: 'Visit', level: 'h2' },
                  { fontSize: '26px', fontWeight: '700', marginBottom: '12px' }
                ),
                blk(
                  'tpl-rest-contact-t',
                  'Text',
                  { content: '18 Rue du Marché, 75011 Paris\nOpen Thu–Sun · 18:30–23:00' },
                  { fontSize: '16px', lineHeight: '1.75', color: '#3f3f46' }
                )
              ]
            )
          ]
        )
      ]
    }
  },
  {
    id: 'gallery',
    name: "Galerie d'art",
    description: 'Hero éditorial, grille d’œuvres connectée et bloc visite.',
    category: 'portfolio',
    thumbnail: '',
    content: {
      blocks: [
        blk('tpl-gal-hero', 'HeroPremium', {
          label: 'Galerie',
          title: 'Une collection\nvivante.',
          subtitle: 'Présentez votre univers en une phrase, dans un espace épuré.',
          align: 'left',
          backgroundImage: '',
          ctaText: 'Voir les œuvres',
          ctaLink: '#oeuvres'
        }),
        blk('tpl-gal-works', 'ArtworkGrid', { title: 'Sélection', columns: 2 }),
        blk(
          'tpl-gal-visit',
          'Section',
          {},
          { padding: '96px 32px' },
          [
            blk(
              'tpl-gal-visit-inner',
              'Container',
              { maxWidth: '720px' },
              { margin: '0 auto' },
              [
                blk(
                  'tpl-gal-visit-h',
                  'Heading',
                  { text: 'Visiter la galerie.', level: 'h2' },
                  { fontSize: '40px', fontWeight: '300', letterSpacing: '-0.02em', marginBottom: '20px' }
                ),
                blk(
                  'tpl-gal-visit-t',
                  'Text',
                  {
                    content:
                      'Accueil sur rendez-vous. Décrivez ici vos horaires, votre adresse et votre contact.'
                  },
                  { fontSize: '18px', fontWeight: '300', lineHeight: '1.7', color: '#737373' }
                )
              ]
            )
          ]
        )
      ]
    }
  }
];

export function getTemplate(id: string): PageTemplate | undefined {
  return templates.find((t) => t.id === id);
}

/**
 * @param category — if omitted, returns every template
 */
export function getTemplatesByCategory(category?: string): PageTemplate[] {
  if (category == null || category === '') {
    return templates;
  }
  return templates.filter((t) => t.category === category);
}
