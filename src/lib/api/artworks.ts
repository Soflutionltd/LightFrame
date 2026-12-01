/**
 * LIGHTFRAME — Client des routes /api/sites/:siteId/artworks.
 *
 * Passe toujours par le serveur : c'est lui qui choisit le store (D1 ou
 * Supabase) via l'adapter. L'admin n'a donc plus à connaître la source.
 */

import type { Artwork, CreateArtworkPayload } from '#lib/supabase/artworks.js';
import { m } from '#lib/paraglide/messages.js';

async function readError(res: Response, fallback: string): Promise<string> {
  try {
    const body = (await res.json()) as { message?: string };
    return body.message || fallback;
  } catch {
    return fallback;
  }
}

export async function fetchArtworks(siteId: string): Promise<Artwork[]> {
  const res = await fetch(`/api/sites/${siteId}/artworks`);
  if (!res.ok) throw new Error(await readError(res, m.art_load_failed()));
  const body = (await res.json()) as { artworks: Artwork[] };
  return body.artworks;
}

export async function createArtwork(
  siteId: string,
  payload: Omit<CreateArtworkPayload, 'site_id'>
): Promise<Artwork> {
  const res = await fetch(`/api/sites/${siteId}/artworks`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload)
  });
  if (!res.ok) throw new Error(await readError(res, m.art_create_failed()));
  const body = (await res.json()) as { artwork: Artwork };
  return body.artwork;
}

export async function updateArtwork(
  siteId: string,
  artworkId: string,
  payload: Partial<CreateArtworkPayload>
): Promise<Artwork> {
  const res = await fetch(`/api/sites/${siteId}/artworks/${artworkId}`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload)
  });
  if (!res.ok) throw new Error(await readError(res, m.common_update_failed()));
  const body = (await res.json()) as { artwork: Artwork };
  return body.artwork;
}

export async function deleteArtwork(siteId: string, artworkId: string): Promise<void> {
  const res = await fetch(`/api/sites/${siteId}/artworks/${artworkId}`, { method: 'DELETE' });
  if (!res.ok) throw new Error(await readError(res, m.common_delete_failed()));
}

/** L'ordre du tableau `ids` devient le `sort_order`. */
export async function reorderArtworks(siteId: string, ids: string[]): Promise<void> {
  const res = await fetch(`/api/sites/${siteId}/artworks/reorder`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ ids })
  });
  if (!res.ok) throw new Error(await readError(res, m.art_reorder_failed()));
}
