/**
 * LIGHTFRAME — Boutique : e-mails après paiement (client et marchand). Une panne d'envoi ne
 * remet jamais en cause la commande, déjà payée et enregistrée.
 */
import { env } from 'cloudflare:workers';
import { sendNewOrderEmail, sendOrderConfirmation } from '#lib/server/email.js';
import { securityDb } from '#lib/server/security/events.js';
import type { Site } from '#lib/types/index.js';
import { formatMoney, orderPath } from '#lib/utils/shop.js';
import type { PaidOrder } from './checkout.js';
import { orderLines, type ShopSettings } from './store.js';

export async function notifyPaid(site: Site, settings: ShopSettings, paid: PaidOrder, origin: string, options: { customerOnly?: boolean } = {}): Promise<void> {
	const { order, downloads } = paid;
	const locale = order.lang || site.settings?.language || 'en';
	const lines = orderLines(order).map((line) => ({ title: line.title, qty: line.qty, amount: formatMoney(line.unitCents * line.qty, order.currency, locale) }));
	const money = (cents: number) => formatMoney(cents, order.currency, locale);
	const totals = { total: money(order.total_cents), shipping: order.shipping_cents > 0 ? money(order.shipping_cents) : '', vat: money(order.vat_cents) };
	const mailEnv = env as unknown as Record<string, unknown>;
	try {
		await sendOrderConfirmation({
			to: order.email,
			locale,
			siteName: site.name,
			number: order.number,
			lines,
			totals,
			orderUrl: `${origin}${orderPath(order.id, order.access_key)}`,
			downloads: downloads.map((download) => ({ title: download.title, href: `${origin}/api/shop/download/${download.token}` })),
			env: mailEnv
		});
	} catch (err) {
		console.error('[shop] confirmation client non envoyée', err);
	}
	if (options.customerOnly) return;
	try {
		const owner = await securityDb()?.prepare('SELECT email, locale FROM user WHERE id = ?').bind(site.user_id).first<{ email: string; locale: string | null }>();
		const to = settings.notifyEmail || owner?.email;
		if (to) {
			await sendNewOrderEmail({ to, locale: owner?.locale ?? undefined, siteName: site.name, number: order.number, customer: order.name || order.email, customerEmail: order.email, lines, totals, adminUrl: `${origin}/admin/shop/orders/${order.id}`, env: mailEnv });
		}
	} catch (err) {
		console.error('[shop] notification marchand non envoyée', err);
	}
}
