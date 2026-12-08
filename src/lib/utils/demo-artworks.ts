/**
 * LIGHTFRAME - Demo artworks store
 * Session-storage backed fallback used when no D1 database is bound (local demo),
 * mirroring the pattern used by the blog demo data.
 */

import { browser } from '$app/env';
import type { Artwork } from '#lib/types/content.js';

const KEY = (siteId: string) => `lightframe_demo_artworks_${siteId}`;

export function defaultDemoArtworks(siteId: string): Artwork[] {
  const now = new Date().toISOString();
  const base = (over: Partial<Artwork>): Artwork => ({
    id: crypto.randomUUID(),
    site_id: siteId,
    title: '',
    artist: '',
    year: '',
    medium: '',
    dimensions: '',
    price: undefined,
    currency: 'EUR',
    description: '',
    featured_image: '',
    status: 'published',
    sort_order: null,
    published_at: now,
    created_at: now,
    updated_at: now,
    ...over
  });

  const list = [
    base({
      title: 'Doggy John',
      artist: 'Julien Marinetti',
      year: '2022',
      medium: 'Bronze & laque',
      dimensions: '45 × 30 × 25 cm',
      price: 18000,
      status: 'published'
    }),
    base({
      title: 'Ba Panda',
      artist: 'Julien Marinetti',
      year: '2022',
      medium: 'Bronze & laque',
      dimensions: '40 × 28 × 24 cm',
      price: 16500,
      status: 'published'
    }),
    base({
      title: 'Composition bleue',
      artist: 'Camille Aubry',
      year: '2023',
      medium: 'Huile sur toile',
      dimensions: '116 × 89 cm',
      price: 9200,
      status: 'published'
    }),
    base({
      title: 'Silhouettes I',
      artist: 'Camille Aubry',
      year: '2023',
      medium: 'Acrylique sur toile',
      dimensions: '100 × 81 cm',
      price: 7400,
      status: 'draft'
    }),
    base({
      title: 'Marbre nº4',
      artist: 'Léa Fontaine',
      year: '2021',
      medium: 'Marbre de Carrare',
      dimensions: '60 × 22 × 22 cm',
      price: 24000,
      status: 'sold'
    })
  ];

  return list.map((a, i) => ({ ...a, sort_order: i }));
}

export function readDemoArtworks(siteId: string): Artwork[] {
  if (!browser) return [];
  try {
    const raw = sessionStorage.getItem(KEY(siteId));
    if (raw) return JSON.parse(raw) as Artwork[];
  } catch {
    /* ignore */
  }
  const initial = defaultDemoArtworks(siteId);
  try {
    sessionStorage.setItem(KEY(siteId), JSON.stringify(initial));
  } catch {
    /* ignore */
  }
  return initial;
}

export function writeDemoArtworks(siteId: string, list: Artwork[]): void {
  if (!browser) return;
  try {
    sessionStorage.setItem(KEY(siteId), JSON.stringify(list));
  } catch {
    /* ignore */
  }
}
