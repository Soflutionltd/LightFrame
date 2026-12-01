/**
 * LIGHTFRAME — Panier du visiteur, gardé dans son navigateur (commodité : il ne sert qu'à dire
 * quoi et combien ; le serveur relit prix et stock). Un stockage indisponible donne un panier vide.
 */
import { MAX_CART_LINES, MAX_QTY, parseCart, type CartLine } from './shop.js';

const KEY = 'lf-cart';

export function readCart(): CartLine[] {
	try {
		return parseCart(JSON.parse(localStorage.getItem(KEY) ?? '[]'));
	} catch {
		return [];
	}
}

export function writeCart(lines: CartLine[]): void {
	try {
		localStorage.setItem(KEY, JSON.stringify(lines.slice(0, MAX_CART_LINES)));
	} catch {
		// Navigation privée ou stockage plein : le panier ne survit pas au rechargement.
	}
}

export function addToCart(productId: string, qty: number): CartLine[] {
	const lines = readCart();
	const existing = lines.find((line) => line.productId === productId);
	if (existing) existing.qty = Math.min(MAX_QTY, existing.qty + qty);
	else lines.push({ productId, qty: Math.min(MAX_QTY, Math.max(1, qty)) });
	writeCart(lines);
	return lines;
}

export function clearCart(): void {
	writeCart([]);
}
