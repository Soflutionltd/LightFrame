import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { optionLabel, propLabel, widgetDescription, widgetName } from './widget-labels';

/**
 * Le catalogue importe les composants Svelte, que cette suite ne compile pas :
 * il est lu comme texte, pour en tirer identifiants, propriétés et options.
 */
function readCatalogue(): Array<{ id: string; props: Array<{ key: string; options: string[] }> }> {
	const source = readFileSync(new URL('./widgets.ts', import.meta.url), 'utf8');
	const list = source.slice(source.indexOf('export const widgetDefinitions'), source.indexOf('export function getWidgetDefinition'));
	return list
		.split(/\n {2}\{\n {4}id: '/)
		.slice(1)
		.map((chunk) => {
			const schema = chunk.slice(chunk.indexOf('propsSchema: ['), chunk.includes('stylesSchema: [') ? chunk.indexOf('stylesSchema: [') : undefined);
			const props = schema
				.split(/key: '/)
				.slice(1)
				.map((part) => ({
					key: part.slice(0, part.indexOf("'")),
					options: [...part.matchAll(/value: '([^']+)'/g)].map((match) => match[1])
				}));
			return { id: chunk.slice(0, chunk.indexOf("'")), props };
		});
}

describe('libellés du catalogue de widgets', () => {
	const catalogue = readCatalogue();
	const fallback = '\u0000repli';

	it('lit tout le catalogue', () => {
		expect(catalogue.length).toBeGreaterThanOrEqual(25);
		expect(catalogue.find((widget) => widget.id === 'button')?.props.map((prop) => prop.key)).toEqual(['text', 'link', 'variant', 'size']);
		expect(catalogue.find((widget) => widget.id === 'button')?.props[3].options).toEqual(['sm', 'md', 'lg']);
	});

	it('garde le texte de la définition pour un widget inconnu', () => {
		expect(widgetName('MonExtension')).toBe('MonExtension');
		expect(widgetDescription({ id: 'monextension', description: 'Ma description' })).toBe('Ma description');
		expect(propLabel('monextension', { key: 'title', label: 'Mon titre' })).toBe('Mon titre');
		expect(optionLabel('monextension', 'mode', { label: 'Mon mode', value: 'a' })).toBe('Mon mode');
	});

	it('retrouve le widget par le nom de son composant comme par son identifiant', () => {
		expect(widgetName('BlogList')).toBe(widgetName('bloglist'));
		expect(widgetName('BlogList')).not.toBe('BlogList');
	});

	it('donne un nom et une description à chaque widget du catalogue', () => {
		for (const widget of catalogue) {
			expect(widgetName(widget.id), widget.id).not.toBe(widget.id);
			expect(widgetDescription({ id: widget.id, description: fallback }), widget.id).not.toBe(fallback);
		}
	});

	it('traduit chaque propriété et chaque option du catalogue', () => {
		for (const widget of catalogue) {
			for (const prop of widget.props) {
				expect(propLabel(widget.id, { key: prop.key, label: fallback }), `${widget.id}.${prop.key}`).not.toBe(fallback);
				// Les niveaux de titre (H1 à H6) se lisent tels quels dans toutes les langues.
				if (widget.id === 'heading' && prop.key === 'level') continue;
				for (const value of prop.options) {
					expect(optionLabel(widget.id, prop.key, { value, label: fallback }), `${widget.id}.${prop.key}.${value}`).not.toBe(fallback);
				}
			}
		}
	});
});
