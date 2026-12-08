/**
 * LIGHTFRAME — Services pages (partagés UI admin + API v1)
 * Toujours via getServerDb — jamais d'accès D1 direct.
 */

import { requestTranslation } from '#lib/server/content-i18n/context.js';
import type { Page, PageChange, PageEditor, PageVersion, UpdatePagePayload } from '#lib/types/page.js';
import { RevisionConflictError, type PageWriteOptions } from '#lib/db/types.js';
import { getServerDb } from '#lib/db/server.js';
import {
  RoomEditsRefused,
  RoomRevisionConflict,
  announcePublished,
  applyThroughRoom,
  editThroughRoom,
  flushRoom,
  reloadRoom
} from '#lib/server/collab/rooms.js';
import { MAX_CONTENT_CHARS, type RoomGuest } from '#lib/server/collab/room-core.js';
import { applyEdit, type EditOp, type RoomDoc } from '#lib/collab/ops.js';
import { editorNames } from './editors.js';
import { error } from '@sveltejs/kit';
import { BlockTreeError, isSoundTree, normalizeBlocks } from '#lib/collab/block-tree.js';
import { m } from '#lib/paraglide/messages.js';
export { publicPageContent } from '#lib/utils/page-content.js';

/**
 * `assistant` : l'assistant IA qui écrit (identifiant de présence). Il est refusé, sans rien
 * écrire, sur un bloc dont quelqu'un a la main (`RoomBlockBusy`).
 */
export async function updatePageDraft(
  pageId: string,
  payload: UpdatePagePayload,
  opts?: PageWriteOptions & { assistant?: string }
): Promise<Page> {
  const db = getServerDb();
  const { status: _ignore, ...draftFields } = payload;
  if (draftFields.content) {
    try {
      draftFields.content = { ...draftFields.content, blocks: normalizeBlocks(draftFields.content.blocks) };
    } catch (err) {
      if (err instanceof BlockTreeError) throw error(400, m.ed_err_invalid_draft());
      throw err;
    }
  }
  // La salle ne connaît pas la page parente : un changement de rangement s'écrit en base, comme
  // une restauration, puis les éditeurs ouverts reçoivent la nouvelle adresse.
  if (draftFields.parent_id !== undefined) {
    await flushRoom(pageId);
    const page = await db.updatePage(pageId, draftFields, opts);
    await reloadRoom(pageId);
    return page;
  }
  // Avec une salle, l'écriture passe par elle : les éditeurs ouverts la voient arriver.
  try {
    const written = await applyThroughRoom(pageId, draftFields, opts?.editorId ?? null, opts?.expectedRevision, opts?.assistant);
    if (!written) return await db.updatePage(pageId, draftFields, opts);
  } catch (err) {
    if (!(err instanceof RoomRevisionConflict)) throw err;
    const current = await db.getPage(pageId);
    if (!current) throw new Error('Page not found');
    throw new RevisionConflictError(current);
  }
  const page = await db.getPage(pageId);
  if (!page) throw new Error('Page not found');
  return page;
}

/**
 * Applique des opérations de blocs au brouillon (assistant IA), sans remplacer la page. Avec une
 * salle, les éditeurs ouverts voient chaque changement arriver ; sans salle, la page est relue,
 * modifiée et enregistrée. Rend la page et le nombre d'opérations qui l'ont réellement changée.
 */
export async function editPageDraft(
  pageId: string,
  edits: EditOp[],
  opts: { editorId: string; guest: RoomGuest | null; expectedRevision?: number }
): Promise<{ page: Page; applied: number; saved: boolean }> {
  const db = getServerDb();
  let applied: number | null = null;
  let saved = true;
  try {
    const done = await editThroughRoom(pageId, edits, opts.editorId, opts.guest, opts.expectedRevision);
    if (done) ({ applied, saved } = done);
  } catch (err) {
    if (err instanceof RoomRevisionConflict) {
      const current = await db.getPage(pageId);
      if (!current) throw new Error('Page not found');
      throw new RevisionConflictError(current);
    }
    if (err instanceof RoomEditsRefused) throw error(400, m.ed_err_invalid_draft());
    throw err;
  }
  if (applied === null) {
    const current = await db.getPage(pageId);
    if (!current) throw new Error('Page not found');
    const currentRevision = current.revision ?? 0;
    if (opts.expectedRevision !== undefined && opts.expectedRevision !== currentRevision) {
      throw new RevisionConflictError(current);
    }
    let doc: RoomDoc = {
      blocks: normalizeBlocks(current.content?.blocks ?? []),
      title: current.title,
      slug: current.slug,
      seo: current.seo ?? {},
      is_homepage: Boolean(current.is_homepage)
    };
    applied = 0;
    for (const edit of edits) {
      const next = applyEdit(doc, edit);
      if (next !== doc) applied += 1;
      doc = next;
    }
    if (applied > 0) {
      if (!isSoundTree(doc.blocks) || JSON.stringify(doc.blocks).length > MAX_CONTENT_CHARS) throw error(400, m.ed_err_invalid_draft());
      // Refusé si quelqu'un a écrit entre la lecture et l'écriture : rien n'est écrasé.
      await db.updatePage(pageId, { content: { ...current.content, blocks: doc.blocks } }, { editorId: opts.editorId, expectedRevision: currentRevision });
    }
  }
  const page = await db.getPage(pageId);
  if (!page) throw new Error('Page not found');
  return { page, applied, saved };
}

export async function publishPage(
  pageId: string,
  opts?: { createdBy?: string; versionName?: string; expectedRevision?: number }
): Promise<Page> {
  // Publier met en ligne ce que tout le monde a écrit, y compris ce que la salle n'a pas encore enregistré.
  await flushRoom(pageId);
  const page = await getServerDb().publishPage(pageId, opts);
  await requestTranslation([{ siteId: page.site_id, type: 'page', id: page.id }], { now: true });
  if (opts?.createdBy) {
    const names = await editorNames([opts.createdBy]);
    await announcePublished(pageId, opts.createdBy, names.get(opts.createdBy)?.name ?? '');
  }
  return page;
}

export async function revertPage(
  pageId: string,
  versionId?: string,
  opts?: PageWriteOptions
): Promise<Page> {
  await flushRoom(pageId);
  const page = await getServerDb().revertPage(pageId, versionId, opts);
  await reloadRoom(pageId);
  return page;
}

/** Versions de la page, avec le nom de chaque compte à l'origine de leur contenu. */
export async function listPageVersions(
  pageId: string
): Promise<PageVersion[]> {
  const versions = await getServerDb().listPageVersions(pageId);
  const names = await editorNames(versions.flatMap((version) => version.edited_by));
  return versions.map((version) => ({
    ...version,
    editors: version.edited_by.map((id) => names.get(id)).filter((editor) => editor !== undefined)
  }));
}

/** Écritures gardées par page dans une réponse du journal. */
const JOURNAL_PAGE_SIZE = 300;

/** Journal de la page : chaque écriture avec ses auteurs et, s'il existe, le brouillon gardé juste avant. */
export async function listPageJournal(pageId: string): Promise<PageChange[]> {
  await flushRoom(pageId);
  const changes = await getServerDb().listPageChanges(pageId, JOURNAL_PAGE_SIZE);
  const names = await editorNames(changes.flatMap((change) => change.edited_by));
  return changes.map((change) => ({
    ...change,
    editors: change.edited_by.map((id) => names.get(id)).filter((editor) => editor !== undefined)
  }));
}

/** Garde le brouillon comme version enregistrée par `userId`. */
export async function saveDraftVersion(pageId: string, userId: string): Promise<PageVersion | null> {
  await flushRoom(pageId);
  return getServerDb().savePageVersion(pageId, { createdBy: userId, kind: 'save' });
}

/** Avant qu'une personne écrase le brouillon des autres en connaissance de cause, il est gardé dans l'historique. */
export async function keepReplacedDraft(pageId: string): Promise<void> {
  await flushRoom(pageId);
  await getServerDb().savePageVersion(pageId, { kind: 'recovery' });
}

/** Comptes qui ont modifié la page depuis sa dernière publication, `userId` compris. */
export async function unpublishedEditors(pageId: string, userId: string): Promise<PageEditor[]> {
  await flushRoom(pageId);
  const { unpublished } = await getServerDb().getPageEditorIds(pageId);
  const ids = unpublished.includes(userId) ? unpublished : [...unpublished, userId];
  const names = await editorNames(ids);
  return ids.map((id) => names.get(id)).filter((editor) => editor !== undefined);
}

export function previewUrl(siteSlug: string, pageSlug: string, origin: string): string {
  const path = pageSlug === '/' || pageSlug === '' ? '' : pageSlug.replace(/^\//, '');
  return `${origin}/sites/${siteSlug}/${path}`;
}
