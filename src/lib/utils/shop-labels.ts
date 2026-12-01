/** LIGHTFRAME — Libellés de l'administration de la boutique. */
import { m } from '#lib/paraglide/messages.js';

const STATUS: Record<string, () => string> = {
	pending: m.shop_order_pending,
	paid: m.shop_order_paid,
	shipped: m.shop_order_shipped,
	cancelled: m.shop_order_cancelled,
	refunded: m.shop_order_refunded
};

export function orderStatusLabel(status: string): string {
	return STATUS[status]?.() ?? status;
}
