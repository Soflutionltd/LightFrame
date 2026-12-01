import { describe, expect, it } from 'vitest';
import { externalHosts, unsafeBlockValue } from './block-safety.js';

const button = (link: unknown) => [{ id: 'b', component: 'Section', props: {}, styles: {}, children: [{ id: 'c', component: 'Button', props: { link }, styles: {} }] }];

describe('unsafeBlockValue', () => {
	it('laisse passer les chemins du site et les adresses https', () => {
		expect(unsafeBlockValue(button('/contact'))).toBeNull();
		expect(unsafeBlockValue(button('https://exemple.org/page'))).toBeNull();
		expect(unsafeBlockValue(button('mailto:bonjour@exemple.org'))).toBeNull();
		expect(unsafeBlockValue([{ id: 'i', component: 'Image', props: { src: 'data:image/png;base64,AAAA' }, styles: {} }])).toBeNull();
		expect(unsafeBlockValue([{ id: 't', component: 'Text', props: { text: 'JavaScript est un langage , rien à craindre.' }, styles: {} }])).toBeNull();
	});

	it('refuse un lien qui exécute du code, où qu’il soit dans l’arbre', () => {
		expect(unsafeBlockValue(button('javascript:alert(1)'))).not.toBeNull();
		expect(unsafeBlockValue(button('  JavaScript:alert(1)'))).not.toBeNull();
		expect(unsafeBlockValue(button('\tjavascript:alert(1)'))).not.toBeNull();
		expect(unsafeBlockValue(button('vbscript:msgbox(1)'))).not.toBeNull();
		expect(unsafeBlockValue(button('data:text/html,<script>alert(1)</script>'))).not.toBeNull();
		expect(unsafeBlockValue(button({ desktop: ['javascript:alert(1)'] }))).not.toBeNull();
	});
});

describe('externalHosts', () => {
	it('liste une fois chaque site vers lequel le brouillon renvoie', () => {
		const blocks = [...button('https://exemple.org/a'), ...button('https://exemple.org/b'), ...button('http://autre.example/'), ...button('/contact')];
		expect(externalHosts(blocks)).toEqual(['autre.example', 'exemple.org']);
	});
});
