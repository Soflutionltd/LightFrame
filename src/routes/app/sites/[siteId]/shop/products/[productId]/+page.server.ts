/** LIGHTFRAME — Boutique > fiche d'un produit (création si `new`). */
import { env } from 'cloudflare:workers';
import { error, fail, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { parseProductForm, shopAdmin, type ProductFormError } from '#lib/server/shop/admin.js';
import { deleteProduct, getProduct, getShopSettings, saveProduct, setProductFile, toPublicProduct } from '#lib/server/shop/store.js';
import { m } from '#lib/paraglide/messages.js';

const ERRORS: Record<ProductFormError, () => string> = {
	title: m.shop_err_title,
	slug: m.shop_err_slug,
	price: m.shop_err_price,
	vat: m.shop_err_vat,
	stock: m.shop_err_stock,
	images: m.common_invalid_request
};
/** Le fichier passe par la mémoire du Worker (128 Mo) : 25 Mo au plus. */
const MAX_FILE = 25 * 1024 * 1024;

export const load: PageServerLoad = async (event) => {
	const { site, db } = await shopAdmin(event, 'editor');
	const currency = (await getShopSettings(db, site.id)).currency;
	if (event.params.productId === 'new') return { product: null, status: 'draft' as const, fileName: null, currency };
	const row = await getProduct(db, site.id, event.params.productId);
	if (!row) throw error(404, 'Produit introuvable');
	return { product: toPublicProduct(row), status: row.status, fileName: row.file_name, currency };
};

export const actions: Actions = {
	save: async (event) => {
		const { site, db } = await shopAdmin(event, 'editor');
		const parsed = parseProductForm(await event.request.formData());
		if ('error' in parsed) return fail(400, { message: ERRORS[parsed.error]() });
		const id = event.params.productId === 'new' ? null : event.params.productId;
		if (id && !(await getProduct(db, site.id, id))) throw error(404, 'Produit introuvable');
		const clash = await db.prepare('SELECT id FROM products WHERE site_id = ?1 AND slug = ?2').bind(site.id, parsed.input.slug).first<{ id: string }>();
		if (clash && clash.id !== id) return fail(400, { message: m.shop_err_slug_taken() });
		const saved = await saveProduct(db, site.id, id, parsed.input);
		if (!id) throw redirect(303, event.url.pathname.replace(/\/new$/, `/${saved}`));
		return { saved: true };
	},

	file: async (event) => {
		const { site, db } = await shopAdmin(event, 'editor');
		const row = await getProduct(db, site.id, event.params.productId);
		const bucket = env.MEDIA_BUCKET;
		if (!row || !bucket) throw error(404, 'Produit introuvable');
		const file = (await event.request.formData()).get('file');
		if (!(file instanceof File) || file.size === 0) return fail(400, { message: m.shop_err_file() });
		if (file.size > MAX_FILE) return fail(400, { message: m.shop_err_file_size() });
		const name = file.name.replace(/[\\/\r\n"]/g, '_').slice(0, 200) || 'fichier';
		const ext = (name.match(/\.([a-z0-9]{1,8})$/i)?.[1] ?? 'bin').toLowerCase();
		// `<site>/private-…` : sauvegardé avec le site, jamais servi par /r2/.
		const key = `${site.id}/private-${crypto.randomUUID()}.${ext}`;
		await bucket.put(key, file.stream(), { httpMetadata: { contentType: file.type || 'application/octet-stream' } });
		if (row.file_key) await bucket.delete(row.file_key);
		await setProductFile(db, site.id, row.id, key, name);
		return { uploaded: true };
	},

	removeFile: async (event) => {
		const { site, db } = await shopAdmin(event, 'editor');
		const row = await getProduct(db, site.id, event.params.productId);
		if (!row) throw error(404, 'Produit introuvable');
		if (row.file_key) await env.MEDIA_BUCKET?.delete(row.file_key);
		await setProductFile(db, site.id, row.id, null, null);
		return { removed: true };
	},

	delete: async (event) => {
		const { site, db } = await shopAdmin(event, 'editor');
		const row = await deleteProduct(db, site.id, event.params.productId);
		// Fichier gardé tant qu'un acheteur a un lien valable : il a payé pour le télécharger.
		const pending = await db.prepare('SELECT COUNT(*) AS n FROM order_downloads WHERE product_id = ?1 AND expires_at > ?2').bind(event.params.productId, new Date().toISOString()).first<{ n: number }>();
		if (row?.file_key && Number(pending?.n ?? 0) === 0) await env.MEDIA_BUCKET?.delete(row.file_key);
		throw redirect(303, event.url.pathname.replace(/\/[^/]+$/, ''));
	}
};
