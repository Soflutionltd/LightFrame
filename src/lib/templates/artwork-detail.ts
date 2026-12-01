/**
 * LIGHTFRAME — Gabarit par défaut d'une fiche œuvre.
 *
 * Rendu quand le site n'a pas encore de page `_templates/artwork` en base :
 * la fiche fonctionne dès la première œuvre publiée, sans configuration.
 * Dès qu'une page de ce slug existe, elle prend le relais et devient éditable
 * comme n'importe quelle page (modèle « thème par défaut, surcharge possible »).
 *
 * Les valeurs de `props` sont des replis d'aperçu : au rendu, `bindings` les
 * remplace par les champs de l'œuvre courante (`item.*`).
 */

import type { Block } from '#lib/types/index.js';

/** Slug de la page qui, si elle existe, remplace ce gabarit. */
export const ARTWORK_TEMPLATE_SLUG = '_templates/artwork';

export function artworkDetailTemplate(): Block[] {
  return [
    {
      id: 'tpl-artwork-section',
      component: 'Section',
      props: {},
      styles: { padding: '80px 40px' },
      children: [
        {
          id: 'tpl-artwork-grid',
          component: 'Grid',
          props: { columns: 2, gap: '64px' },
          styles: { maxWidth: '1200px', margin: '0 auto', width: '100%' },
          children: [
            {
              id: 'tpl-artwork-image',
              component: 'Image',
              props: { src: '', alt: 'Œuvre' },
              bindings: {
                src: { kind: 'field', path: 'item.image' },
                alt: { kind: 'field', path: 'item.title' }
              },
              styles: { margin: '0 auto' }
            },
            {
              id: 'tpl-artwork-info',
              component: 'Container',
              props: { maxWidth: '560px' },
              styles: { margin: '0', padding: '0' },
              children: [
                {
                  id: 'tpl-artwork-title',
                  component: 'Heading',
                  props: { text: 'Œuvre', level: 'h1' },
                  bindings: { text: { kind: 'field', path: 'item.title' } },
                  styles: {
                    fontSize: '38px',
                    fontWeight: '500',
                    letterSpacing: '0.02em',
                    marginBottom: '8px'
                  }
                },
                {
                  id: 'tpl-artwork-artist',
                  component: 'Text',
                  props: { content: '' },
                  bindings: { content: { kind: 'field', path: 'item.artist' } },
                  styles: {
                    fontSize: '15px',
                    letterSpacing: '0.16em',
                    textTransform: 'uppercase',
                    marginBottom: '28px'
                  }
                },
                {
                  id: 'tpl-artwork-meta',
                  component: 'Text',
                  props: { content: '' },
                  bindings: { content: { kind: 'field', path: 'item.metaLine' } },
                  styles: { fontSize: '15px', lineHeight: '1.9', marginBottom: '20px' }
                },
                {
                  id: 'tpl-artwork-price',
                  component: 'Text',
                  props: { content: '' },
                  bindings: { content: { kind: 'field', path: 'item.priceLabel' } },
                  styles: { fontSize: '17px', fontWeight: '600', marginBottom: '28px' }
                },
                {
                  id: 'tpl-artwork-description',
                  component: 'Text',
                  props: { content: '' },
                  bindings: { content: { kind: 'field', path: 'item.description' } },
                  styles: { fontSize: '16px', lineHeight: '1.8', marginBottom: '40px' }
                },
                {
                  id: 'tpl-artwork-form',
                  component: 'InquiryForm',
                  // Titre, texte et bouton : valeurs par défaut du formulaire, dans la langue de la page.
                  props: {
                    subjectType: 'artwork',
                    subjectId: '',
                    subjectLabel: ''
                  },
                  bindings: {
                    subjectId: { kind: 'field', path: 'item.id' },
                    subjectLabel: { kind: 'field', path: 'item.subjectLabel' }
                  },
                  styles: {}
                }
              ]
            }
          ]
        }
      ]
    }
  ];
}
