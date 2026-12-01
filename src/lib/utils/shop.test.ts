import { describe, expect, it } from 'vitest';
import { computeTotals, decimalAmount, formatMoney, parseCart, parseMoney, parseVatRate, vatIncluded, type OrderLine } from './shop';

const book: OrderLine = { productId: 'b', title: 'Livre', kind: 'physical', unitCents: 2110, vatBps: 550, qty: 2 };
const print: OrderLine = { productId: 'p', title: 'Tirage', kind: 'physical', unitCents: 12000, vatBps: 2000, qty: 1 };
const ebook: OrderLine = { productId: 'e', title: 'Catalogue PDF', kind: 'digital', unitCents: 1200, vatBps: 2000, qty: 1 };

describe('boutique : montants', () => {
	it('calcule la TVA comprise dans un prix TTC', () => {
		expect(vatIncluded(12000, 2000)).toBe(2000);
		expect(vatIncluded(2110, 550)).toBe(110);
	});

	it('ajoute la livraison pour un produit physique, offerte au-delà du seuil', () => {
		expect(computeTotals([book, print], { shippingCents: 690, freeShippingCents: null })).toEqual({ subtotalCents: 16220, shippingCents: 690, vatCents: 220 + 2000 + 115, totalCents: 16910 });
		expect(computeTotals([book, print], { shippingCents: 690, freeShippingCents: 15000 }).shippingCents).toBe(0);
		expect(computeTotals([ebook], { shippingCents: 690, freeShippingCents: null })).toEqual({ subtotalCents: 1200, shippingCents: 0, vatCents: 200, totalCents: 1200 });
	});

	it('n’accepte du navigateur qu’un panier propre', () => {
		const id = '0f8fad5b-d9cb-469f-a165-70867728950e';
		expect(parseCart([{ productId: id, qty: 2 }, { productId: id, qty: 200 }, { productId: 'x', qty: 1 }, { productId: id, qty: -1 }, null])).toEqual([{ productId: id, qty: 99 }]);
		expect(parseCart('nope')).toEqual([]);
	});

	it('lit les montants et taux saisis', () => {
		expect(parseMoney('12,50')).toBe(1250);
		expect(parseMoney(' 1 200 ')).toBe(120000);
		expect(parseMoney('12.505')).toBeNull();
		expect(parseVatRate('5,5')).toBe(550);
		expect(parseVatRate('120')).toBeNull();
		expect(decimalAmount(1250)).toBe('12.50');
		expect(formatMoney(1250, 'EUR', 'fr')).toBe('12,50 €');
	});
});
