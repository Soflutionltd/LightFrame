import { env } from 'cloudflare:workers';
import type { PageServerLoad } from './$types';
import { isEmailConfigured } from '#lib/server/email.js';

export const load: PageServerLoad = async () => ({
	emailConfigured: await isEmailConfigured(env as unknown as Record<string, unknown>)
});
