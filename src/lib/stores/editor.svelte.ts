/**
 * LIGHTFRAME - Editor Store
 * Page builder state (Svelte 5 runes) with recursive Block.children ops.
 */

import type { Block, Page, Device } from '#lib/types/index.js';
import { widgetDefinitions } from '#lib/utils/widgets.js';

/** Location of a block in the tree (parent null = root). */
export type BlockLocation = {
	parentId: string | null;
	index: number;
};

function isContainerComponent(component: string): boolean {
	return widgetDefinitions.some((w) => w.name === component && w.isContainer);
}

function cloneBlockTree(block: Block): Block {
	const cloned: Block = {
		...JSON.parse(JSON.stringify(block)),
		id: crypto.randomUUID()
	};
	if (cloned.children?.length) {
		cloned.children = cloned.children.map((child) => cloneBlockTree(child));
	}
	return cloned;
}

function updateInTree(
	blocks: Block[],
	blockId: string,
	updater: (block: Block) => Block
): Block[] {
	return blocks.map((block) => {
		if (block.id === blockId) return updater(block);
		if (block.children?.length) {
			return { ...block, children: updateInTree(block.children, blockId, updater) };
		}
		return block;
	});
}

function removeFromTree(blocks: Block[], blockId: string): Block[] {
	const result: Block[] = [];
	for (const block of blocks) {
		if (block.id === blockId) continue;
		if (block.children?.length) {
			result.push({ ...block, children: removeFromTree(block.children, blockId) });
		} else {
			result.push(block);
		}
	}
	return result;
}

function findLocationInTree(
	blocks: Block[],
	blockId: string,
	parentId: string | null = null
): BlockLocation | null {
	for (let i = 0; i < blocks.length; i++) {
		const block = blocks[i];
		if (block.id === blockId) return { parentId, index: i };
		if (block.children?.length) {
			const found = findLocationInTree(block.children, blockId, block.id);
			if (found) return found;
		}
	}
	return null;
}

function findBlockById(blocks: Block[], id: string): Block | null {
	for (const block of blocks) {
		if (block.id === id) return block;
		if (block.children?.length) {
			const found = findBlockById(block.children, id);
			if (found) return found;
		}
	}
	return null;
}

function insertIntoTree(
	blocks: Block[],
	parentId: string | null,
	index: number,
	block: Block
): Block[] {
	if (parentId === null) {
		const next = [...blocks];
		const i = Math.max(0, Math.min(index, next.length));
		next.splice(i, 0, block);
		return next;
	}
	return blocks.map((b) => {
		if (b.id === parentId) {
			const children = [...(b.children ?? [])];
			const i = Math.max(0, Math.min(index, children.length));
			children.splice(i, 0, block);
			return { ...b, children };
		}
		if (b.children?.length) {
			return { ...b, children: insertIntoTree(b.children, parentId, index, block) };
		}
		return b;
	});
}

function isDescendant(blocks: Block[], ancestorId: string, maybeChildId: string): boolean {
	const ancestor = findBlockById(blocks, ancestorId);
	if (!ancestor?.children) return false;
	return findBlockById(ancestor.children, maybeChildId) !== null;
}

class EditorState {
	page = $state<Page | null>(null);
	selectedBlockId = $state<string | null>(null);
	hoveredBlockId = $state<string | null>(null);
	clipboard = $state<Block | null>(null);

	zoom = $state(100);
	device = $state<Device>('desktop');
	isDragging = $state(false);
	isPreviewing = $state(false);

	isSaving = $state(false);
	hasUnsavedChanges = $state(false);
	lastSavedAt = $state<Date | null>(null);

	leftPanelOpen = $state(true);
	rightPanelOpen = $state(true);
	/** Left panel tab: widgets inserter vs layers list view */
	leftTab = $state<'widgets' | 'layers'>('widgets');

	get selectedBlock(): Block | null {
		if (!this.page || !this.selectedBlockId) return null;
		return findBlockById(this.page.content.blocks, this.selectedBlockId);
	}

	get blocks(): Block[] {
		return this.page?.content.blocks || [];
	}

	get blockCount(): number {
		return this.countBlocks(this.page?.content.blocks || []);
	}

	isContainer(block: Block | null | undefined): boolean {
		if (!block) return false;
		return isContainerComponent(block.component);
	}

	getBlockLocation(blockId: string): BlockLocation | null {
		if (!this.page) return null;
		return findLocationInTree(this.page.content.blocks, blockId);
	}

	private countBlocks(blocks: Block[]): number {
		let count = blocks.length;
		for (const block of blocks) {
			if (block.children) count += this.countBlocks(block.children);
		}
		return count;
	}

	private setBlocks(blocks: Block[]) {
		if (!this.page) return;
		this.page = {
			...this.page,
			content: { ...this.page.content, blocks }
		};
		this.hasUnsavedChanges = true;
	}

	// ============================================
	// PAGE OPERATIONS
	// ============================================

	loadPage(page: Page) {
		this.page = page;
		this.hasUnsavedChanges = false;
		this.selectedBlockId = null;
		this.hoveredBlockId = null;
	}

	/** Remplace tout le contenu (version reprise de l'historique), à enregistrer ensuite. */
	replaceContent(content: Page['content']) {
		if (!this.page) return;
		this.page = { ...this.page, content: structuredClone(content) };
		this.hasUnsavedChanges = true;
		this.selectedBlockId = null;
		this.hoveredBlockId = null;
	}

	updatePageTitle(title: string) {
		if (!this.page) return;
		this.page = { ...this.page, title };
		this.hasUnsavedChanges = true;
	}

	updatePageSlug(slug: string) {
		if (!this.page) return;
		this.page = { ...this.page, slug };
		this.hasUnsavedChanges = true;
	}

	updateSeo(seo: Partial<Page['seo']>) {
		if (!this.page) return;
		this.page = { ...this.page, seo: { ...this.page.seo, ...seo } };
		this.hasUnsavedChanges = true;
	}

	updateStatus(status: Page['status']) {
		if (!this.page) return;
		this.page = { ...this.page, status };
		this.hasUnsavedChanges = true;
	}

	updateIsHomepage(isHomepage: boolean) {
		if (!this.page) return;
		this.page = { ...this.page, is_homepage: isHomepage };
		this.hasUnsavedChanges = true;
	}

	// ============================================
	// BLOCK SELECTION
	// ============================================

	selectBlock(blockId: string | null) {
		this.selectedBlockId = blockId;
	}

	hoverBlock(blockId: string | null) {
		this.hoveredBlockId = blockId;
	}

	clearSelection() {
		this.selectedBlockId = null;
		this.hoveredBlockId = null;
	}

	// ============================================
	// BLOCK CRUD (recursive)
	// ============================================

	/**
	 * Insert a block. If parentId is set, inserts as child.
	 * If omitted and selection is a container → add as child; else root (or after selection).
	 */
	addBlock(block: Block, index?: number, parentId?: string | null) {
		if (!this.page) return;

		if (isContainerComponent(block.component) && !block.children) {
			block = { ...block, children: [] };
		}

		let targetParent: string | null =
			parentId !== undefined ? parentId : null;

		if (parentId === undefined) {
			const selected = this.selectedBlock;
			if (selected && this.isContainer(selected)) {
				targetParent = selected.id;
			} else if (selected) {
				const loc = this.getBlockLocation(selected.id);
				if (loc) {
					this.insertBlock(block, loc.parentId, loc.index + 1);
					return;
				}
			}
		}

		const siblings =
			targetParent === null
				? this.page.content.blocks
				: findBlockById(this.page.content.blocks, targetParent)?.children ?? [];
		const insertAt = index !== undefined ? index : siblings.length;
		this.insertBlock(block, targetParent, insertAt);
	}

	insertBlock(block: Block, parentId: string | null, index: number) {
		if (!this.page) return;
		if (isContainerComponent(block.component) && !block.children) {
			block = { ...block, children: [] };
		}
		this.setBlocks(insertIntoTree(this.page.content.blocks, parentId, index, block));
		this.selectedBlockId = block.id;
	}

	addChild(parentId: string, block: Block, index?: number) {
		if (!this.page) return;
		const parent = findBlockById(this.page.content.blocks, parentId);
		if (!parent || !this.isContainer(parent)) return;
		const at = index ?? (parent.children?.length ?? 0);
		this.insertBlock(block, parentId, at);
	}

	appendBlocks(newBlocks: Block[]) {
		if (!this.page || newBlocks.length === 0) return;
		let blocks = this.page.content.blocks;
		for (const b of newBlocks) {
			const block = isContainerComponent(b.component) && !b.children ? { ...b, children: [] } : b;
			blocks = insertIntoTree(blocks, null, blocks.length, block);
		}
		this.setBlocks(blocks);
		this.selectedBlockId = newBlocks[0].id;
	}

	replaceBlocks(blocks: Block[], focusBlockId?: string | null) {
		if (!this.page) return;
		this.setBlocks(blocks);
		if (focusBlockId !== undefined) {
			this.selectedBlockId = focusBlockId;
		}
	}

	insertBlockAfter(block: Block, afterBlockId: string) {
		const loc = this.getBlockLocation(afterBlockId);
		if (!loc) return;
		this.insertBlock(block, loc.parentId, loc.index + 1);
	}

	updateBlock(blockId: string, updates: Partial<Block>) {
		if (!this.page) return;
		this.setBlocks(
			updateInTree(this.page.content.blocks, blockId, (b) => ({ ...b, ...updates }))
		);
	}

	updateBlockProps(blockId: string, props: Record<string, unknown>) {
		if (!this.page) return;
		this.setBlocks(
			updateInTree(this.page.content.blocks, blockId, (b) => ({
				...b,
				props: { ...b.props, ...props }
			}))
		);
	}

	updateBlockStyles(blockId: string, styles: Record<string, string>) {
		if (!this.page) return;
		this.setBlocks(
			updateInTree(this.page.content.blocks, blockId, (b) => ({
				...b,
				styles: { ...b.styles, ...styles }
			}))
		);
	}

	deleteBlock(blockId: string) {
		if (!this.page) return;
		this.setBlocks(removeFromTree(this.page.content.blocks, blockId));
		if (this.selectedBlockId === blockId) {
			this.selectedBlockId = null;
		}
	}

	// ============================================
	// BLOCK REORDERING (recursive)
	// ============================================

	/** Root-level reorder (legacy). Prefer moveBlockTo. */
	moveBlock(fromIndex: number, toIndex: number) {
		if (!this.page) return;
		if (fromIndex === toIndex) return;
		const blocks = [...this.page.content.blocks];
		const [removed] = blocks.splice(fromIndex, 1);
		blocks.splice(toIndex, 0, removed);
		this.setBlocks(blocks);
	}

	/**
	 * Move blockId to targetParentId at targetIndex.
	 * Prevents moving a block into its own descendant.
	 */
	moveBlockTo(blockId: string, targetParentId: string | null, targetIndex: number) {
		if (!this.page) return;
		if (blockId === targetParentId) return;
		if (targetParentId && isDescendant(this.page.content.blocks, blockId, targetParentId)) {
			return;
		}

		const loc = this.getBlockLocation(blockId);
		if (!loc) return;

		const block = findBlockById(this.page.content.blocks, blockId);
		if (!block) return;

		let blocks = removeFromTree(this.page.content.blocks, blockId);

		// Adjust index if removing from same parent before the target
		let index = targetIndex;
		if (loc.parentId === targetParentId && loc.index < targetIndex) {
			index = Math.max(0, targetIndex - 1);
		}

		blocks = insertIntoTree(blocks, targetParentId, index, block);
		this.setBlocks(blocks);
	}

	moveBlockUp(blockId: string) {
		const loc = this.getBlockLocation(blockId);
		if (!loc || loc.index <= 0) return;
		this.moveBlockTo(blockId, loc.parentId, loc.index - 1);
	}

	moveBlockDown(blockId: string) {
		if (!this.page) return;
		const loc = this.getBlockLocation(blockId);
		if (!loc) return;
		const siblings =
			loc.parentId === null
				? this.page.content.blocks
				: findBlockById(this.page.content.blocks, loc.parentId)?.children ?? [];
		if (loc.index >= siblings.length - 1) return;
		// Index d'insertion avant retrait : moveBlockTo retire 1 quand on descend dans le même parent.
		this.moveBlockTo(blockId, loc.parentId, loc.index + 2);
	}

	canMoveUp(blockId: string): boolean {
		const loc = this.getBlockLocation(blockId);
		return Boolean(loc && loc.index > 0);
	}

	canMoveDown(blockId: string): boolean {
		if (!this.page) return false;
		const loc = this.getBlockLocation(blockId);
		if (!loc) return false;
		const siblings =
			loc.parentId === null
				? this.page.content.blocks
				: findBlockById(this.page.content.blocks, loc.parentId)?.children ?? [];
		return loc.index < siblings.length - 1;
	}

	// ============================================
	// CLIPBOARD
	// ============================================

	copyBlock(blockId: string) {
		const block = findBlockById(this.page?.content.blocks || [], blockId);
		if (block) {
			this.clipboard = JSON.parse(JSON.stringify(block));
		}
	}

	cutBlock(blockId: string) {
		this.copyBlock(blockId);
		this.deleteBlock(blockId);
	}

	pasteBlock() {
		if (!this.page || !this.clipboard) return;
		const newBlock = cloneBlockTree(this.clipboard);
		const selected = this.selectedBlock;
		if (selected && this.isContainer(selected)) {
			this.addChild(selected.id, newBlock);
		} else if (this.selectedBlockId) {
			this.insertBlockAfter(newBlock, this.selectedBlockId);
		} else {
			this.insertBlock(newBlock, null, this.page.content.blocks.length);
		}
	}

	duplicateBlock(blockId: string) {
		const block = findBlockById(this.page?.content.blocks || [], blockId);
		if (!block) return;
		const newBlock = cloneBlockTree(block);
		this.insertBlockAfter(newBlock, blockId);
	}

	// ============================================
	// UI STATE
	// ============================================

	setDevice(device: Device) {
		this.device = device;
	}

	setZoom(zoom: number) {
		this.zoom = Math.max(25, Math.min(200, zoom));
	}

	zoomIn() {
		this.setZoom(this.zoom + 10);
	}

	zoomOut() {
		this.setZoom(this.zoom - 10);
	}

	resetZoom() {
		this.zoom = 100;
	}

	togglePreview() {
		this.isPreviewing = !this.isPreviewing;
		if (this.isPreviewing) this.clearSelection();
	}

	toggleLeftPanel() {
		this.leftPanelOpen = !this.leftPanelOpen;
	}

	setRightPanelOpen(open: boolean) {
		this.rightPanelOpen = open;
		if (typeof window !== 'undefined') {
			try {
				window.localStorage.setItem('lf-editor-right-panel', open ? '1' : '0');
			} catch {
				// Stockage indisponible (navigation privée stricte).
			}
		}
	}

	restorePanelPreferences() {
		if (typeof window === 'undefined') return;
		try {
			const saved = window.localStorage.getItem('lf-editor-right-panel');
			if (saved === '0') this.rightPanelOpen = false;
			else if (saved === '1') this.rightPanelOpen = true;
		} catch {
			// Ignoré.
		}
	}

	toggleRightPanel() {
		this.setRightPanelOpen(!this.rightPanelOpen);
	}

	setLeftTab(tab: 'widgets' | 'layers') {
		this.leftTab = tab;
	}

	// ============================================
	// SAVE STATE
	// ============================================

	setSaving(isSaving: boolean) {
		this.isSaving = isSaving;
	}

	markSaved() {
		this.hasUnsavedChanges = false;
		this.lastSavedAt = new Date();
	}

	reset() {
		this.page = null;
		this.selectedBlockId = null;
		this.hoveredBlockId = null;
		this.clipboard = null;
		this.zoom = 100;
		this.device = 'desktop';
		this.isDragging = false;
		this.isPreviewing = false;
		this.isSaving = false;
		this.hasUnsavedChanges = false;
		this.lastSavedAt = null;
		this.leftPanelOpen = true;
		this.rightPanelOpen = true;
		this.leftTab = 'widgets';
	}
}

export const editor = new EditorState();

/** Exported helpers for canvas / layers */
export { findBlockById, cloneBlockTree };
