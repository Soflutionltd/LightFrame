/**
 * LIGHTFRAME — Generic route guard for extension admin screens (404 when inactive).
 */
import { error } from '@sveltejs/kit';
import { hasExtension, type ExtensionId } from './index.js';
import { m } from '#lib/paraglide/messages.js';

export function assertExtension(extensions: readonly ExtensionId[], id: ExtensionId): void {
	if (!hasExtension(extensions, id)) throw error(404, m.common_page_not_found());
}
