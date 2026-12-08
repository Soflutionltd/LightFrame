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
	| { kind: 'settings_publish'; styles: ApprovalStyles | null; menus: ApprovalMenu[] };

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
	}
}
