/**
 * LIGHTFRAME — Outils MCP : articles du blog.
 *
 * Mêmes règles que l'écran Articles : un article hors ligne s'écrit directement, un article en
 * ligne se modifie dans son brouillon, et mettre en ligne demande l'accord de la personne.
 */
import { error } from '@sveltejs/kit';
import * as z from 'zod';
import { publicPostPath } from '#lib/db/redirects.js';
import { getServerD1, getServerDb } from '#lib/db/server.js';
import { requestTranslation } from '#lib/server/content-i18n/context.js';
import { notifyIndexNow } from '#lib/server/indexnow.js';
import { assertRevision, publishDraft, saveDraft } from '#lib/server/post-drafts.js';
import { requireSiteAccess, type SiteRole } from '#lib/server/site-access.js';
import type { Post } from '#lib/types/content.js';
import { BLOG_PATH } from '#lib/utils/blog.js';
import { draftDiffers, pickDraft, withDraft } from '#lib/utils/post-draft.js';
import { isScheduled } from '#lib/utils/publish-date.js';
import { RichTextError, cleanRichDoc, plainToRichDoc, richDocToPlain, safeImageSrc, type RichDoc } from '#lib/utils/rich-text.js';
import {
	DRAFT_WRITE,
	LIVE_WRITE,
	READ_ONLY,
	awaitingApproval,
	liveWriteDone,
	approvalIdSchema,
	defineTool,
	eventOf,
	failure,
	offsetSchema,
	pageOf,
	slugSchema,
	success,
	type McpCaller
} from './shared.js';

const RICH_DOC_HELP =
	'Structured body: { "type": "doc", "content": [nodes] }. Nodes: paragraph, heading (attrs.level 2, 3 or 4), bulletList and orderedList (of listItem), blockquote, codeBlock, horizontalRule, image (attrs.src, attrs.alt), and text nodes { "type": "text", "text": "…", "marks": [{ "type": "bold" | "italic" | "underline" | "strike" | "code" } or { "type": "link", "attrs": { "href": "https://…" } }] }.';

async function postFor(caller: McpCaller, postId: string, min: SiteRole): Promise<Post> {
	const post = await getServerDb().getPost(postId);
	if (!post) throw error(404, 'Article introuvable');
	await requireSiteAccess(eventOf(caller), post.site_id, min);
	return post;
}

const hasPendingDraft = (post: Post) => post.status === 'published' && draftDiffers(post, post.draft);

const postsList = defineTool(
	{
		name: 'posts_list',
		title: 'List blog posts',
		description: 'Blog posts of a site, 50 per page, most recently edited first.',
		inputSchema: z.object({ site_id: z.string(), offset: offsetSchema }),
		annotations: READ_ONLY
	},
	async (caller, input) => {
		await requireSiteAccess(eventOf(caller), input.site_id, 'author');
		const posts = await getServerDb().getPosts(input.site_id);
		const { slice, next_offset } = pageOf(posts, input.offset);
		return success({
			conclusion: `${posts.length} post(s), ${posts.filter((post) => post.status === 'published').length} online, showing ${slice.length} from ${input.offset}.`,
			next_offset,
			posts: slice.map((post) => ({
				post_id: post.id,
				title: post.title,
				slug: post.slug,
				status: post.status,
				published_at: post.published_at ?? null,
				has_unpublished_changes: hasPendingDraft(post),
				category: post.category ?? ''
			}))
		});
	}
);

const postGet = defineTool(
	{
		name: 'post_get',
		title: 'Read a blog post',
		description: 'A blog post as it is being edited (draft changes included), with its structured body and its plain text.',
		inputSchema: z.object({ post_id: z.string().describe('From posts_list.') }),
		annotations: READ_ONLY
	},
	async (caller, input) => {
		const stored = await postFor(caller, input.post_id, 'author');
		const pending = hasPendingDraft(stored);
		const post = withDraft(stored, stored.draft);
		return success({
			conclusion:
				stored.status === 'published'
					? pending
						? 'Online, with draft changes that visitors do not see yet.'
						: 'Online, no pending change.'
					: 'Not published: visitors do not see this post.',
			post_id: stored.id,
			site_id: stored.site_id,
			status: stored.status,
			published_at: stored.published_at ?? null,
			has_unpublished_changes: pending,
			revision: stored.revision ?? 0,
			title: post.title,
			slug: post.slug,
			excerpt: post.excerpt ?? '',
			featured_image: post.featured_image ?? '',
			category: post.category ?? '',
			tags: post.tags,
			text: post.content,
			content_doc: post.content_doc ?? null
		});
	}
);

const postSave = defineTool(
	{
		name: 'post_save',
		title: 'Create or edit a blog post',
		description: `Without post_id: creates a post as a draft. With post_id: edits it; only the fields given are changed. A post that is online is edited in its draft, so visitors see nothing until post_publish. Give the body as text (plain paragraphs separated by blank lines) or as content_doc. ${RICH_DOC_HELP}`,
		inputSchema: z.object({
			site_id: z.string(),
			post_id: z.string().optional().describe('Omit to create a post.'),
			revision: z.number().int().min(0).optional().describe('Required with post_id: the revision returned by post_get.'),
			title: z.string().trim().min(1).max(200).optional().describe('Required to create a post.'),
			slug: slugSchema.optional().describe('Address of the post. Required to create a post.'),
			text: z.string().max(200_000).optional().describe('Plain body. Ignored when content_doc is given.'),
			content_doc: z.record(z.string(), z.unknown()).optional().describe('Structured body.'),
			excerpt: z.string().trim().max(500).optional(),
			featured_image: z.string().trim().max(2000).optional().describe('Image address, from media_list or media_import. Empty string removes it.'),
			category: z.string().trim().max(80).optional(),
			tags: z.array(z.string().trim().min(1).max(40)).max(30).optional()
		}),
		annotations: DRAFT_WRITE
	},
	async (caller, input) => {
		await requireSiteAccess(eventOf(caller), input.site_id, 'author');
		const db = getServerDb();
		const d1 = getServerD1();
		if (!d1) return failure('The blog needs the site database, which is not available.');

		let body: RichDoc | undefined;
		try {
			if (input.content_doc) body = cleanRichDoc(input.content_doc);
			else if (input.text !== undefined) body = plainToRichDoc(input.text);
		} catch (cause) {
			if (cause instanceof RichTextError) return failure(`content_doc is not a valid structured body. ${RICH_DOC_HELP}`);
			throw cause;
		}
		if (input.featured_image && !safeImageSrc(input.featured_image)) return failure('featured_image must be an https:// address or a site path.');

		const fields = {
			...(input.title !== undefined ? { title: input.title } : {}),
			...(input.slug !== undefined ? { slug: input.slug } : {}),
			...(body ? { content: richDocToPlain(body), content_doc: body } : {}),
			...(input.excerpt !== undefined ? { excerpt: input.excerpt } : {}),
			...(input.featured_image !== undefined ? { featured_image: input.featured_image } : {}),
			...(input.category !== undefined ? { category: input.category } : {}),
			...(input.tags !== undefined ? { tags: input.tags } : {})
		};
		const posts = await db.getPosts(input.site_id);
		if (input.slug && posts.some((post) => post.slug === input.slug && post.id !== input.post_id)) {
			return failure(`A post already uses the address "${input.slug}". Pick another slug.`);
		}

		if (!input.post_id) {
			if (!input.title || !input.slug) return failure('title and slug are required to create a post.');
			const created = await db.createPost({ site_id: input.site_id, title: input.title, slug: input.slug, ...fields, status: 'draft' });
			return success({
				conclusion: `Draft post "${created.title}" created. Visitors do not see it until post_publish.`,
				post_id: created.id,
				revision: created.revision ?? 0,
				admin_url: `${caller.origin}/app/sites/${created.site_id}/blog/${created.id}`
			});
		}

		if (input.revision === undefined) return failure('revision is required to edit a post: call post_get first.');
		if (Object.keys(fields).length === 0) return failure('Nothing to change: give at least one field.');
		const existing = await postFor(caller, input.post_id, 'author');
		if (existing.site_id !== input.site_id) return failure('This post belongs to another site.');
		let saved: Post;
		if (existing.status === 'published') {
			// Article en ligne : les modifications vont dans son brouillon, révision contrôlée dans l'écriture.
			saved = await saveDraft(d1, existing, pickDraft(fields), input.revision);
		} else {
			assertRevision(existing, input.revision);
			saved = await db.updatePost(existing.id, fields);
		}
		return success({
			conclusion:
				existing.status === 'published'
					? `Draft changes of "${existing.title}" saved. Visitors keep the online version until post_publish.`
					: `Draft post "${saved.title}" saved.`,
			post_id: saved.id,
			revision: saved.revision ?? 0,
			admin_url: `${caller.origin}/app/sites/${saved.site_id}/blog/${saved.id}`
		});
	}
);

const postPublish = defineTool(
	{
		name: 'post_publish',
		title: 'Publish a blog post',
		description:
			"Puts a draft post online, or puts online the pending changes of a post already online. Needs the user's agreement: the first call returns a summary and an approval_url for them to accept on the site, the second call with the approval_id does it.",
		inputSchema: z.object({ post_id: z.string(), approval_id: approvalIdSchema }),
		annotations: LIVE_WRITE
	},
	async (caller, input) => {
		const existing = await postFor(caller, input.post_id, 'editor');
		const d1 = getServerD1();
		if (!d1) return failure('The blog needs the site database, which is not available.');
		const live = existing.status === 'published';
		if (live && !hasPendingDraft(existing)) return failure('This post is already online and has no pending change.');
		const summary = live
			? `Put online the pending changes of the post "${existing.title}": visitors will see them at once. The previous version is kept.`
			: `Publish the post "${existing.title}" (${existing.slug}): visitors will see it at once.`;
		const pending = await awaitingApproval(caller, { tool: 'post_publish', siteId: existing.site_id, request: { post_id: existing.id, revision: existing.revision ?? 0 }, approvalId: input.approval_id, summary, details: { kind: 'post_publish', postId: existing.id, title: live ? withDraft(existing, existing.draft).title : existing.title, update: live } });
		if (pending) return pending;

		// Dans les deux cas, ce qui part en ligne est le contenu lu plus haut, celui de la révision acceptée :
		// le brouillon lu pour un article en ligne, les champs réécrits avec le statut pour un article hors ligne.
		const post = live
			? await publishDraft(d1, existing, caller.userId, existing.revision ?? 0)
			: await getServerDb().updatePost(existing.id, { ...pickDraft(existing as unknown as Record<string, unknown>), status: 'published' });
		await requestTranslation([{ siteId: post.site_id, type: 'post', id: post.id }], { now: live });
		// Un article programmé n'est signalé aux moteurs qu'à sa parution.
		if (!isScheduled(post.published_at)) notifyIndexNow(post.site_id, caller.origin, [publicPostPath(existing), publicPostPath(post), BLOG_PATH]);
		return liveWriteDone(caller, { tool: 'post_publish', siteId: post.site_id, summary }, { conclusion: `"${post.title}" is online.`, post_id: post.id, status: post.status });
	}
);

const postDelete = defineTool(
	{
		name: 'post_delete',
		title: 'Delete a blog post',
		description:
			'Permanently deletes a blog post (draft or published). Cannot be undone and always requires user approval.',
		inputSchema: z.object({
			post_id: z.string().describe('Post id from posts_list.'),
			approval_id: approvalIdSchema
		}),
		annotations: { ...LIVE_WRITE, destructiveHint: true }
	},
	async (caller, input) => {
		const existing = await postFor(caller, input.post_id, 'editor');
		const online = existing.status === 'published';
		const summary = `Permanently delete the blog post "${existing.title}" (${existing.slug})${online ? ' — it is currently live' : ''}. This cannot be undone.`;
		const pending = await awaitingApproval(caller, {
			tool: 'post_delete',
			siteId: existing.site_id,
			request: { post_id: existing.id },
			approvalId: input.approval_id,
			summary,
			details: { kind: 'post_delete', title: existing.title, online },
			always: true
		});
		if (pending) return pending;

		await getServerDb().deletePost(existing.id);
		return liveWriteDone(
			caller,
			{ tool: 'post_delete', siteId: existing.site_id, summary },
			{ conclusion: `Post "${existing.title}" permanently deleted.`, post_id: existing.id }
		);
	}
);

export const postTools = [postsList, postGet, postSave, postPublish, postDelete];
