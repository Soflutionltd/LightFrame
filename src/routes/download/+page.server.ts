/**
 * LIGHTFRAME — Page de téléchargement : dernière version publique, lue dans le manifeste signé
 * que lisent aussi les instances auto-hébergées.
 */
import type { PageServerLoad } from './$types';
import { RELEASES_REPO } from '#lib/release/manifest.js';
import { latestManifest } from '#lib/server/updates.js';

export const load: PageServerLoad = async () => {
	try {
		const { version, archive } = await latestManifest();
		return {
			release: {
				version,
				size: archive.size,
				sha256: archive.sha256,
				releasesUrl: `https://github.com/${RELEASES_REPO}/releases/tag/v${version}`
			}
		};
	} catch (error) {
		// La page reste lisible sans la distribution ; le bouton de téléchargement est alors retiré.
		console.error(`Téléchargement : manifeste illisible (${error instanceof Error ? error.message : String(error)})`);
		return { release: null };
	}
};
