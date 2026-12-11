/**
 * LIGHTFRAME — Boutique : montants, TVA, panier (module pur, client et serveur).
 *
 * Les prix sont saisis TTC, en centimes, avec un taux de TVA par produit (points de base :
 * 2000 = 20 %). La TVA comprise est calculée, jamais ajoutée : le prix affiché est celui payé,
 * que le paiement passe par Stripe ou par PayPal. Le panier envoyé par le navigateur ne sert
 * qu'à dire quoi et combien : prix, stock et titres sont toujours relus en base.
 */

export const CURRENCIES = ['EUR', 'USD', 'GBP', 'CHF', 'CAD'] as const;
export type Currency = (typeof CURRENCIES)[number];
export const MAX_CART_LINES = 50;
export const MAX_QTY = 99;

export type ProductKind = 'physical' | 'digital';
export const BILLING_INTERVALS = ['month', 'year'] as const;
export type BillingInterval = (typeof BILLING_INTERVALS)[number];

export function isBillingInterval(value: unknown): value is BillingInterval {
	return value === 'month' || value === 'year';
}

export interface PublicProduct {
	id: string;
	slug: string;
	title: string;
	description: string;
	priceCents: number;
	vatBps: number;
	kind: ProductKind;
	/** null : paiement ponctuel ; 'month' | 'year' : abonnement récurrent. */
	billingInterval?: BillingInterval | null;
	/** Jours d'essai gratuits pour un abonnement (0 par défaut). */
	trialDays?: number;
	/** null : illimité. */
	stock: number | null;
	images: string[];
}

export interface CartLine {
	productId: string;
	qty: number;
}

/** Ligne de commande figée : ce qui a été acheté, au prix du moment. */
export interface OrderLine {
	productId: string;
	title: string;
	kind: ProductKind;
	unitCents: number;
	vatBps: number;
	qty: number;
}

export interface ShippingRule {
	shippingCents: number;
	/** Livraison offerte à partir de ce montant TTC ; null : jamais. */
	freeShippingCents: number | null;
}

export interface Totals {
	subtotalCents: number;
	shippingCents: number;
	vatCents: number;
	totalCents: number;
}

export function isCurrency(value: unknown): value is Currency {
	return CURRENCIES.includes(value as Currency);
}

/** TVA comprise dans un montant TTC. */
export function vatIncluded(ttcCents: number, vatBps: number): number {
	return Math.round((ttcCents * vatBps) / (10_000 + vatBps));
}

/** Totaux d'une commande. La livraison n'est due que pour un produit physique ; sa TVA suit le taux le plus élevé des produits physiques. */
export function computeTotals(lines: OrderLine[], rule: ShippingRule): Totals {
	const subtotalCents = lines.reduce((sum, line) => sum + line.unitCents * line.qty, 0);
	const physical = lines.filter((line) => line.kind === 'physical');
	const free = rule.freeShippingCents !== null && subtotalCents >= rule.freeShippingCents;
	const shippingCents = physical.length > 0 && !free ? rule.shippingCents : 0;
	const shippingVatBps = Math.max(0, ...physical.map((line) => line.vatBps));
	const vatCents = lines.reduce((sum, line) => sum + vatIncluded(line.unitCents * line.qty, line.vatBps), 0) + vatIncluded(shippingCents, shippingVatBps);
	return { subtotalCents, shippingCents, vatCents, totalCents: subtotalCents + shippingCents };
}

/** Panier venu du navigateur : lignes valides, quantités bornées, un produit une fois. */
export function parseCart(raw: unknown): CartLine[] {
	if (!Array.isArray(raw)) return [];
	const lines = new Map<string, number>();
	for (const entry of raw.slice(0, MAX_CART_LINES * 2)) {
		if (!entry || typeof entry !== 'object') continue;
		const { productId, qty } = entry as { productId?: unknown; qty?: unknown };
		if (typeof productId !== 'string' || !/^[0-9a-f-]{36}$/.test(productId)) continue;
		const count = typeof qty === 'number' && Number.isInteger(qty) ? qty : 0;
		if (count < 1) continue;
		lines.set(productId, Math.min(MAX_QTY, (lines.get(productId) ?? 0) + count));
	}
	return [...lines.entries()].slice(0, MAX_CART_LINES).map(([productId, qty]) => ({ productId, qty }));
}

/** Montant affiché dans la langue de la page (« 12,50 € », « €12.50 »). */
export function formatMoney(cents: number, currency: string, locale: string): string {
	return new Intl.NumberFormat(locale, { style: 'currency', currency }).format(cents / 100);
}

/** Montant saisi (« 12,50 », « 12.5 ») en centimes, ou null s'il est invalide. */
export function parseMoney(raw: string): number | null {
	const clean = raw.trim().replace(/\s/g, '').replace(',', '.');
	if (!/^\d{1,7}(\.\d{1,2})?$/.test(clean)) return null;
	return Math.round(Number(clean) * 100);
}

/** Taux saisi en pourcentage (« 20 », « 5,5 ») en points de base, ou null. */
export function parseVatRate(raw: string): number | null {
	const clean = raw.trim().replace(',', '.');
	if (!/^\d{1,3}(\.\d{1,2})?$/.test(clean)) return null;
	const bps = Math.round(Number(clean) * 100);
	return bps <= 10_000 ? bps : null;
}

/** Montant en décimal pour PayPal (« 12.50 »). */
export function decimalAmount(cents: number): string {
	return (cents / 100).toFixed(2);
}

export const SHOP_PATH = '/shop';
export const CART_PATH = '/cart';
export const productPath = (slug: string) => `${SHOP_PATH}/${encodeURIComponent(slug)}`;
export const orderPath = (id: string, key: string) => `/order/${id}?k=${encodeURIComponent(key)}`;
