#!/usr/bin/env node
/**
 * LIGHTFRAME — Official Extension Scaffolder.
 *
 * Single entry point for creating any new built-in, compiled, or satellite extension with:
 *  - strict kebab-case id validation,
 *  - mandatory SemVer `1.0.0` initial version,
 *  - real UTC ISO release date (`updatedAt`),
 *  - minimal default permissions (`["site:read"]`),
 *  - full isolated folder layout enforced by `src/lib/extensions/boundaries.test.ts`.
 *
 * Usage:
 *   npm run ext:create -- <id> --mode=builtin --name="Booking" --description="Appointments and calendar"
 *   npm run ext:create -- <id> --mode=satellite --name="CRM" --description="Client pipeline" --mount=/admin/crm
 *   npm run ext:create -- <id> --mode=compiled --name="Events" --description="Events calendar"
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const ID_RE = /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/;
const RESERVED_IDS = new Set(['core', 'admin', 'api', 'app', 'assets', 'r2', 'sites', 'setup', 'login', 'gallery', 'shop', 'appstats']);

function parseArgs(argv) {
	const flags = {};
	const positional = [];
	for (const arg of argv) {
		if (arg.startsWith('--')) {
			const eq = arg.indexOf('=');
			if (eq === -1) flags[arg.slice(2)] = 'true';
			else flags[arg.slice(2, eq)] = arg.slice(eq + 1);
		} else {
			positional.push(arg);
		}
	}
	return { id: positional[0] ?? flags.id ?? '', flags };
}

function pascalCase(id) {
	return id
		.split('-')
		.filter(Boolean)
		.map((part) => part[0].toUpperCase() + part.slice(1))
		.join('');
}

function camelCase(id) {
	const pascal = pascalCase(id);
	return pascal ? pascal[0].toLowerCase() + pascal.slice(1) : id;
}

function todayUtc() {
	return new Date().toISOString().slice(0, 10);
}

function createBuiltin(id, name, description, author) {
	const root = join(process.cwd(), 'src/lib/extensions', id);
	if (existsSync(root)) {
		throw new Error(`Extension folder already exists: src/lib/extensions/${id}`);
	}
	const camel = camelCase(id);
	const updatedAt = todayUtc();

	mkdirSync(join(root, 'admin'), { recursive: true });

	writeFileSync(
		join(root, 'manifest.ts'),
		`/**
 * LIGHTFRAME — ${name} extension metadata manifest (icon-free, SSR/server safe).
 * Author: ${author}
 */
import type { ExtensionMeta } from '#lib/extensions/manifest.js';

export const ${camel}Manifest: ExtensionMeta<'${id}'> = {
\tid: '${id}',
\tversion: '1.0.0',
\tupdatedAt: '${updatedAt}',
\tname: ${JSON.stringify(name)},
\tdescription: ${JSON.stringify(description)},
\tcomponents: [],
\ttemplates: [],
\tadminPaths: ['/${id}']
};
`
	);

	writeFileSync(
		join(root, 'admin.ts'),
		`/**
 * LIGHTFRAME — ${name} extension admin wiring (sidebar, ⌘K commands, shortcuts).
 */
import { Package } from '#lib/components/icons.js';
import type { ExtensionAdmin } from '#lib/extensions/manifest.js';

export const ${camel}Admin: ExtensionAdmin = {
\thome: '/${id}',
\tnav: [
\t\t{
\t\t\tid: '${id}',
\t\t\tlabel: ${JSON.stringify(name)},
\t\t\ticon: Package,
\t\t\tchildren: [{ label: ${JSON.stringify(name)}, path: '/${id}', active: 'exact' }]
\t\t}
\t],
\tcommands: [
\t\t{
\t\t\tid: 'ext-${id}',
\t\t\tlabel: ${JSON.stringify(name)},
\t\t\tgroup: 'Navigation',
\t\t\ticon: Package,
\t\t\tpath: '/${id}'
\t\t}
\t],
\tshortcuts: []
};
`
	);

	writeFileSync(
		join(root, 'server.ts'),
		`/**
 * LIGHTFRAME — ${name} extension server hooks (media usage, cache invalidation, export).
 */
import type { ExtensionServer } from '#lib/extensions/server.js';

export const ${camel}Server: ExtensionServer = {
\tid: '${id}',
\tmediaUsageSources: [],
\tpublicCacheTables: [],
\texportSections: []
};
`
	);

	writeFileSync(
		join(root, 'admin/layout-guard.ts'),
		`import { assertExtension } from '#lib/extensions/guard.js';

export function assert${pascalCase(id)}Extension(extensions: readonly string[]): void {
\tassertExtension(extensions, '${id}');
}
`
	);

	writeFileSync(
		join(root, 'index.ts'),
		`export { ${camel}Manifest } from './manifest.js';
export { ${camel}Admin } from './admin.js';
export { ${camel}Server } from './server.js';
`
	);

	console.log(`✓ Created built-in extension scaffold in src/lib/extensions/${id}/ (v1.0.0, ${updatedAt})`);
	console.log('Next steps:');
	console.log(`  1. Register ${camel}Manifest / ${camel}Admin / ${camel}Server in src/lib/extensions/{index,admin,server}.ts`);
	console.log('  2. Replace name/description strings with Paraglide i18n keys across messages/{en,fr,de,es,it,pt}.json');
	console.log('  3. Run `npm run ext:check && npm run check && npm test`');
}

function createPackageExtension(id, mode, name, description, author, mountPath) {
	const root = join(process.cwd(), 'extensions', id);
	if (existsSync(root)) {
		throw new Error(`Extension folder already exists: extensions/${id}`);
	}
	mkdirSync(root, { recursive: true });
	const updatedAt = new Date().toISOString();
	const prefix = `ext_${id.replace(/-/g, '_')}_`;

	const manifest = {
		apiVersion: 1,
		id,
		name,
		version: '1.0.0',
		description,
		author,
		mode,
		minCoreVersion: '1.10.0',
		...(mode === 'compiled' ? { tablePrefix: prefix } : {}),
		permissions: ['site:read'],
		...(mode === 'satellite'
			? {
					entry: mountPath,
					screens: [{ label: name, path: mountPath, sidebar: true }]
				}
			: {}),
		updatedAt
	};

	writeFileSync(join(root, 'lightframe.extension.json'), `${JSON.stringify(manifest, null, '\t')}\n`);
	console.log(`✓ Created ${mode} extension scaffold in extensions/${id}/lightframe.extension.json (v1.0.0, ${updatedAt})`);
	if (mode === 'compiled') {
		console.log('Next step: run `node scripts/extensions/sync.mjs && npm run ext:check`');
	} else {
		console.log(`Next step: expose this manifest at ${mountPath}/.well-known/lightframe-extension.json and sign it via \`npm run ext:sign\`.`);
	}
}

function main() {
	const { id, flags } = parseArgs(process.argv.slice(2));
	const mode = flags.mode ?? 'satellite';
	if (!id || !ID_RE.test(id)) {
		console.error('Usage: npm run ext:create -- <kebab-case-id> --mode=builtin|satellite|compiled --name="Name" --description="Short summary"');
		process.exit(1);
	}
	if (RESERVED_IDS.has(id)) {
		console.error(`Extension id "${id}" is reserved.`);
		process.exit(1);
	}
	if (!['builtin', 'satellite', 'compiled'].includes(mode)) {
		console.error(`Invalid --mode="${mode}". Expected: builtin, satellite, or compiled.`);
		process.exit(1);
	}
	const name = (flags.name ?? pascalCase(id)).trim();
	const description = (flags.description ?? `${name} extension for LightFrame.`).trim();
	const author = (flags.author ?? 'LightFrame').trim();
	const mountPath = (flags.mount ?? `/admin/${id}`).trim();

	if (mode === 'builtin') createBuiltin(id, name, description, author);
	else createPackageExtension(id, mode, name, description, author, mountPath);
}

main();
