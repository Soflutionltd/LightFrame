/**
 * LIGHTFRAME — Boutique : lecture des formulaires de l'administration.
 */
import { error } from '@sveltejs/kit';
import { getServerD1 } from '#lib/db/server.js';
import { hasExtension } from '#lib/extensions/index.js';
import { requireSiteAccess, type SiteRole } from '#lib/server/site-access.js';
import { isBillingInterval, isCurrency, parseMoney, parseVatRate, type Currency } from '#lib/utils/shop.js';
import type { ProductInput, SettingsInput } from './store.js';

export type ProductFormError = 'title' | 'slug' | 'price' | 'vat' | 'stock' | 'images';
export type SettingsFormError = 'currency' | 'shipping' | 'free' | 'countries' | 'email' | 'stripe' | 'webhook' | 'paypal';

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function slugify(value: string): string {
	return value
		.normalize('NFD')
		.replace(/\p{M}/gu, '')
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-+|-+$/g, '')
		.slice(0, 120);
}

const text = (form: FormData, key: string) => String(form.get(key) ?? '').trim();

export function parseProductForm(form: FormData): { input: ProductInput } | { error: ProductFormError } {
	const title = text(form, 'title').slice(0, 200);
	if (!title) return { error: 'title' };
	const slug = text(form, 'slug') || slugify(title);
	if (!SLUG.test(slug) || slug.length > 120) return { error: 'slug' };
	const priceCents = parseMoney(text(form, 'price'));
	if (priceCents === null) return { error: 'price' };
	const vatBps = parseVatRate(text(form, 'vat') || '0');
	if (vatBps === null) return { error: 'vat' };
	const stockRaw = text(form, 'stock');
	const stock = stockRaw === '' ? null : Number(stockRaw);
	if (stock !== null && (!Number.isInteger(stock) || stock < 0 || stock > 1_000_000)) return { error: 'stock' };
	const images = form.getAll('images').map(String).filter(Boolean);
	if (images.length > 12 || images.some((url) => !/^(https?:\/\/|\/(?!\/))/.test(url) || url.length > 2000)) return { error: 'images' };
	const rawInterval = text(form, 'billingInterval');
	const billingInterval = isBillingInterval(rawInterval) ? rawInterval : null;
	const rawTrial = text(form, 'trialDays');
	const parsedTrial = rawTrial === '' ? 0 : Number(rawTrial);
	const trialDays = billingInterval && Number.isInteger(parsedTrial) && parsedTrial >= 0 && parsedTrial <= 365 ? parsedTrial : 0;
	return {
		input: {
			title,
			slug,
			description: text(form, 'description').slice(0, 10_000),
			priceCents,
			vatBps,
			kind: text(form, 'kind') === 'digital' ? 'digital' : 'physical',
			billingInterval,
			trialDays,
			stock,
			images,
			status: text(form, 'status') === 'published' ? 'published' : 'draft'
		}
	};
}

/** Clé saisie : vide = garder celle en place ; case « retirer » cochée = `null`. */
function secretField(form: FormData, key: string, prefix: RegExp): string | null | '' | false {
	if (form.get(`${key}_remove`) === 'on') return null;
	const value = text(form, key);
	if (!value) return '';
	return prefix.test(value) && value.length <= 300 ? value : false;
}

export function parseSettingsForm(form: FormData): { input: SettingsInput } | { error: SettingsFormError } {
	const currency = text(form, 'currency');
	if (!isCurrency(currency)) return { error: 'currency' };
	const shippingCents = parseMoney(text(form, 'shipping') || '0');
	if (shippingCents === null) return { error: 'shipping' };
	const freeRaw = text(form, 'freeShipping');
	const freeShippingCents = freeRaw === '' ? null : parseMoney(freeRaw);
	if (freeRaw !== '' && freeShippingCents === null) return { error: 'free' };
	const countries = [...new Set(text(form, 'countries').toUpperCase().split(/[\s,;]+/).filter(Boolean))];
	if (countries.length === 0 || countries.length > 100 || countries.some((code) => !/^[A-Z]{2}$/.test(code))) return { error: 'countries' };
	const notifyEmail = text(form, 'notifyEmail').toLowerCase();
	if (notifyEmail && !EMAIL.test(notifyEmail)) return { error: 'email' };
	const stripeSecret = secretField(form, 'stripeSecret', /^(sk|rk)_(test|live)_[A-Za-z0-9]+$/);
	if (stripeSecret === false) return { error: 'stripe' };
	const stripeWebhook = secretField(form, 'stripeWebhook', /^whsec_[A-Za-z0-9]+$/);
	if (stripeWebhook === false) return { error: 'webhook' };
	const paypalSecret = secretField(form, 'paypalSecret', /^[A-Za-z0-9_-]{20,}$/);
	if (paypalSecret === false) return { error: 'paypal' };
	const paypalClientId = text(form, 'paypalClientId');
	if (paypalClientId && !/^[A-Za-z0-9_-]{20,}$/.test(paypalClientId)) return { error: 'paypal' };
	return {
		input: {
			currency: currency as Currency,
			shippingCents,
			freeShippingCents,
			countries,
			notifyEmail,
			paypalClientId,
			paypalMode: text(form, 'paypalMode') === 'live' ? 'live' : 'sandbox',
			stripeSecret,
			stripeWebhook,
			paypalSecret
		}
	};
}


/** Accès à l'administration de la boutique : rôle suffisant, extension activée, base présente. */
export async function shopAdmin(event: { params: { siteId: string }; locals: App.Locals }, role: SiteRole) {
	const access = await requireSiteAccess(event, event.params.siteId, role);
	const db = getServerD1();
	if (!db || !hasExtension(access.site.extensions ?? [], 'shop')) throw error(404, 'Page introuvable');
	return { ...access, db };
}
