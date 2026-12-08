/**
 * LIGHTFRAME — Outils MCP : collections de données sur-mesure (niveau 1).
 *
 * Permet à un assistant IA de créer des types de contenus structurés (équipe, biens, tarifs, FAQ…),
 * de les épingler dans la barre latérale et d'alimenter des blocs `CollectionGrid` par `collectionSlug`.
 */
import * as z from 'zod';
import { getServerDb } from '#lib/db/server.js';
import { requireSiteAccess } from '#lib/server/site-access.js';
import type { CollectionField } from '#lib/types/content.js';
import { normalizeCollectionSlug } from '#lib/utils/collections.js';
import {
	DRAFT_WRITE,
	LIVE_WRITE,
	READ_ONLY,
	approvalIdSchema,
	awaitingApproval,
	defineTool,
	eventOf,
	failure,
	liveWriteDone,
	offsetSchema,
	pageOf,
	success
} from './shared.js';

const fieldSchema = z.object({
	key: z
		.string()
		.trim()
		.regex(/^[a-z][a-z0-9_]{0,48}$/i, 'Field key must start with a letter and use letters, digits or underscores.'),
	label: z.string().trim().min(1).max(80),
	type: z.enum(['text', 'textarea', 'number', 'boolean', 'image', 'date', 'select', 'rich-text']),
	required: z.boolean().optional(),
	options: z.array(z.string().trim().min(1).max(80)).max(50).optional()
});

const collectionsList = defineTool(
	{
		name: 'collections_list',
		title: 'List collections',
		description: 'Custom data collections of a site (schemas that can be pinned in the sidebar and displayed via CollectionGrid with collectionSlug).',
		inputSchema: z.object({ site_id: z.string(), offset: offsetSchema }),
		annotations: READ_ONLY
	},
	async (caller, input) => {
		await requireSiteAccess(eventOf(caller), input.site_id, 'author');
		const collections = await getServerDb().getCollections(input.site_id);
		const { slice, next_offset } = pageOf(collections, input.offset);
		return success({
			collections: slice.map((c) => ({
				id: c.id,
				name: c.name,
				slug: c.slug,
				description: c.description,
				in_sidebar: Boolean(c.in_sidebar),
				fields: c.fields
			})),
			next_offset
		});
	}
);

const collectionGet = defineTool(
	{
		name: 'collection_get',
		title: 'Read a collection and its items',
		description: 'Reads one collection schema and a page of its items.',
		inputSchema: z.object({
			site_id: z.string(),
			collection_id: z.string().optional(),
			slug: z.string().optional(),
			offset: offsetSchema
		}),
		annotations: READ_ONLY
	},
	async (caller, input) => {
		await requireSiteAccess(eventOf(caller), input.site_id, 'author');
		const db = getServerDb();
		const collection = input.collection_id
			? await db.getCollection(input.collection_id)
			: input.slug
				? await db.getCollectionBySlug(input.site_id, normalizeCollectionSlug(input.slug))
				: null;
		if (!collection || collection.site_id !== input.site_id) {
			return failure('Collection not found on this site.');
		}
		const items = await db.getCollectionItems(collection.id);
		const { slice, next_offset } = pageOf(items, input.offset);
		return success({
			collection: {
				id: collection.id,
				name: collection.name,
				slug: collection.slug,
				description: collection.description,
				in_sidebar: Boolean(collection.in_sidebar),
				fields: collection.fields
			},
			items: slice.map((item) => ({
				id: item.id,
				status: item.status,
				data: item.data,
				updated_at: item.updated_at
			})),
			total_items: items.length,
			next_offset
		});
	}
);

const collectionSave = defineTool(
	{
		name: 'collection_save',
		title: 'Create or update a collection',
		description: 'Creates a custom collection or updates its name, description, fields, or sidebar pinning. Use its slug in CollectionGrid.collectionSlug to display published items on any page.',
		inputSchema: z.object({
			site_id: z.string(),
			collection_id: z.string().optional().describe('Pass to update an existing collection; omit to create one.'),
			name: z.string().trim().min(1).max(80),
			slug: z.string().trim().min(1).max(64),
			description: z.string().trim().max(400).optional(),
			fields: z.array(fieldSchema).max(40).default([]),
			in_sidebar: z.boolean().optional().describe('True pins the collection directly in the admin sidebar and ⌘K.')
		}),
		annotations: DRAFT_WRITE
	},
	async (caller, input) => {
		await requireSiteAccess(eventOf(caller), input.site_id, 'admin');
		const slug = normalizeCollectionSlug(input.slug);
		if (!slug) return failure('Invalid slug: use lowercase letters, digits and hyphens.');

		const db = getServerDb();
		const fields: CollectionField[] = input.fields.map((f) => ({
			key: f.key,
			label: f.label,
			type: f.type,
			...(f.required !== undefined ? { required: f.required } : {}),
			...(f.options ? { options: f.options } : {})
		}));

		if (input.collection_id) {
			const existing = await db.getCollection(input.collection_id);
			if (!existing || existing.site_id !== input.site_id) {
				return failure('Collection not found on this site.');
			}
			await db.updateCollection(existing.id, {
				name: input.name,
				slug,
				...(input.description !== undefined ? { description: input.description } : {}),
				fields,
				...(input.in_sidebar !== undefined ? { in_sidebar: input.in_sidebar } : {})
			});
			const updated = await db.getCollection(existing.id);
			return success({ collection: updated });
		}

		const duplicate = await db.getCollectionBySlug(input.site_id, slug);
		if (duplicate) return failure(`A collection with slug "${slug}" already exists.`);

		const created = await db.createCollection(input.site_id, input.name, slug, fields, {
			description: input.description ?? '',
			in_sidebar: input.in_sidebar ?? false
		});
		return success({ collection: created });
	}
);

const collectionDelete = defineTool(
	{
		name: 'collection_delete',
		title: 'Delete a collection',
		description: 'Deletes a collection and all its items. Requires user approval because it cannot be undone.',
		inputSchema: z.object({
			site_id: z.string(),
			collection_id: z.string(),
			approval_id: approvalIdSchema
		}),
		annotations: LIVE_WRITE
	},
	async (caller, input) => {
		await requireSiteAccess(eventOf(caller), input.site_id, 'admin');
		const db = getServerDb();
		const existing = await db.getCollection(input.collection_id);
		if (!existing || existing.site_id !== input.site_id) {
			return failure('Collection not found on this site.');
		}
		const summary = `Delete collection "${existing.name}" (${existing.slug}) and all its items`;
		const pending = await awaitingApproval(caller, {
			tool: 'collection_delete',
			siteId: input.site_id,
			request: { site_id: input.site_id, collection_id: existing.id },
			approvalId: input.approval_id,
			summary,
			details: {
				kind: 'page_delete',
				title: existing.name,
				path: `/collections/${existing.slug}`,
				online: true
			},
			always: true
		});
		if (pending) return pending;

		await db.deleteCollection(existing.id);
		return liveWriteDone(
			caller,
			{ tool: 'collection_delete', siteId: input.site_id, summary, event: 'assistant_deleted' },
			{ deleted: existing.id, slug: existing.slug }
		);
	}
);

const collectionItemSave = defineTool(
	{
		name: 'collection_item_save',
		title: 'Create or update a collection item',
		description: 'Adds or updates an item inside a collection. Defaults to draft unless status="published" is set.',
		inputSchema: z.object({
			site_id: z.string(),
			collection_id: z.string(),
			item_id: z.string().optional().describe('Pass to update an existing item; omit to create one.'),
			data: z.record(z.string(), z.unknown()),
			status: z.enum(['draft', 'published']).default('draft')
		}),
		annotations: DRAFT_WRITE
	},
	async (caller, input) => {
		await requireSiteAccess(eventOf(caller), input.site_id, 'author');
		const db = getServerDb();
		const collection = await db.getCollection(input.collection_id);
		if (!collection || collection.site_id !== input.site_id) {
			return failure('Collection not found on this site.');
		}
		if (input.item_id) {
			const items = await db.getCollectionItems(collection.id);
			if (!items.some((item) => item.id === input.item_id)) {
				return failure('Collection item not found.');
			}
			await db.updateCollectionItem(input.item_id, input.data, input.status);
			return success({ item_id: input.item_id, status: input.status, data: input.data });
		}
		const item = await db.createCollectionItem(collection.id, input.data, input.status);
		return success({ item });
	}
);

const collectionItemDelete = defineTool(
	{
		name: 'collection_item_delete',
		title: 'Delete a collection item',
		description: 'Deletes a single item from a collection.',
		inputSchema: z.object({
			site_id: z.string(),
			collection_id: z.string(),
			item_id: z.string()
		}),
		annotations: DRAFT_WRITE
	},
	async (caller, input) => {
		await requireSiteAccess(eventOf(caller), input.site_id, 'editor');
		const db = getServerDb();
		const collection = await db.getCollection(input.collection_id);
		if (!collection || collection.site_id !== input.site_id) {
			return failure('Collection not found on this site.');
		}
		const items = await db.getCollectionItems(collection.id);
		if (!items.some((item) => item.id === input.item_id)) {
			return failure('Collection item not found.');
		}
		await db.deleteCollectionItem(input.item_id);
		return success({ deleted: input.item_id });
	}
);

export const collectionTools = [
	collectionsList,
	collectionGet,
	collectionSave,
	collectionDelete,
	collectionItemSave,
	collectionItemDelete
];
