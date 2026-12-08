import { describe, expect, it } from 'vitest';
import { widgetDefinitions } from '#lib/utils/widgets.js';
import { optionLabel, propLabel, widgetDescription, widgetName } from './widget-labels';

function readCatalogue(): Array<{ id: string; props: Array<{ key: string; options: string[] }> }> {
	return widgetDefinitions.map((widget) => ({
		id: widget.id,
		props: widget.propsSchema.map((prop) => ({
			key: prop.key,
			options: (prop.type === 'select' ? (prop.options ?? []).map((option) => option.value) : [])
		}))
	}));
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
