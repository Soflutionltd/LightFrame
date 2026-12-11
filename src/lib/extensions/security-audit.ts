/**
 * LIGHTFRAME — Automated security, version-bump, release-date, and privilege-escalation checks
 * for built-in, compiled, and satellite extensions.
 *
 * Pure TypeScript, zero Node-only imports so it runs identically in Cloudflare Workers (MCP tools),
 * browser/SSR tests, and CLI scripts.
 */
import { compareVersions, parseVersion } from '#lib/utils/semver.js';
import type { ExtensionPermission, LightFrameExtensionPackageManifest } from './contract.js';

export interface ExtensionSourceFile {
	path: string;
	content: string;
}

export interface ExtensionAuditFinding {
	path: string;
	rule: 'hardcoded_secret' | 'dynamic_code_execution';
	detail: string;
}

export interface ExtensionAuditReport {
	ok: boolean;
	findings: ExtensionAuditFinding[];
}

const SECRET_PATTERNS: ReadonlyArray<{ label: string; regex: RegExp }> = [
	{ label: 'Stripe live key', regex: /\bsk_live_[0-9a-zA-Z]{16,}\b/ },
	{ label: 'Stripe restricted key', regex: /\brk_live_[0-9a-zA-Z]{16,}\b/ },
	{ label: 'OpenAI API key', regex: /\bsk-(?:proj-)?[0-9a-zA-Z_-]{24,}\b/ },
	{ label: 'Resend API key', regex: /\bre_[0-9a-zA-Z_]{20,}\b/ },
	{ label: 'GitHub classic token', regex: /\bgh[pous]_[0-9a-zA-Z]{24,}\b/ },
	{ label: 'GitHub fine-grained token', regex: /\bgithub_pat_[0-9a-zA-Z_]{24,}\b/ },
	{ label: 'AWS access key ID', regex: /\bAKIA[0-9A-Z]{16}\b/ },
	{ label: 'Private key block', regex: /-----BEGIN (?:RSA |EC |OPENSSH |ED25519 )?PRIVATE KEY-----/ }
];

const DANGEROUS_CODE_PATTERNS: ReadonlyArray<{ label: string; regex: RegExp }> = [
	{ label: 'eval()', regex: /(?:^|[^\w.$])eval\s*\(/ },
	{ label: 'new Function()', regex: /\bnew\s+Function\s*\(/ }
];

/**
 * Scans extension source files for embedded secrets or unsafe dynamic code execution.
 * Used both by CLI validation (`scripts/extensions/check.mjs`) and by MCP AI code patching.
 */
export function auditExtensionSource(files: readonly ExtensionSourceFile[]): ExtensionAuditReport {
	const findings: ExtensionAuditFinding[] = [];
	for (const file of files) {
		if (!file.content) continue;
		for (const pattern of SECRET_PATTERNS) {
			if (pattern.regex.test(file.content)) {
				findings.push({
					path: file.path,
					rule: 'hardcoded_secret',
					detail: `Hardcoded secret detected (${pattern.label}). Move credentials to Worker/environment secrets.`
				});
			}
		}
		if (/\.(?:[cm]?[jt]s|svelte)$/i.test(file.path) && !/\.test\.[jt]s$/i.test(file.path)) {
			for (const pattern of DANGEROUS_CODE_PATTERNS) {
				if (pattern.regex.test(file.content)) {
					findings.push({
						path: file.path,
						rule: 'dynamic_code_execution',
						detail: `Unsafe dynamic code execution (${pattern.label}) is forbidden in extensions.`
					});
				}
			}
		}
	}
	return { ok: findings.length === 0, findings };
}

export interface ApprovedExtensionSnapshot {
	permissions?: readonly ExtensionPermission[];
	publicRoutes?: readonly string[];
	aiToolsEndpoints?: readonly string[];
}

export interface PrivilegeEscalationReport {
	escalated: boolean;
	addedPermissions: ExtensionPermission[];
	addedRoutes: string[];
	addedAiEndpoints: string[];
	requiresMajorBump: boolean;
}

function collectManifestRoutes(manifest: Pick<LightFrameExtensionPackageManifest, 'publicRoutes' | 'publicPreviewPath' | 'screens'>): string[] {
	const out = new Set<string>();
	for (const route of manifest.publicRoutes ?? []) out.add(route);
	if (manifest.publicPreviewPath) out.add(manifest.publicPreviewPath);
	for (const screen of manifest.screens ?? []) {
		for (const route of screen.publicRoutes ?? []) out.add(route);
		if (screen.publicPreviewPath) out.add(screen.publicPreviewPath);
	}
	return [...out].sort();
}

function collectManifestAiEndpoints(manifest: Pick<LightFrameExtensionPackageManifest, 'aiToolsEndpoint' | 'sections' | 'screens'>): string[] {
	const out = new Set<string>();
	if (manifest.aiToolsEndpoint) out.add(manifest.aiToolsEndpoint);
	for (const section of manifest.sections ?? []) {
		if (section.aiToolsEndpoint) out.add(section.aiToolsEndpoint);
	}
	for (const screen of manifest.screens ?? []) {
		if (screen.aiToolsEndpoint) out.add(screen.aiToolsEndpoint);
		for (const section of screen.sections ?? []) {
			if (section.aiToolsEndpoint) out.add(section.aiToolsEndpoint);
		}
	}
	return [...out].sort();
}

/**
 * Compares an already-approved extension capability snapshot against an incoming manifest.
 * Any newly requested permission, public route, or AI tools endpoint flags privilege escalation
 * (requiring explicit admin re-approval and a major version bump for permission escalation).
 */
export function detectPrivilegeEscalation(
	approved: ApprovedExtensionSnapshot,
	incoming: Pick<
		LightFrameExtensionPackageManifest,
		'permissions' | 'publicRoutes' | 'publicPreviewPath' | 'aiToolsEndpoint' | 'sections' | 'screens'
	>
): PrivilegeEscalationReport {
	const prevPerms = new Set(approved.permissions ?? []);
	const addedPermissions =
		approved.permissions !== undefined
			? incoming.permissions.filter((perm) => !prevPerms.has(perm))
			: [];

	const prevRoutes = new Set(approved.publicRoutes ?? []);
	const addedRoutes =
		approved.publicRoutes !== undefined
			? collectManifestRoutes(incoming).filter((route) => !prevRoutes.has(route))
			: [];

	const prevAi = new Set(approved.aiToolsEndpoints ?? []);
	const addedAiEndpoints =
		approved.aiToolsEndpoints !== undefined
			? collectManifestAiEndpoints(incoming).filter((ep) => !prevAi.has(ep))
			: [];

	const escalated = addedPermissions.length > 0 || addedRoutes.length > 0 || addedAiEndpoints.length > 0;
	return {
		escalated,
		addedPermissions,
		addedRoutes,
		addedAiEndpoints,
		requiresMajorBump: addedPermissions.length > 0
	};
}

export type VersionBumpOutcome =
	| { ok: true; kind: 'patch' | 'minor' | 'major' }
	| { ok: false; reason: 'invalid' | 'not_increased' | 'major_required'; message: string };

function coreSemver(version: string): string | null {
	const match = /^v?(\d+\.\d+\.\d+)/.exec(version.trim());
	return match ? match[1] : null;
}

/**
 * Enforces immutable SemVer releases: every update must strictly advance the version,
 * and privilege-expanding updates must bump the major version.
 */
export function checkVersionBump(
	previousVersion: string,
	nextVersion: string,
	options: { requireMajor?: boolean } = {}
): VersionBumpOutcome {
	const prevCore = coreSemver(previousVersion);
	const nextCore = coreSemver(nextVersion);
	if (!prevCore || !nextCore) {
		return { ok: false, reason: 'invalid', message: `Invalid SemVer version (${previousVersion} -> ${nextVersion}).` };
	}
	if (compareVersions(nextCore, prevCore) <= 0) {
		return {
			ok: false,
			reason: 'not_increased',
			message: `Version must strictly increase from ${previousVersion} (received ${nextVersion}).`
		};
	}
	const prev = parseVersion(prevCore);
	const next = parseVersion(nextCore);
	const kind: 'patch' | 'minor' | 'major' =
		next.major > prev.major ? 'major' : next.minor > prev.minor ? 'minor' : 'patch';

	if (options.requireMajor && kind !== 'major') {
		return {
			ok: false,
			reason: 'major_required',
			message: `Adding new permissions requires a major version bump (e.g. ${prev.major + 1}.0.0 instead of ${nextVersion}).`
		};
	}
	return { ok: true, kind };
}

/** Clock skew tolerance (15 minutes) for UTC release dates. */
export const FUTURE_DATE_TOLERANCE_MS = 15 * 60 * 1000;

export type ReleaseDateCheck =
	| { ok: true; timestampMs: number }
	| { ok: false; reason: 'missing' | 'invalid' | 'future' };

/** Validates an extension release date: must be valid ISO and never placed in the future. */
export function validateReleaseDate(isoDate: string | undefined, nowMs = Date.now()): ReleaseDateCheck {
	if (!isoDate || !isoDate.trim()) return { ok: false, reason: 'missing' };
	const parsed = Date.parse(isoDate.trim());
	if (Number.isNaN(parsed)) return { ok: false, reason: 'invalid' };
	if (parsed > nowMs + FUTURE_DATE_TOLERANCE_MS) return { ok: false, reason: 'future' };
	return { ok: true, timestampMs: parsed };
}
