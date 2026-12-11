#!/usr/bin/env node
/**
 * LIGHTFRAME — Automated extension integrity, version-bump, date, and security checker.
 *
 * Verifies every built-in extension (`src/lib/extensions/<id>/`) and external package extension
 * (`extensions/<id>/lightframe.extension.json`):
 *  1. Valid SemVer `version` (`x.y.z`),
 *  2. Valid non-future ISO `updatedAt` date,
 *  3. Zero embedded secrets and zero `eval()` / `new Function()` calls,
 *  4. With `--base=<git-ref>`: fails if any file inside an extension changed without a strict
 *     SemVer version bump since `<git-ref>`.
 *
 * Usage:
 *   npm run ext:check
 *   node scripts/extensions/check.mjs --base=origin/main
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const ROOT = process.cwd();
const SEMVER_RE = /^(\d+)\.(\d+)\.(\d+)(?:-[a-z0-9.-]+)?$/i;
const FUTURE_TOLERANCE_MS = 15 * 60 * 1000;

const SECRET_PATTERNS = [
	{ label: 'Stripe live key', regex: /\bsk_live_[0-9a-zA-Z]{16,}\b/ },
	{ label: 'Stripe restricted key', regex: /\brk_live_[0-9a-zA-Z]{16,}\b/ },
	{ label: 'OpenAI API key', regex: /\bsk-(?:proj-)?[0-9a-zA-Z_-]{24,}\b/ },
	{ label: 'Resend API key', regex: /\bre_[0-9a-zA-Z_]{20,}\b/ },
	{ label: 'GitHub classic token', regex: /\bgh[pous]_[0-9a-zA-Z]{24,}\b/ },
	{ label: 'GitHub fine-grained token', regex: /\bgithub_pat_[0-9a-zA-Z_]{24,}\b/ },
	{ label: 'AWS access key ID', regex: /\bAKIA[0-9A-Z]{16}\b/ },
	{ label: 'Private key block', regex: /-----BEGIN (?:RSA |EC |OPENSSH |ED25519 )?PRIVATE KEY-----/ }
];

const DANGEROUS_PATTERNS = [
	{ label: 'eval()', regex: /(?:^|[^\w.$])eval\s*\(/ },
	{ label: 'new Function()', regex: /\bnew\s+Function\s*\(/ }
];

function parseBaseFlag(argv) {
	const found = argv.find((arg) => arg.startsWith('--base='));
	return found ? found.slice('--base='.length).trim() : null;
}

function compareSemver(a, b) {
	const ma = SEMVER_RE.exec(a);
	const mb = SEMVER_RE.exec(b);
	if (!ma || !mb) return 0;
	for (let i = 1; i <= 3; i += 1) {
		const diff = Number(ma[i]) - Number(mb[i]);
		if (diff !== 0) return diff;
	}
	return 0;
}

function collectFiles(dir) {
	const out = [];
	if (!existsSync(dir)) return out;
	for (const entry of readdirSync(dir)) {
		const full = join(dir, entry);
		const stat = statSync(full);
		if (stat.isDirectory()) {
			if (entry === 'node_modules') continue;
			out.push(...collectFiles(full));
		} else if (/\.(?:[cm]?[jt]s|svelte|json)$/i.test(entry)) {
			out.push(full);
		}
	}
	return out;
}

function scanSourceFiles(files, errors) {
	for (const full of files) {
		const rel = relative(ROOT, full).replace(/\\/g, '/');
		const content = readFileSync(full, 'utf8');
		for (const pattern of SECRET_PATTERNS) {
			if (pattern.regex.test(content)) {
				errors.push(`${rel}: hardcoded secret detected (${pattern.label}).`);
			}
		}
		if (/\.(?:[cm]?[jt]s|svelte)$/i.test(rel) && !/\.test\.[jt]s$/i.test(rel)) {
			for (const pattern of DANGEROUS_PATTERNS) {
				if (pattern.regex.test(content)) {
					errors.push(`${rel}: unsafe dynamic execution (${pattern.label}) is forbidden in extensions.`);
				}
			}
		}
	}
}

function validateVersionAndDate(label, version, updatedAt, errors) {
	if (!version || !SEMVER_RE.test(version)) {
		errors.push(`${label}: invalid or missing SemVer version ("${version ?? ''}").`);
	}
	if (!updatedAt) {
		errors.push(`${label}: missing updatedAt ISO date.`);
	} else {
		const parsed = Date.parse(updatedAt);
		if (Number.isNaN(parsed)) {
			errors.push(`${label}: invalid updatedAt date ("${updatedAt}").`);
		} else if (parsed > Date.now() + FUTURE_TOLERANCE_MS) {
			errors.push(`${label}: updatedAt ("${updatedAt}") cannot be in the future.`);
		}
	}
}

function extractTsStringField(source, field) {
	const match = new RegExp(`\\b${field}\\s*:\\s*['"]([^'"]+)['"]`).exec(source);
	return match ? match[1] : null;
}

function readGitFile(ref, relPath) {
	try {
		return execFileSync('git', ['show', `${ref}:${relPath}`], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
	} catch {
		return null;
	}
}

function changedPathsSince(ref, folder) {
	try {
		const raw = execFileSync('git', ['diff', '--name-only', `${ref}..HEAD`, '--', folder], {
			encoding: 'utf8',
			stdio: ['ignore', 'pipe', 'ignore']
		});
		return raw.split('\n').map((s) => s.trim()).filter(Boolean);
	} catch {
		return [];
	}
}

function main() {
	const baseRef = parseBaseFlag(process.argv.slice(2));
	const errors = [];
	let checkedCount = 0;

	// 1. Built-in extensions under src/lib/extensions/<id>/
	const builtinRoot = join(ROOT, 'src/lib/extensions');
	for (const entry of readdirSync(builtinRoot).sort()) {
		const dir = join(builtinRoot, entry);
		if (!statSync(dir).isDirectory()) continue;
		const manifestPath = join(dir, 'manifest.ts');
		if (!existsSync(manifestPath)) continue;
		checkedCount += 1;

		const relManifest = relative(ROOT, manifestPath).replace(/\\/g, '/');
		const source = readFileSync(manifestPath, 'utf8');
		const version = extractTsStringField(source, 'version');
		const updatedAt = extractTsStringField(source, 'updatedAt');
		validateVersionAndDate(`builtin/${entry}`, version, updatedAt, errors);
		scanSourceFiles(collectFiles(dir), errors);

		if (baseRef && version) {
			const changed = changedPathsSince(baseRef, `src/lib/extensions/${entry}`);
			if (changed.length > 0) {
				const prevSource = readGitFile(baseRef, relManifest);
				const prevVersion = prevSource ? extractTsStringField(prevSource, 'version') : null;
				if (prevVersion && compareSemver(version, prevVersion) <= 0) {
					errors.push(
						`builtin/${entry}: code changed since ${baseRef} (${changed.length} file(s)) without bumping version (still ${version}).`
					);
				}
			}
		}
	}

	// 2. External package extensions under extensions/<id>/lightframe.extension.json
	const externalRoot = join(ROOT, 'extensions');
	if (existsSync(externalRoot)) {
		for (const entry of readdirSync(externalRoot).sort()) {
			const dir = join(externalRoot, entry);
			if (!statSync(dir).isDirectory()) continue;
			const manifestPath = join(dir, 'lightframe.extension.json');
			if (!existsSync(manifestPath)) continue;
			checkedCount += 1;

			const relManifest = relative(ROOT, manifestPath).replace(/\\/g, '/');
			let manifest;
			try {
				manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
			} catch (err) {
				errors.push(`${relManifest}: unreadable JSON (${err instanceof Error ? err.message : String(err)}).`);
				continue;
			}
			validateVersionAndDate(`external/${entry}`, manifest.version, manifest.updatedAt, errors);
			scanSourceFiles(collectFiles(dir), errors);

			if (baseRef && typeof manifest.version === 'string') {
				const changed = changedPathsSince(baseRef, `extensions/${entry}`);
				if (changed.length > 0) {
					const prevRaw = readGitFile(baseRef, relManifest);
					if (prevRaw) {
						try {
							const prev = JSON.parse(prevRaw);
							if (typeof prev.version === 'string' && compareSemver(manifest.version, prev.version) <= 0) {
								errors.push(
									`external/${entry}: code changed since ${baseRef} without bumping version (still ${manifest.version}).`
								);
							}
						} catch {
							// Previous manifest unreadable — ignore bump comparison.
						}
					}
				}
			}
		}
	}

	if (errors.length > 0) {
		console.error(`✗ Extension checks failed (${errors.length} issue(s)):\n  - ${errors.join('\n  - ')}`);
		process.exit(1);
	}
	console.log(`✓ Extension checks passed (${checkedCount} extension(s) verified${baseRef ? `, compared to ${baseRef}` : ''}).`);
}

main();
