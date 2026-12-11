/**
 * LIGHTFRAME — Shared extension manifest contracts.
 *
 * Every built-in or future extension lives under `src/lib/extensions/<id>/` and declares:
 * - `manifest.ts` (icon-free metadata: id, name, description, components, templates)
 * - `admin.ts` (admin UI icon, home route, sidebar nav, ⌘K commands, keyboard shortcuts)
 * - `server.ts` (server hooks: media usage, public HTML cache tables, export, sitemap)
 */
import type { Frame } from '#lib/components/icons.js';

export type ExtensionIcon = typeof Frame;

export interface ExtensionMeta<TId extends string = string> {
	readonly id: TId;
	readonly name: string;
	readonly description: string;
	/** Mandatory SemVer version of this built-in extension (e.g. `1.0.0`). */
	readonly version: string;
	/** ISO date (YYYY-MM-DD or ISO-8601) of the last update to this extension. */
	readonly updatedAt: string;
	/** Page builder widget component names owned by this extension. */
	readonly components: readonly string[];
	/** Page templates owned by this extension. */
	readonly templates: readonly string[];
	/** Admin route prefixes owned by this extension (relative to the site admin base path). */
	readonly adminPaths?: readonly string[];
}

export interface ExtensionNavChild {
	label: string;
	path: string;
	active?: 'default' | 'exact';
}

export interface ExtensionNavSection {
	id: string;
	label: string;
	icon: ExtensionIcon;
	children: ExtensionNavChild[];
}

export interface ExtensionCommand {
	id: string;
	label: string;
	group: 'Navigation' | 'Create';
	icon: ExtensionIcon;
	keywords?: string;
	path: string;
}

export interface ExtensionShortcut {
	key: string;
	label: string;
	path: string;
}

export interface ExtensionAdmin {
	/** Default landing route relative to the site base (`/admin` or `/app/sites/:id`). */
	home: string;
	nav: ExtensionNavSection[];
	commands: ExtensionCommand[];
	shortcuts: ExtensionShortcut[];
}

export interface ExtensionAdminManifest extends ExtensionAdmin {
	icon: ExtensionIcon;
}
