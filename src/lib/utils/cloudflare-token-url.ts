/**
 * LIGHTFRAME — URL officielle pré-remplie pour créer un jeton API Cloudflare minimal
 * destiné aux mises à jour (Workers Scripts : modification + D1 : modification).
 *
 * Format officiel Cloudflare Account Owned Token Template :
 * https://developers.cloudflare.com/fundamentals/api/how-to/account-owned-token-template/
 */

const UPDATE_TOKEN_PERMISSIONS = JSON.stringify([
	{ key: 'workers_scripts', type: 'edit' },
	{ key: 'd1', type: 'edit' }
]);

/** Construit l'URL du tableau de bord Cloudflare avec les permissions et le nom déjà pré-remplis. */
export function cloudflareTokenTemplateUrl(workerName?: string): string {
	const trimmed = workerName?.trim();
	const name = trimmed ? `LightFrame Updates (${trimmed})` : 'LightFrame Updates';
	const params = new URLSearchParams({
		to: '/:account/api-tokens',
		permissionGroupKeys: UPDATE_TOKEN_PERMISSIONS,
		name
	});
	return `https://dash.cloudflare.com/?${params.toString()}`;
}
