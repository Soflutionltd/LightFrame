/**
 * LIGHTFRAME — Anonymous extension install/uninstall telemetry.
 *
 * Sends a privacy-preserving, non-blocking ping (irreversible SHA-256 site hash, zero domain name,
 * zero PII) to the LightFrame Hub directory whenever an extension is installed, activated, or
 * deactivated so the public directory displays accurate WordPress-style active install counters.
 * Never throws and never delays site operations.
 */
import { getEnvString, runInBackground } from './platform.js';

const TELEMETRY_TIMEOUT_MS = 2000;

/** Computes an irreversible 32-char hex hash of a site identifier using Web Crypto SHA-256. */
export async function hashSiteId(siteId: string): Promise<string> {
	const data = new TextEncoder().encode(`lightframe-site-install:v1:${siteId}`);
	const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', data));
	let hex = '';
	for (let i = 0; i < 16; i += 1) {
		hex += digest[i].toString(16).padStart(2, '0');
	}
	return hex;
}

/** Derives the Hub install-telemetry endpoint URL from configured catalog or directory URLs. */
export function resolveInstallTelemetryUrl(
	catalogUrl = getEnvString('EXTENSION_CATALOG_URL'),
	directoryUrl = getEnvString('EXTENSION_DIRECTORY_URL')
): string | null {
	const cleanCatalog = catalogUrl?.trim();
	if (cleanCatalog) {
		try {
			const parsed = new URL(cleanCatalog);
			if (parsed.protocol === 'https:') {
				parsed.pathname = parsed.pathname.replace(/\/catalog\/?$/, '/install');
				if (!parsed.pathname.endsWith('/install')) {
					parsed.pathname = '/api/v1/extensions/install';
				}
				return parsed.toString();
			}
		} catch {
			// Fall through to directory URL.
		}
	}

	const cleanDir = directoryUrl?.trim();
	if (cleanDir) {
		try {
			const parsed = new URL(cleanDir);
			if (parsed.protocol === 'https:') {
				return `${parsed.origin}/api/v1/extensions/install`;
			}
		} catch {
			return null;
		}
	}
	return null;
}

/**
 * Fires a best-effort, background install/uninstall signal to the public directory.
 * Always resolves silently when offline or when no public directory is configured.
 */
export function reportExtensionInstallEvent(
	siteId: string,
	extensionId: string,
	action: 'install' | 'uninstall',
	options: { fetcher?: typeof fetch; endpoint?: string | null } = {}
): void {
	const endpoint = options.endpoint !== undefined ? options.endpoint : resolveInstallTelemetryUrl();
	if (!endpoint || !siteId || !extensionId) return;

	const fetcher = options.fetcher ?? fetch;
	runInBackground(
		(async () => {
			try {
				const siteHash = await hashSiteId(siteId);
				const signal = typeof AbortSignal.timeout === 'function' ? AbortSignal.timeout(TELEMETRY_TIMEOUT_MS) : undefined;
				await fetcher(endpoint, {
					method: 'POST',
					headers: { 'content-type': 'application/json', 'user-agent': 'LightFrame-Telemetry/1.0' },
					body: JSON.stringify({ extensionId, siteHash, action }),
					...(signal ? { signal } : {})
				});
			} catch {
				// Telemetry never interrupts extension activation or installation.
			}
		})()
	);
}
