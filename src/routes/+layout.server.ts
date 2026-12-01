import { env } from 'cloudflare:workers';
import type { LayoutServerLoad } from './$types';
import { turnstileSiteKey } from '#lib/server/turnstile.js';

export const load: LayoutServerLoad = async () => ({
	turnstileSiteKey: turnstileSiteKey(env)
});
