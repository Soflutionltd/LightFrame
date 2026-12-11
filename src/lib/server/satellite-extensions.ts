/**
 * LIGHTFRAME — Installation d'une extension satellite par manifeste (façon HACS, zéro rebuild).
 *
 * Un Worker externe monté sur un chemin du même nom d'hôte (ex. `/admin/crm`) expose
 * `<chemin>/.well-known/lightframe-extension.json` conforme au contrat `apiVersion: 1`.
 * LightFrame ne contacte JAMAIS un hôte tiers ici : seul `url.origin` est interrogé (anti-SSRF).
 */
import { fail, type RequestEvent } from '@sveltejs/kit';
import { getServerDb, hasD1 } from '#lib/db/server.js';
import {
	ExtensionManifestError,
	validateExtensionPackageManifest,
	type LightFrameExtensionPackageManifest
} from '#lib/extensions/contract.js';
import type { SatelliteProbeResult } from '#lib/extensions/health.js';
import { buildTrustedExtensionKeys, verifyExtensionManifestSignature } from '#lib/extensions/signature.js';
import {
	isLinkedScreenTrashed,
	LinkedScreenError,
	validateLinkedScreens,
	type LinkedScreen
} from '#lib/extensions/linked-screens.js';
import { m } from '#lib/paraglide/messages.js';
import { reportExtensionInstallEvent } from './extension-telemetry.js';
import { getEnvString } from './platform.js';
import { requireSiteAccess } from './site-access.js';

const WELL_KNOWN_SUFFIX = '/.well-known/lightframe-extension.json';
const SAME_HOST_MOUNT_RE = /^\/[a-z0-9/_-]{1,160}$/i;
const PROBE_TIMEOUT_MS = 3000;

/** Normalise le chemin de montage d'un Worker satellite et construit l'URL même-origine de son manifeste. */
export function resolveSatelliteManifestUrl(origin: string, rawMountPath: string): { mountPath: string; manifestUrl: string } {
	const trimmed = rawMountPath.trim().replace(/\/+$/, '');
	if (!trimmed || !SAME_HOST_MOUNT_RE.test(trimmed) || trimmed.startsWith('//') || trimmed.includes('..')) {
		throw new ExtensionManifestError(m.extp_satellite_err_path());
	}
	const manifestPath = trimmed.endsWith(WELL_KNOWN_SUFFIX) ? trimmed : `${trimmed}${WELL_KNOWN_SUFFIX}`;
	const mountPath = trimmed.endsWith(WELL_KNOWN_SUFFIX) ? trimmed.slice(0, -WELL_KNOWN_SUFFIX.length) || '/' : trimmed;
	return { mountPath, manifestUrl: new URL(manifestPath, origin).toString() };
}

/** Convertit un manifeste satellite validé en entrées d'écrans reliés compatibles avec la sidebar. */
export function screensFromSatelliteManifest(
	manifest: LightFrameExtensionPackageManifest,
	fallbackPath: string,
	installedAt = new Date().toISOString()
): LinkedScreen[] {
	if (manifest.mode !== 'satellite') {
		throw new ExtensionManifestError(m.extp_satellite_err_mode());
	}
	const declared =
		manifest.screens && manifest.screens.length > 0
			? manifest.screens
			: [{ label: manifest.name, path: manifest.entry ?? fallbackPath, sidebar: true }];

	return declared.map((screen) => {
		const aiToolsEndpoint = screen.aiToolsEndpoint ?? manifest.aiToolsEndpoint;
		const publicPreviewPath = screen.publicPreviewPath ?? manifest.publicPreviewPath;
		const publicRoutes = screen.publicRoutes ?? manifest.publicRoutes;
		const sections = screen.sections ?? manifest.sections;
		const entry: LinkedScreen = {
			label: screen.label,
			path: screen.path,
			version: manifest.version,
			installedAt,
			manifestPath: fallbackPath,
			extensionId: manifest.id,
			author: manifest.author,
			description: manifest.description
		};
		if (screen.sidebar === false) entry.sidebar = false;
		if (aiToolsEndpoint) entry.aiToolsEndpoint = aiToolsEndpoint;
		if (publicPreviewPath) entry.publicPreviewPath = publicPreviewPath;
		if (publicRoutes && publicRoutes.length > 0) entry.publicRoutes = publicRoutes;
		if (sections && sections.length > 0) entry.sections = sections;
		if (manifest.updatedAt) entry.updatedAt = manifest.updatedAt;
		if (manifest.minCoreVersion) entry.minCoreVersion = manifest.minCoreVersion;
		if (manifest.permissions.length > 0) entry.approvedPermissions = [...manifest.permissions];
		return entry;
	});
}

/** Télécharge et valide le manifeste d'une extension satellite sur le même hôte. */
export async function fetchSatelliteManifest(
	origin: string,
	rawMountPath: string,
	fetcher: typeof fetch = fetch
): Promise<{ manifest: LightFrameExtensionPackageManifest; screens: LinkedScreen[] }> {
	const { mountPath, manifestUrl } = resolveSatelliteManifestUrl(origin, rawMountPath);
	const response = await fetcher(manifestUrl, {
		headers: { accept: 'application/json', 'cache-control': 'no-cache' }
	});
	if (!response.ok) {
		throw new ExtensionManifestError(m.extp_satellite_err_fetch({ status: String(response.status) }));
	}
	let raw: unknown;
	try {
		raw = await response.json();
	} catch {
		throw new ExtensionManifestError(m.extp_satellite_err_json());
	}
	const manifest = validateExtensionPackageManifest(raw);
	const screens = screensFromSatelliteManifest(manifest, mountPath);
	return { manifest, screens };
}

/** Sonde sans lever le manifeste d'une extension satellite (même hôte, timeout court) pour le calcul de santé. */
export async function probeSatelliteManifest(
	origin: string,
	rawMountPath: string,
	fetcher: typeof fetch = fetch
): Promise<SatelliteProbeResult> {
	let manifestUrl: string;
	try {
		manifestUrl = resolveSatelliteManifestUrl(origin, rawMountPath).manifestUrl;
	} catch {
		return { status: 'missing' };
	}

	try {
		const signal = typeof AbortSignal.timeout === 'function' ? AbortSignal.timeout(PROBE_TIMEOUT_MS) : undefined;
		const response = await fetcher(manifestUrl, {
			headers: { accept: 'application/json', 'cache-control': 'no-cache' },
			...(signal ? { signal } : {})
		});
		if (response.status === 404 || response.status === 405) {
			return { status: 'missing' };
		}
		if (!response.ok) {
			return { status: 'unreachable', httpStatus: response.status };
		}
		const raw: unknown = await response.json();
		const manifest = validateExtensionPackageManifest(raw);
		if (manifest.mode !== 'satellite') {
			return { status: 'unreachable' };
		}
		const trustedKeys = buildTrustedExtensionKeys(getEnvString('EXTENSION_TRUSTED_KEYS'));
		const signature = await verifyExtensionManifestSignature(manifest, trustedKeys);
		return { status: 'ok', manifest, signature };
	} catch {
		return { status: 'unreachable' };
	}
}

/** Action SvelteKit : installe une extension satellite à partir de son chemin sur le même domaine. */
export async function installSatelliteExtension(event: RequestEvent<{ siteId: string }>) {
	if (!hasD1()) {
		return fail(503, { satelliteError: m.common_db_unavailable() });
	}
	const { site } = await requireSiteAccess({ locals: event.locals }, event.params.siteId, 'admin');
	const form = await event.request.formData();
	const mountPath = form.get('mountPath');
	if (typeof mountPath !== 'string' || !mountPath.trim()) {
		return fail(400, { satelliteError: m.extp_satellite_err_path() });
	}

	try {
		const { manifest, screens } = await fetchSatelliteManifest(event.url.origin, mountPath, event.fetch);
		const activePaths = new Set(site.linked_screens.filter((s) => !isLinkedScreenTrashed(s)).map((s) => s.path));
		const additions = screens.filter((s) => !activePaths.has(s.path));
		if (additions.length === 0) {
			return fail(400, { satelliteError: m.extp_linked_err_path_duplicate() });
		}
		const addedPaths = new Set(additions.map((s) => s.path));
		const kept = site.linked_screens.filter((s) => !(isLinkedScreenTrashed(s) && addedPaths.has(s.path)));
		const merged = validateLinkedScreens([...kept, ...additions]);
		await getServerDb().updateSite(site.id, { linked_screens: merged });
		reportExtensionInstallEvent(site.id, manifest.id, 'install');
		return { satelliteInstalled: { name: manifest.name, version: manifest.version, count: additions.length } };
	} catch (error) {
		if (error instanceof ExtensionManifestError || error instanceof LinkedScreenError) {
			return fail(400, { satelliteError: error.message });
		}
		return fail(502, { satelliteError: error instanceof Error ? error.message : String(error) });
	}
}
