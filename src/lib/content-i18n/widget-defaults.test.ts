import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { LOCALIZED_DEFAULT_PATHS, localizedDefaults } from './widget-defaults';

/**
 * Le catalogue importe les composants Svelte, que cette suite ne compile pas : il est lu comme
 * texte, et les propriétés par défaut de chaque widget (littéraux simples) en sont tirées.
 */
function readDefaults(): Map<string, Record<string, unknown>> {
	const source = readFileSync(new URL('../utils/widgets.ts', import.meta.url), 'utf8');
	const list = source.slice(source.indexOf('export const widgetDefinitions'), source.indexOf('export function getWidgetDefinition'));
	const found = new Map<string, Record<string, unknown>>();
	for (const chunk of list.split(/\n {2}\{\n {4}id: '/).slice(1)) {
		const id = chunk.slice(0, chunk.indexOf("'"));
		found.set(id, new Function(`return (${objectLiteral(chunk, chunk.indexOf('defaultProps: {') + 'defaultProps: '.length)});`)() as Record<string, unknown>);
	}
	return found;
}

/** Littéral `{ … }` qui commence à `start`, accolades comptées hors des chaînes ; commentaires retirés. */
function objectLiteral(source: string, start: number): string {
	let depth = 0;
	let quote: string | null = null;
	for (let index = start; index < source.length; index += 1) {
		const char = source[index];
		if (quote) {
			if (char === '\\') index += 1;
			else if (char === quote) quote = null;
		} else if (char === "'" || char === '"' || char === '`') {
			quote = char;
		} else if (char === '{') {
			depth += 1;
		} else if (char === '}' && --depth === 0) {
			return source.slice(start, index + 1).replace(/^\s*\/\/.*$/gm, '');
		}
	}
	throw new Error(`littéral non fermé à ${start}`);
}

function read(target: unknown, path: string): unknown {
	return path.split('.').reduce<unknown>((node, part) => (node && typeof node === 'object' ? (node as Record<string, unknown>)[part] : undefined), target);
}

describe('textes d’exemple des widgets', () => {
	const defaults = readDefaults();

	it('lit le catalogue', () => {
		expect(defaults.size).toBeGreaterThanOrEqual(26);
		expect(defaults.get('heading')).toMatchObject({ text: 'Your Heading Here', level: 'h2' });
	});

	it('ne vise que des widgets et des propriétés qui existent', () => {
		for (const [widgetId, paths] of Object.entries(LOCALIZED_DEFAULT_PATHS)) {
			expect(defaults.has(widgetId), widgetId).toBe(true);
			for (const path of paths) expect(typeof read(defaults.get(widgetId), path), `${widgetId}.${path}`).toBe('string');
		}
	});

	it('écrit chaque texte dans chacune des 7 langues', () => {
		for (const lang of ['fr', 'en', 'de', 'it', 'es', 'pt', 'nl']) {
			for (const [widgetId, paths] of Object.entries(LOCALIZED_DEFAULT_PATHS)) {
				const props = localizedDefaults(widgetId, defaults.get(widgetId) ?? {}, lang);
				for (const path of paths) expect(String(read(props, path)).trim(), `${lang} ${widgetId}.${path}`).not.toBe('');
			}
		}
	});

	it('remplace les textes sans toucher au reste ni aux propriétés d’origine', () => {
		const original = defaults.get('collectiongrid') ?? {};
		const props = localizedDefaults('collectiongrid', original, 'de');
		expect(props).toMatchObject({ title: 'Unser Angebot', columns: 3, layout: 'grid' });
		expect((props.items as Array<{ name: string }>)[0].name).toBe('Einstieg');
		expect(original.title).toBe('Items');
		expect(localizedDefaults('heading', defaults.get('heading') ?? {}, 'fr').text).toBe('Votre titre ici');
		expect(localizedDefaults('heading', defaults.get('heading') ?? {}, 'xx').text).toBe('Your Heading Here');
	});
});
