/** LIGHTFRAME — POST /api/shop/quote { cart } : lignes et totaux relus en base, moyens de paiement ouverts. */
import type { RequestHandler } from './$types';
import { shippingRule } from '#lib/server/shop/checkout.js';
import { shopContext } from '#lib/server/shop/public.js';
import { toPublicProduct, type ProductRow } from '#lib/server/shop/store.js';
import { MAX_QTY, computeTotals, parseCart, type OrderLine } from '#lib/utils/shop.js';

export const POST: RequestHandler = async ({ request }) => {
	const { site, db, settings } = await shopContext();
	const body = (await request.json().catch(() => null)) as { cart?: unknown } | null;
	const cart = parseCart(body?.cart);
	let rows: ProductRow[] = [];
	if (cart.length > 0) {
		const marks = cart.map((_, index) => `?${index + 2}`).join(', ');
		rows = (await db.prepare(`SELECT * FROM products WHERE site_id = ?1 AND status = 'published' AND id IN (${marks})`).bind(site.id, ...cart.map((line) => line.productId)).all<ProductRow>()).results ?? [];
	}
	const products = new Map(rows.map((row) => [row.id, row]));
	const lines = cart.flatMap((line) => {
		const row = products.get(line.productId);
		if (!row || row.stock === 0 || (row.kind === 'digital' && !row.file_key)) return [];
		const product = toPublicProduct(row);
		const maxQty = product.kind === 'digital' ? 1 : Math.min(MAX_QTY, product.stock ?? MAX_QTY);
		return [{ productId: product.id, slug: product.slug, title: product.title, kind: product.kind, unitCents: product.priceCents, vatBps: product.vatBps, qty: Math.min(line.qty, maxQty), image: product.images[0] ?? '', maxQty }];
	});
	const totals = computeTotals(lines as OrderLine[], shippingRule(settings));
	return Response.json(
		{ lines, totals, currency: settings.currency, providers: { stripe: settings.stripe && settings.stripeWebhook, paypal: settings.paypal }, removed: cart.length - lines.length },
		{ headers: { 'cache-control': 'private, no-store' } }
	);
};
