/**
 * LIGHTFRAME — Admin routes guard for the shop extension (404 when inactive).
 */
import type { ExtensionId } from '#lib/extensions/index.js';
import { assertExtension } from '#lib/extensions/guard.js';

export function assertShopExtension(extensions: readonly ExtensionId[]): void {
	assertExtension(extensions, 'shop');
}
