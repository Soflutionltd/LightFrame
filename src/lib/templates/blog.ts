/**
 * LIGHTFRAME — Gabarits par défaut du blog : liste des articles et fiche d'un article.
 *
 * Même modèle que la fiche œuvre : une page `_templates/post` en base remplace la
 * fiche par défaut, et `bindings` remplit ses blocs avec l'article courant (`item.*`).
 * Une page publiée de slug `blog` remplace de même la liste par défaut.
 */

import type { Block, Page, Site } from '#lib/types/index.js';

export const POST_TEMPLATE_SLUG = '_templates/post';
export const BLOG_PAGE_SLUG = 'blog';

export function postDetailTemplate(): Block[] {
	return [
		{
			id: 'tpl-post-section',
			component: 'Section',
			props: {},
			styles: { padding: '64px 24px' },
			children: [
				{
					id: 'tpl-post-article',
					component: 'BlogPost',
					props: { title: 'Article', content: '', date: '', dateTime: '', featuredImage: '', category: '' },
					bindings: {
						title: { kind: 'field', path: 'item.title' },
						content: { kind: 'field', path: 'item.content' },
						contentDoc: { kind: 'field', path: 'item.contentDoc' },
						date: { kind: 'field', path: 'item.dateLabel' },
						dateTime: { kind: 'field', path: 'item.dateIso' },
						featuredImage: { kind: 'field', path: 'item.image' },
						category: { kind: 'field', path: 'item.category' }
					},
					styles: {}
				}
			]
		}
	];
}

/**
 * Gabarit d'article enregistré avant l'éditeur riche : chaque bloc qui affiche le texte de
 * l'article reçoit aussi son corps structuré, sans que le gabarit ait à être modifié.
 */
export function withRichContent(blocks: Block[]): Block[] {
	return blocks.map((block) => {
		const children = block.children ? withRichContent(block.children) : block.children;
		const showsContent = block.bindings?.content?.path === 'item.content' && !block.bindings.contentDoc;
		if (!showsContent) return children === block.children ? block : { ...block, children };
		return {
			...block,
			children,
			bindings: { ...block.bindings, contentDoc: { kind: 'field', path: 'item.contentDoc' } }
		};
	});
}

/** Liste des articles quand le site n'a pas de page `blog` publiée. */
export function blogIndexPage(site: Pick<Site, 'id' | 'name' | 'seo_defaults'>, postsPerPage: number): Page {
	const blocks: Block[] = [
		{
			id: 'tpl-blog-section',
			component: 'Section',
			props: {},
			styles: { padding: '64px 24px' },
			children: [
				{
					id: 'tpl-blog-list',
					component: 'BlogList',
					props: { title: 'Blog', count: postsPerPage, columns: 3, showExcerpt: true, showImage: true },
					styles: { maxWidth: '1200px', margin: '0 auto' }
				}
			]
		}
	];
	const now = new Date().toISOString();
	return {
		id: 'blog-index',
		site_id: site.id,
		title: 'Blog',
		slug: BLOG_PAGE_SLUG,
		content: { blocks },
		published_content: { blocks },
		seo: { title: `Blog — ${site.name}`, description: site.seo_defaults?.description },
		is_homepage: false,
		status: 'published',
		created_at: now,
		updated_at: now
	};
}
