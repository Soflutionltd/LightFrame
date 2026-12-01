/**
 * Helpers for block tree mutations (page content JSON).
 */

import type { Block } from '#lib/types/widget.js';
import type { PageContent } from '#lib/types/page.js';

export function findBlock(blocks: Block[], blockId: string): Block | null {
  for (const b of blocks) {
    if (b.id === blockId) return b;
    if (b.children?.length) {
      const found = findBlock(b.children, blockId);
      if (found) return found;
    }
  }
  return null;
}

export function patchBlock(
  content: PageContent,
  blockId: string,
  patch: { props?: Record<string, unknown>; styles?: Record<string, string> }
): PageContent {
  const clone = structuredClone(content) as PageContent;
  const target = findBlock(clone.blocks ?? [], blockId);
  if (!target) throw new Error(`Block not found: ${blockId}`);
  if (patch.props) target.props = { ...(target.props ?? {}), ...patch.props };
  if (patch.styles) target.styles = { ...(target.styles ?? {}), ...patch.styles };
  return clone;
}

export function replaceBlocks(content: PageContent, blocks: Block[]): PageContent {
  return { ...content, blocks };
}
