import type { PageServerLoad } from './$types';
import { getServerDb, hasD1 } from '#lib/db/server.js';

export const load: PageServerLoad = async ({ params }) => {
	let artworks: Awaited<ReturnType<ReturnType<typeof getServerDb>['getArtworks']>> = [];
	const fromDb = hasD1();
	if (fromDb) {
		artworks = await getServerDb().getArtworks(params.siteId);
	}
	return { artworks, source: fromDb ? ('db' as const) : ('none' as const) };
};
