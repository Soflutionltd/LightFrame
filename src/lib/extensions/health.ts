/**
 * LIGHTFRAME — Extension & core health scoring engine.
 *
 * Pure, deterministic health evaluation (0..100) for:
 *  - LightFrame core (update lag, failed runs, auto-update toggle)
 *  - Built-in extensions (core update lag, release date validity/staleness, central advisories)
 *  - Satellite / linked extensions (version presence, manifest availability, update lag,
 *    core version compatibility, deprecation, self-reported & central security advisories,
 *    Ed25519 signature verification, privilege escalation, release date validity/staleness)
 */
import { matchingAdvisories, type ExtensionSecurityAdvisory } from './advisories.js';
import type { ExtensionPermission, LightFrameExtensionPackageManifest } from './contract.js';
import { detectPrivilegeEscalation, validateReleaseDate } from './security-audit.js';
import type { ExtensionSignatureVerification } from './signature.js';
import { compareVersions, updateKind } from '#lib/utils/semver.js';

export type HealthLevel = 'healthy' | 'warning' | 'critical';

export type HealthReasonCode =
	| 'up_to_date'
	| 'update_patch'
	| 'update_minor'
	| 'update_major'
	| 'last_update_failed'
	| 'auto_update_off'
	| 'version_missing'
	| 'manifest_missing'
	| 'manifest_unreachable'
	| 'incompatible_core'
	| 'deprecated'
	| 'security_advisory'
	| 'central_advisory'
	| 'privilege_escalation'
	| 'signature_missing'
	| 'signature_invalid'
	| 'date_missing'
	| 'future_date'
	| 'stale_6m'
	| 'stale_12m'
	| 'stale_24m';

export interface HealthReason {
	code: HealthReasonCode;
	penalty: number;
	/** Optional context string (e.g. latest version, minCoreVersion, advisory count, HTTP status). */
	detail?: string;
}

export interface ExtensionHealth {
	score: number;
	level: HealthLevel;
	reasons: HealthReason[];
}

export type SatelliteProbeResult =
	| {
			status: 'ok';
			manifest: LightFrameExtensionPackageManifest;
			signature?: ExtensionSignatureVerification;
	  }
	| { status: 'missing' }
	| { status: 'unreachable'; httpStatus?: number };

const DAY_MS = 24 * 60 * 60 * 1000;
const STALE_6M_DAYS = 180;
const STALE_12M_DAYS = 365;
const STALE_24M_DAYS = 730;

/** Extracts `major.minor.patch` from a SemVer string (stripping optional `v` prefix or prerelease suffix). */
function coreSemver(version: string): string | null {
	const match = /^v?(\d+\.\d+\.\d+)/.exec(version.trim());
	return match ? match[1] : null;
}

function safeUpdateKind(current: string, target: string): 'patch' | 'minor' | 'major' | null {
	const cur = coreSemver(current);
	const tgt = coreSemver(target);
	if (!cur || !tgt) return null;
	return updateKind(cur, tgt);
}

function safeCompareVersions(a: string, b: string): number | null {
	const left = coreSemver(a);
	const right = coreSemver(b);
	if (!left || !right) return null;
	return compareVersions(left, right);
}

/** Maps a numeric 0..100 score to a health tier. */
export function scoreToLevel(score: number): HealthLevel {
	if (score >= 80) return 'healthy';
	if (score >= 50) return 'warning';
	return 'critical';
}

function finalizeHealth(reasons: HealthReason[]): ExtensionHealth {
	const totalPenalty = reasons.reduce((sum, reason) => sum + reason.penalty, 0);
	const score = Math.max(0, Math.min(100, 100 - totalPenalty));
	const finalReasons: HealthReason[] =
		reasons.length === 0 ? [{ code: 'up_to_date', penalty: 0 }] : reasons;
	return { score, level: scoreToLevel(score), reasons: finalReasons };
}

function evaluateDateHealth(
	isoDate: string | undefined,
	nowMs: number,
	penalizeMissing: boolean
): HealthReason | null {
	const check = validateReleaseDate(isoDate, nowMs);
	if (!check.ok) {
		if (check.reason === 'future') return { code: 'future_date', penalty: 35 };
		return penalizeMissing ? { code: 'date_missing', penalty: 15 } : null;
	}
	const ageDays = (nowMs - check.timestampMs) / DAY_MS;
	if (ageDays > STALE_24M_DAYS) return { code: 'stale_24m', penalty: 40 };
	if (ageDays > STALE_12M_DAYS) return { code: 'stale_12m', penalty: 25 };
	if (ageDays > STALE_6M_DAYS) return { code: 'stale_6m', penalty: 10 };
	return null;
}

export interface CoreHealthInput {
	installedVersion: string;
	latestVersion: string | null;
	autoUpdate: boolean;
	lastRunFailed: boolean;
}

/** Computes health score for LightFrame core. */
export function evaluateCoreHealth(input: CoreHealthInput): ExtensionHealth {
	const reasons: HealthReason[] = [];
	if (input.latestVersion) {
		const kind = safeUpdateKind(input.installedVersion, input.latestVersion);
		if (kind === 'patch') {
			reasons.push({ code: 'update_patch', penalty: 10, detail: input.latestVersion });
		} else if (kind === 'minor') {
			reasons.push({ code: 'update_minor', penalty: 25, detail: input.latestVersion });
		} else if (kind === 'major') {
			reasons.push({ code: 'update_major', penalty: 45, detail: input.latestVersion });
		}
	}
	if (input.lastRunFailed) {
		reasons.push({ code: 'last_update_failed', penalty: 20 });
	}
	if (!input.autoUpdate) {
		reasons.push({ code: 'auto_update_off', penalty: 5 });
	}
	return finalizeHealth(reasons);
}

export interface BuiltInHealthInput {
	coreHealth: ExtensionHealth;
	updatedAt: string;
	extensionId?: string;
	version?: string;
	centralAdvisories?: readonly ExtensionSecurityAdvisory[];
	now?: number;
}

/** Computes health score for a built-in extension (core lag + central advisories + date validity/staleness). */
export function evaluateBuiltInHealth(input: BuiltInHealthInput): ExtensionHealth {
	const reasons: HealthReason[] = [];
	for (const reason of input.coreHealth.reasons) {
		if (reason.code === 'update_patch' || reason.code === 'update_minor' || reason.code === 'update_major') {
			reasons.push(reason);
		}
	}
	const matchedCentral = matchingAdvisories(input.extensionId, input.version, input.centralAdvisories ?? []);
	if (matchedCentral.length > 0) {
		reasons.push({ code: 'central_advisory', penalty: 55, detail: String(matchedCentral.length) });
	}
	const dateReason = evaluateDateHealth(input.updatedAt, input.now ?? Date.now(), true);
	if (dateReason) reasons.push(dateReason);
	return finalizeHealth(reasons);
}

export interface SatelliteHealthInput {
	coreVersion: string;
	extensionId?: string;
	storedVersion?: string;
	storedInstalledAt?: string;
	storedUpdatedAt?: string;
	storedMinCoreVersion?: string;
	approvedPermissions?: readonly ExtensionPermission[];
	approvedRoutes?: readonly string[];
	approvedAiToolsEndpoints?: readonly string[];
	centralAdvisories?: readonly ExtensionSecurityAdvisory[];
	probe: SatelliteProbeResult;
	now?: number;
}

/** Computes health score for a satellite or linked extension. */
export function evaluateSatelliteHealth(input: SatelliteHealthInput): ExtensionHealth {
	const reasons: HealthReason[] = [];
	const nowMs = input.now ?? Date.now();

	if (!input.storedVersion) {
		reasons.push({ code: 'version_missing', penalty: 20 });
	}

	if (input.probe.status === 'missing') {
		reasons.push({ code: 'manifest_missing', penalty: 25 });
	} else if (input.probe.status === 'unreachable') {
		reasons.push({
			code: 'manifest_unreachable',
			penalty: 35,
			...(input.probe.httpStatus ? { detail: String(input.probe.httpStatus) } : {})
		});
	} else {
		const remote = input.probe.manifest;
		if (input.storedVersion) {
			const kind = safeUpdateKind(input.storedVersion, remote.version);
			if (kind === 'patch') {
				reasons.push({ code: 'update_patch', penalty: 15, detail: remote.version });
			} else if (kind === 'minor') {
				reasons.push({ code: 'update_minor', penalty: 25, detail: remote.version });
			} else if (kind === 'major') {
				reasons.push({ code: 'update_major', penalty: 40, detail: remote.version });
			}
		}
		if (remote.deprecated) {
			reasons.push({ code: 'deprecated', penalty: 35 });
		}
		if (remote.securityAdvisories && remote.securityAdvisories.length > 0) {
			reasons.push({
				code: 'security_advisory',
				penalty: 50,
				detail: String(remote.securityAdvisories.length)
			});
		}

		if (input.probe.signature) {
			if (input.probe.signature.status === 'unsigned') {
				reasons.push({ code: 'signature_missing', penalty: 10 });
			} else if (input.probe.signature.status === 'invalid') {
				reasons.push({ code: 'signature_invalid', penalty: 60, detail: input.probe.signature.reason });
			}
		}

		const escalation = detectPrivilegeEscalation(
			{
				permissions: input.approvedPermissions,
				publicRoutes: input.approvedRoutes,
				aiToolsEndpoints: input.approvedAiToolsEndpoints
			},
			remote
		);
		if (escalation.escalated) {
			const added = [
				...escalation.addedPermissions,
				...escalation.addedRoutes,
				...escalation.addedAiEndpoints
			];
			reasons.push({
				code: 'privilege_escalation',
				penalty: 40,
				detail: added.slice(0, 3).join(', ')
			});
		}
	}

	const effectiveExtensionId =
		(input.probe.status === 'ok' ? input.probe.manifest.id : undefined) ?? input.extensionId;
	const effectiveVersion =
		input.storedVersion ?? (input.probe.status === 'ok' ? input.probe.manifest.version : undefined);
	const matchedCentral = matchingAdvisories(
		effectiveExtensionId,
		effectiveVersion,
		input.centralAdvisories ?? []
	);
	if (matchedCentral.length > 0) {
		reasons.push({ code: 'central_advisory', penalty: 55, detail: String(matchedCentral.length) });
	}

	const effectiveMinCore =
		(input.probe.status === 'ok' ? input.probe.manifest.minCoreVersion : undefined) ?? input.storedMinCoreVersion;
	if (effectiveMinCore) {
		const cmp = safeCompareVersions(input.coreVersion, effectiveMinCore);
		if (cmp !== null && cmp < 0) {
			reasons.push({ code: 'incompatible_core', penalty: 40, detail: effectiveMinCore });
		}
	}

	const effectiveDate =
		(input.probe.status === 'ok' ? input.probe.manifest.updatedAt : undefined) ??
		input.storedUpdatedAt ??
		input.storedInstalledAt;
	const dateReason = evaluateDateHealth(effectiveDate, nowMs, input.probe.status === 'ok');
	if (dateReason) reasons.push(dateReason);

	return finalizeHealth(reasons);
}
