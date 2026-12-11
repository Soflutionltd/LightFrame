/**
 * LIGHTFRAME — Central extension security advisory registry.
 *
 * Independent from what each extension claims about itself: allows LightFrame (built-in list
 * plus optional `EXTENSION_ADVISORIES_JSON` environment override) to immediately flag vulnerable
 * versions of any built-in, compiled, or satellite extension without waiting for the extension
 * author to self-report.
 */
import { compareVersions } from '#lib/utils/semver.js';

export interface ExtensionSecurityAdvisory {
	id: string;
	extensionId: string;
	/** SemVer comparator expression: `*`, `=1.2.3`, `<1.4.0`, `<=1.4.0`, `>=1.0.0 <1.4.0`. */
	affectedRange: string;
	severity: 'high' | 'critical';
	summary: string;
	fixedIn?: string;
}

/** Built-in central security advisories shipped with LightFrame core. */
export const BUILTIN_EXTENSION_ADVISORIES: readonly ExtensionSecurityAdvisory[] = [];

const COMPARATOR_RE = /^(<=|>=|<|>|=)?v?(\d+\.\d+\.\d+)$/;

function coreSemver(version: string): string | null {
	const match = /^v?(\d+\.\d+\.\d+)/.exec(version.trim());
	return match ? match[1] : null;
}

/** Evaluates whether a SemVer `version` satisfies a comparator range (e.g. `>=1.0.0 <1.2.4` or `*`). */
export function matchesVersionRange(version: string, affectedRange: string): boolean {
	const trimmedRange = affectedRange.trim();
	if (!trimmedRange) return false;
	if (trimmedRange === '*') return true;

	const core = coreSemver(version);
	if (!core) return false;

	const parts = trimmedRange.split(/[\s,]+/).filter(Boolean);
	if (parts.length === 0) return false;

	for (const part of parts) {
		const match = COMPARATOR_RE.exec(part);
		if (!match) return false;
		const op = match[1] ?? '=';
		const target = match[2];
		const cmp = compareVersions(core, target);
		if (op === '=' && cmp !== 0) return false;
		if (op === '<' && cmp >= 0) return false;
		if (op === '<=' && cmp > 0) return false;
		if (op === '>' && cmp <= 0) return false;
		if (op === '>=' && cmp < 0) return false;
	}
	return true;
}

/** Parses optional JSON advisories (e.g. from `EXTENSION_ADVISORIES_JSON`) and merges them with built-ins. */
export function buildCentralAdvisories(rawEnvJson?: string | null): ExtensionSecurityAdvisory[] {
	const out: ExtensionSecurityAdvisory[] = [...BUILTIN_EXTENSION_ADVISORIES];
	const trimmed = rawEnvJson?.trim();
	if (!trimmed) return out;
	try {
		const parsed: unknown = JSON.parse(trimmed);
		if (!Array.isArray(parsed)) return out;
		for (const item of parsed) {
			if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
			const rec = item as Record<string, unknown>;
			if (
				typeof rec.id === 'string' &&
				typeof rec.extensionId === 'string' &&
				typeof rec.affectedRange === 'string' &&
				typeof rec.summary === 'string' &&
				(rec.severity === 'high' || rec.severity === 'critical')
			) {
				out.push({
					id: rec.id.trim(),
					extensionId: rec.extensionId.trim().toLowerCase(),
					affectedRange: rec.affectedRange.trim(),
					severity: rec.severity,
					summary: rec.summary.trim(),
					...(typeof rec.fixedIn === 'string' && rec.fixedIn.trim() ? { fixedIn: rec.fixedIn.trim() } : {})
				});
			}
		}
	} catch {
		// Malformed env JSON never breaks page rendering.
	}
	return out;
}

/** Returns all central security advisories matching a given extension id and installed version. */
export function matchingAdvisories(
	extensionId: string | undefined,
	version: string | undefined,
	advisories: readonly ExtensionSecurityAdvisory[]
): ExtensionSecurityAdvisory[] {
	if (!extensionId || !version || advisories.length === 0) return [];
	const normalizedId = extensionId.trim().toLowerCase();
	return advisories.filter(
		(adv) => adv.extensionId.toLowerCase() === normalizedId && matchesVersionRange(version, adv.affectedRange)
	);
}
