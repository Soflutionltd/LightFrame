/**
 * LIGHTFRAME — Boutique > Abonnements récurrents.
 */
import type { PageServerLoad } from './$types';
import { shopAdmin } from '#lib/server/shop/admin.js';
import { listSubscriptions, type SubscriptionStatus } from '#lib/server/shop/subscriptions.js';

const VALID_STATUSES: ReadonlySet<string> = new Set<SubscriptionStatus>([
	'incomplete',
	'trialing',
	'active',
	'past_due',
	'canceled',
	'expired'
]);

export const load: PageServerLoad = async (event) => {
	const { site, db } = await shopAdmin(event, 'editor');
	const rawStatus = event.url.searchParams.get('status') ?? '';
	const filterStatus = VALID_STATUSES.has(rawStatus) ? (rawStatus as SubscriptionStatus) : undefined;
	const subscriptions = await listSubscriptions(db, site.id, { status: filterStatus, limit: 200 });
	const activeCount = subscriptions.filter((s) => s.status === 'active' || s.status === 'trialing').length;
	return {
		subscriptions,
		filterStatus: filterStatus ?? 'all',
		activeCount
	};
};
