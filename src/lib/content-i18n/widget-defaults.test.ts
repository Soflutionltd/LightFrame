import { describe, expect, it } from 'vitest';
import { widgetDefinitions } from '#lib/utils/widgets.js';
import { LOCALIZED_DEFAULT_PATHS, localizedDefaults } from './widget-defaults';

function readDefaults(): Map<string, Record<string, unknown>> {
	const found = new Map<string, Record<string, unknown>>();
	for (const widget of widgetDefinitions) {
		found.set(widget.id, structuredClone(widget.defaultProps));
	}
	return found;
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
