import { defineCustomServerStrategy, isLocale, type Locale } from '#lib/paraglide/runtime.js';

/** Langue enregistrée sur le compte connecté, posée par hooks.server.ts une fois la session lue. */
const accountLocales = new WeakMap<Request, Locale>();

defineCustomServerStrategy('custom-account', {
	getLocale: (request) => (request ? accountLocales.get(request) : undefined)
});

export function rememberAccountLocale(request: Request, locale: unknown): void {
	if (typeof locale === 'string' && isLocale(locale)) accountLocales.set(request, locale);
}
