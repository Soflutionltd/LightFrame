import { describe, expect, it } from 'vitest';
import { widgetDefinitions } from '#lib/utils/widgets.js';
import type { Block } from '#lib/types/widget.js';
import type { RichDoc } from '#lib/utils/rich-text.js';
import { SITE_LANGUAGES } from '#lib/utils/site-settings.js';
import { FIXED_PROPS, LIST_TEXT, TEXT_PROPS } from './fields';
import { CONTENT_LANGS, contentLangOf, isLocalizablePath, stripLangPrefix } from './lang';
import { publicText } from './public-text';
import { isValidMarked, richSegments, translateRich } from './rich';
import { blockSegments, fieldSegments, menuSegments, textHash, translateBlocks, translateField, translateMenu, type Translation } from './strings';

const block = (id: string, component: string, props: Record<string, unknown>, extra: Partial<Block> = {}): Block => ({ id, component, props, styles: {}, ...extra });
const lookupOf = (entries: Record<string, [string, string]>) => (key: string): Translation | undefined =>
	entries[key] ? { value: entries[key][0], sourceHash: textHash(entries[key][1]) } : undefined;

describe('catalogue de widgets', () => {
	const catalogue = widgetDefinitions.map((widget) => ({
		id: widget.id,
		props: widget.propsSchema.map((prop) => ({ key: prop.key, type: prop.type }))
	}));

	it('lit tout le catalogue', () => {
		expect(catalogue.length).toBeGreaterThanOrEqual(25);
		expect(catalogue.find((widget) => widget.id === 'hero')?.props.map((prop) => prop.key)).toEqual([
			'title',
			'subtitle',
			'buttonText',
			'buttonLink',
			'backgroundImage',
			'overlayOpacity',
			'overlayCss',
			'showOverlay'
		]);
	});

	it('range chaque propriété de texte : traduite, ou fixe', () => {
		for (const widget of catalogue) {
			for (const prop of widget.props) {
				if (prop.type !== 'text' && prop.type !== 'textarea') continue;
				const translated = TEXT_PROPS[widget.id]?.includes(prop.key) ?? false;
				const fixed = FIXED_PROPS[widget.id]?.includes(prop.key) ?? false;
				expect(translated !== fixed, `${widget.id}.${prop.key} doit être dans TEXT_PROPS ou dans FIXED_PROPS, pas les deux`).toBe(true);
			}
		}
	});

	it('décrit chaque liste saisie en JSON', () => {
		for (const widget of catalogue) {
			for (const prop of widget.props) {
				if (prop.type === 'array') expect(LIST_TEXT[widget.id]?.[prop.key], `${widget.id}.${prop.key}`).toBeDefined();
			}
		}
	});

	it('ne cite que des widgets et des propriétés qui existent', () => {
		for (const [id, names] of Object.entries({ ...TEXT_PROPS })) {
			const widget = catalogue.find((entry) => entry.id === id);
			expect(widget, id).toBeDefined();
			for (const name of names) expect(widget?.props.map((prop) => prop.key), `${id}.${name}`).toContain(name);
		}
	});
});

describe('textes d’une page', () => {
	const blocks: Block[] = [
		block('h1', 'Heading', { text: 'Bienvenue', level: 'h1' }),
		block('s1', 'Section', {}, {
			children: [
				block('sp', 'Spacer', { height: '40px' }),
				block('fg', 'Figures', { title: 'En chiffres', items: [{ value: '12', label: 'Artistes', suffix: '+' }, { value: '8', label: 'Expositions' }] }),
				block('mq', 'Marquee', { items: ['Peinture', { text: 'Sculpture', href: '/sculpture' }, '2026'] }),
				block('cg', 'CollectionGrid', { title: 'Menu', items: [{ name: 'Entrée', price: '12 €' }] })
			]
		}),
		block('bp', 'BlogPost', { title: 'Titre de secours', content: 'Corps' }, { bindings: { title: { kind: 'field', path: 'item.title' } } }),
		block('bt', 'Button', { text: 'Écrire', link: '/contact' }, { responsive: { mobile: { props: { text: 'Écrire vite' } } } })
	];

	it('trouve les textes affichés, pas les valeurs techniques ni les nombres', () => {
		expect(blockSegments(blocks).map((segment) => [segment.key, segment.text, segment.strict])).toEqual([
			['b:h1.text', 'Bienvenue', false],
			['b:fg.title', 'En chiffres', false],
			['b:fg.items[0].label', 'Artistes', true],
			['b:fg.items[1].label', 'Expositions', true],
			['b:mq.items[0]', 'Peinture', true],
			['b:mq.items[1].text', 'Sculpture', true],
			['b:cg.title', 'Menu', false],
			// « 12 € » n'a pas de lettre : rien à traduire.
			['b:cg.items[0].name', 'Entrée', true],
			['b:bp.content', 'Corps', false],
			['b:bt.text', 'Écrire', false],
			['b:bt@mobile.text', 'Écrire vite', false]
		]);
	});

	it('remet les traductions sans toucher à l’original ni à la mise en page', () => {
		const translated = translateBlocks(blocks, lookupOf({
			'b:h1.text': ['Welcome', 'Bienvenue'],
			'b:fg.items[1].label': ['Exhibitions', 'Expositions'],
			'b:mq.items[0]': ['Painting', 'Peinture'],
			'b:bt@mobile.text': ['Write now', 'Écrire vite']
		}));
		expect(translated[0].props).toEqual({ text: 'Welcome', level: 'h1' });
		const figures = translated[1].children?.[1].props.items as Array<Record<string, string>>;
		expect(figures.map((item) => item.label)).toEqual(['Artistes', 'Exhibitions']);
		expect((translated[1].children?.[2].props.items as unknown[])[0]).toBe('Painting');
		expect(translated[3].props).toEqual({ text: 'Écrire', link: '/contact' });
		expect(translated[3].responsive?.mobile?.props?.text).toBe('Write now');
		expect(blocks[0].props.text).toBe('Bienvenue');
	});

	it('garde la traduction d’un texte simple modifié, pas celle d’un élément de liste', () => {
		const lookup = lookupOf({ 'b:h1.text': ['Welcome', 'Ancien titre'], 'b:fg.items[0].label': ['Sculptors', 'Sculpteurs'] });
		const translated = translateBlocks(blocks, lookup);
		expect(translated[0].props.text).toBe('Welcome');
		expect((translated[1].children?.[1].props.items as Array<Record<string, string>>)[0].label).toBe('Artistes');
	});

	it('traduit un paragraphe mis en forme sur place, mise en forme gardée', () => {
		const contentDoc = {
			type: 'doc',
			content: [
				{ type: 'paragraph', content: [{ type: 'text', text: 'Bonjour ' }, { type: 'text', text: 'à tous', marks: [{ type: 'bold' }] }] },
				{ type: 'paragraph', content: [{ type: 'text', text: 'Suite' }] }
			]
		};
		const page = [block('t', 'Text', { content: 'Bonjour à tous\n\nSuite', contentDoc })];
		expect(blockSegments(page).map((segment) => [segment.key, segment.text, segment.format])).toEqual([
			['b:t.contentDoc/d:0', 'Bonjour <1>à tous</1>', 'marked'],
			['b:t.contentDoc/d:1', 'Suite', 'marked']
		]);
		const translated = translateBlocks(page, lookupOf({ 'b:t.contentDoc/d:0': ['Hello <1>everyone</1>', 'Bonjour <1>à tous</1>'] }));
		expect(translated[0].props.contentDoc).toEqual({
			type: 'doc',
			content: [
				{ type: 'paragraph', content: [{ type: 'text', text: 'Hello ' }, { type: 'text', text: 'everyone', marks: [{ type: 'bold' }] }] },
				{ type: 'paragraph', content: [{ type: 'text', text: 'Suite' }] }
			]
		});
		expect(translated[0].props.content).toBe('Hello everyone\n\nSuite');
		expect(page[0].props.content).toBe('Bonjour à tous\n\nSuite');
	});

	it('traduit un paragraphe sans document par son texte brut', () => {
		const page = [block('t', 'Text', { content: 'Bonjour', contentDoc: null })];
		expect(blockSegments(page).map((segment) => segment.key)).toEqual(['b:t.content']);
	});

	it('traduit menus et champs simples', () => {
		const menu = [{ id: 'a', label: 'Accueil', url: '/', children: [{ id: 'b', label: 'Contact', url: '/contact' }] }];
		expect(menuSegments(menu).map((segment) => segment.key)).toEqual(['m:a.label', 'm:b.label']);
		expect(translateMenu(menu, lookupOf({ 'm:b.label': ['Get in touch', 'Contact'] }))[0].children?.[0]).toEqual({ id: 'b', label: 'Get in touch', url: '/contact' });
		expect(fieldSegments({ title: 'À propos', empty: '', count: 3, year: '2026' }).map((segment) => segment.key)).toEqual(['f:title']);
		expect(translateField('title', 'À propos', lookupOf({ 'f:title': ['About', 'À propos'] }))).toBe('About');
		expect(translateField('title', 'À propos', () => undefined)).toBe('À propos');
	});
});

describe('corps d’un article', () => {
	const doc: RichDoc = {
		type: 'doc',
		content: [
			{ type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Un vernissage' }] },
			{
				type: 'paragraph',
				content: [
					{ type: 'text', text: 'Venez ' },
					{ type: 'text', text: 'nombreux', marks: [{ type: 'bold' }] },
					{ type: 'text', text: ' ; le plan est ' },
					{ type: 'text', text: 'ici', marks: [{ type: 'link', attrs: { href: 'https://exemple.test/plan' } }] },
					{ type: 'hardBreak' },
					{ type: 'text', text: 'Entrée < 5 €.' }
				]
			},
			{ type: 'codeBlock', content: [{ type: 'text', text: 'const a = 1;' }] },
			{ type: 'bulletList', content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Samedi' }] }] }] },
			{ type: 'image', attrs: { src: '/r2/x/a.png', alt: 'Une toile bleue' } }
		]
	};
	const paragraph = 'Venez <1>nombreux</1> ; le plan est <2>ici</2><br/>Entrée &lt; 5 €.';

	it('remplace la mise en forme par des repères, laisse le code de côté', () => {
		expect(richSegments(doc).map((segment) => [segment.key, segment.text, segment.format])).toEqual([
			['d:0', 'Un vernissage', 'marked'],
			['d:1', paragraph, 'marked'],
			['d:3.0.0', 'Samedi', 'marked'],
			['d:4@alt', 'Une toile bleue', 'plain']
		]);
	});

	it('reconstruit le paragraphe traduit avec les marques d’origine', () => {
		const translated = translateRich(doc, lookupOf({
			'd:1': ['The map is <2>here</2>, come <1>in numbers</1><br/>Entry &lt; €5.', paragraph],
			'd:4@alt': ['A blue canvas', 'Une toile bleue']
		}));
		expect(translated.content[1].content).toEqual([
			{ type: 'text', text: 'The map is ' },
			{ type: 'text', text: 'here', marks: [{ type: 'link', attrs: { href: 'https://exemple.test/plan' } }] },
			{ type: 'text', text: ', come ' },
			{ type: 'text', text: 'in numbers', marks: [{ type: 'bold' }] },
			{ type: 'hardBreak' },
			{ type: 'text', text: 'Entry < €5.' }
		]);
		expect(translated.content[4].attrs?.alt).toBe('A blue canvas');
		expect(translated.content[0]).toEqual(doc.content[0]);
	});

	it('écarte une traduction aux repères faux ou porteuse de balises', () => {
		for (const bad of [
			'Come <1>in numbers</1>, the map is here<br/>Entry.',
			'Come <1>in <2>numbers</2></1><br/>Entry.',
			'Come <1>in numbers</1> <2>here</2> Entry.',
			'Come <1>in numbers</1> <2>here</2><br/><script>alert(1)</script>',
			'Come <3>in numbers</3> <2>here</2><br/>Entry.',
			'Come <1>in numbers</1> <2>here</2><br/>Entry <a href="x">x</a>'
		]) {
			expect(isValidMarked(paragraph, bad), bad).toBe(false);
			expect(translateRich(doc, lookupOf({ 'd:1': [bad, paragraph] })).content[1]).toEqual(doc.content[1]);
		}
		expect(isValidMarked(paragraph, 'A <2>b</2> c <1>d</1><br />e')).toBe(true);
	});

	it('ne reprend pas la traduction d’un paragraphe qui a changé', () => {
		const translated = translateRich(doc, lookupOf({ 'd:0': ['An opening', 'Un autre titre'] }));
		expect(translated.content[0]).toEqual(doc.content[0]);
	});
});

describe('adresses et textes fixes du site public', () => {
	it('reconnaît le préfixe de langue et le retire', () => {
		expect([...CONTENT_LANGS].sort()).toEqual(SITE_LANGUAGES.map((entry) => entry.id).sort());
		expect(contentLangOf('/en/contact')).toBe('en');
		expect(contentLangOf('/en')).toBe('en');
		expect(contentLangOf('/english')).toBeNull();
		expect(contentLangOf('/admin/en')).toBeNull();
		// Un préfixe devant l'administration, l'API ou un fichier n'est pas une langue.
		for (const path of ['/en/api/sites/x', '/en/app/sites/x', '/de/admin', '/fr/r2/a.png', '/en/_app/x.js', '/en/sites/demo', '/en/sitemap.xml', '/nl/login', '/en/lf-speed/jeton']) {
			expect(contentLangOf(path), path).toBeNull();
		}
		expect(stripLangPrefix('/en/blog/x')).toBe('/blog/x');
		expect(stripLangPrefix('/de')).toBe('/');
		expect(isLocalizablePath('/r2/site/a.png')).toBe(false);
		expect(isLocalizablePath('/sitemap.xml')).toBe(false);
		expect(isLocalizablePath('https://exemple.test')).toBe(false);
		expect(isLocalizablePath('/contact')).toBe(true);
	});

	it('a chaque texte fixe dans les 7 langues, variables comprises', () => {
		expect(publicText('de', 'rights')).toBe('Alle Rechte vorbehalten');
		expect(publicText('nl', 'seeArtwork', { title: 'Blauw' })).toBe('Bekijk het werk Blauw');
		expect(publicText('xx', 'rights')).toBe('Tous droits réservés');
	});
});
