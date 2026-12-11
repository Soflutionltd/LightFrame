/**
 * LIGHTFRAME — Ce qu'une demande d'accord d'un assistant IA montre à la personne.
 *
 * Écrit par le serveur à partir de l'état réel du site, jamais par l'assistant : c'est ce que la
 * personne lit, dans sa langue, avant d'accepter une mise en ligne.
 */
import { m } from '#lib/paraglide/messages.js';

export interface ApprovalMenu {
	slug: string;
	/** Liens à plat ; `depth` > 0 pour un lien de sous-menu. */
	items: Array<{ label: string; url: string; depth: number }>;
}

export interface ApprovalStyles {
	colors: Record<string, string | undefined>;
	fonts: { heading: string | null; body: string | null };
	border_radius: string | null;
	motion: string;
}

export type ApprovalDetails =
	| { kind: 'page_publish'; pageId: string; title: string; path: string; hosts: string[] }
	| { kind: 'page_settings'; title: string; path: string; changes: { title?: string; slug?: string; seo: { title?: string; description?: string; noindex?: boolean } | null } }
	| { kind: 'page_delete'; title: string; path: string; online: boolean }
	| { kind: 'redirect_add'; from: string; to: string; temporary: boolean; replaces: string | null }
	| { kind: 'post_publish'; postId: string; title: string; update: boolean }
	| { kind: 'menu_create'; menus: ApprovalMenu[] }
	| { kind: 'settings_publish'; styles: ApprovalStyles | null; menus: ApprovalMenu[] }
	| { kind: 'extension_action'; extensionName: string; toolName: string; summary: string }
	| {
			kind: 'extension_code_publish';
			extensionName: string;
			branchName: string;
			prUrl: string | null;
			previewUrl: string | null;
			summary: string;
	  }
	| {
			kind: 'extension_code_rollback';
			extensionName: string;
			targetSha: string;
			summary: string;
	  }
	| { kind: 'site_settings_update'; summary: string }
	| { kind: 'post_delete'; title: string; online: boolean }
	| { kind: 'redirect_delete'; from: string; to: string }
	| { kind: 'media_delete'; filename: string }
	| { kind: 'menu_delete'; slug: string; name: string }
	| { kind: 'connector_call'; connectorName: string; toolName: string; summary: string };

/** Un titre est écrit par l'assistant : sur une seule ligne et borné, pour ne pas brouiller la phrase qui le cite. */
const shownTitle = (title: string) => title.replace(/\s+/g, ' ').trim().slice(0, 80);

/** Ce que l'assistant demande, en une phrase. */
export function approvalHeadline(details: ApprovalDetails): string {
	switch (details.kind) {
		case 'page_publish':
			return m.apv_page_publish({ title: shownTitle(details.title), path: details.path });
		case 'page_settings':
			return m.apv_page_settings({ title: shownTitle(details.title), path: details.path });
		case 'page_delete':
			return m.apv_page_delete({ title: shownTitle(details.title), path: details.path });
		case 'redirect_add':
			return m.apv_redirect_add({ from: details.from, to: details.to });
		case 'post_publish':
			return details.update ? m.apv_post_update({ title: shownTitle(details.title) }) : m.apv_post_publish({ title: shownTitle(details.title) });
		case 'menu_create':
			return m.apv_menu_create({ slug: details.menus[0]?.slug ?? '' });
		case 'settings_publish':
			return m.apv_settings_publish();
		case 'extension_action':
			return m.apv_extension_action({
				extension: shownTitle(details.extensionName),
				tool: shownTitle(details.toolName)
			});
		case 'extension_code_publish':
			return m.apv_extension_code_publish({
				extension: shownTitle(details.extensionName),
				branch: shownTitle(details.branchName)
			});
		case 'extension_code_rollback':
			return m.apv_extension_code_rollback({
				extension: shownTitle(details.extensionName),
				sha: details.targetSha.slice(0, 7)
			});
		case 'site_settings_update':
			return m.apv_site_settings_update();
		case 'post_delete':
			return m.apv_post_delete({ title: shownTitle(details.title) });
		case 'redirect_delete':
			return m.apv_redirect_delete({ from: details.from, to: details.to });
		case 'media_delete':
			return m.apv_media_delete({ filename: shownTitle(details.filename) });
		case 'menu_delete':
			return m.apv_menu_delete({ name: shownTitle(details.name), slug: details.slug });
		case 'connector_call':
			return m.apv_connector_call({
				connector: shownTitle(details.connectorName),
				tool: shownTitle(details.toolName)
			});
	}
}
