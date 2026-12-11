import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { EXTENSION_IDS, EXTENSIONS } from './index.js';
import { isValidSemVer } from './linked-screens.js';
import { auditExtensionSource, validateReleaseDate } from './security-audit.js';

function collectSourceFiles(dir: string): string[] {
	const out: string[] = [];
	for (const entry of readdirSync(dir)) {
		const full = join(dir, entry);
		const info = statSync(full);
		if (info.isDirectory()) {
			if (entry === 'paraglide' || entry === 'node_modules') continue;
			out.push(...collectSourceFiles(full));
		} else if (/\.(ts|js|svelte)$/.test(entry) && !entry.endsWith('.test.ts')) {
			out.push(full);
		}
	}
	return out;
}

/**
 * Zero core files under `src/lib/` may import directly from `src/lib/extensions/<id>/`.
 * Every extension must plug in strictly through the generic aggregators in
 * `src/lib/extensions/{index,admin,server,widgets,widgets-ssr,widget-definitions}.ts`.
 */
const EXTENSION_DIRECT_IMPORT_RE = new RegExp(
	`(?:['"])[^'"]*extensions/(${EXTENSION_IDS.join('|')})/[^'"]*(?:['"])`
);

describe('extension architecture boundaries', () => {
	it('requires every declared extension to own its full isolated folder', () => {
		for (const id of EXTENSION_IDS) {
			for (const file of ['manifest.ts', 'admin.ts', 'server.ts', 'admin/layout-guard.ts', 'index.ts']) {
				expect(existsSync(`src/lib/extensions/${id}/${file}`), `missing src/lib/extensions/${id}/${file}`).toBe(true);
			}
		}
	});

	it('forbids core modules in src/lib/ from importing directly from an extension folder', () => {
		const violations: string[] = [];
		for (const file of collectSourceFiles('src/lib')) {
			const rel = relative(process.cwd(), file).replace(/\\/g, '/');
			if (rel.startsWith('src/lib/extensions/')) continue;
			const content = readFileSync(file, 'utf8');
			const match = EXTENSION_DIRECT_IMPORT_RE.exec(content);
			if (!match) continue;
			violations.push(`${rel} imports directly from extensions/${match[1]}/`);
		}
		expect(violations).toEqual([]);
	});

	it('forbids hardcoded Record<ExtensionId, ...> maps in the Extensions admin UI', () => {
		const violations: string[] = [];
		for (const file of collectSourceFiles('src/routes/app/sites/[siteId]/extensions')) {
			const rel = relative(process.cwd(), file).replace(/\\/g, '/');
			const content = readFileSync(file, 'utf8');
			if (/Record<\s*ExtensionId\s*,/.test(content)) {
				violations.push(`${rel} hardcodes Record<ExtensionId, ...> instead of reading from extension manifests`);
			}
		}
		expect(violations).toEqual([]);
	});

	it('requires every built-in extension to declare valid SemVer, non-future updatedAt, and pass security audit', () => {
		for (const ext of EXTENSIONS) {
			expect(isValidSemVer(ext.version), `extension "${ext.id}" must declare a valid SemVer version`).toBe(true);
			const dateCheck = validateReleaseDate(ext.updatedAt);
			expect(dateCheck.ok, `extension "${ext.id}" updatedAt ("${ext.updatedAt ?? ''}") must be a valid non-future ISO date`).toBe(
				true
			);
			const files = collectSourceFiles(`src/lib/extensions/${ext.id}`).map((full) => ({
				path: relative(process.cwd(), full).replace(/\\/g, '/'),
				content: readFileSync(full, 'utf8')
			}));
			const report = auditExtensionSource(files);
			expect(report.findings, `security audit findings in extension "${ext.id}"`).toEqual([]);
		}
	});
});
