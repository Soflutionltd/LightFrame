import { describe, expect, it } from 'vitest';
import type { Block } from '#lib/types/widget.js';
import { hasLanguageSwitcherBlock, injectLanguageSwitcherIntoHeader } from './header-language-switcher';

describe('header-language-switcher', () => {
	it('inserts LanguageSwitcher right after NavMenu in a FSE header', () => {
		const header: Block[] = [
			{
				id: 'bar',
				component: 'Container',
				props: {},
				styles: {},
				children: [
					{ id: 'logo', component: 'SiteLogo', props: {}, styles: {} },
					{ id: 'nav', component: 'NavMenu', props: {}, styles: {} }
				]
			}
		];
		expect(hasLanguageSwitcherBlock(header)).toBe(false);
		const result = injectLanguageSwitcherIntoHeader(header);
		expect(result.inserted).toBe(true);
		expect(hasLanguageSwitcherBlock(result.blocks)).toBe(true);
		expect(result.blocks[0].children?.map((b) => b.component)).toEqual(['SiteLogo', 'NavMenu', 'LanguageSwitcher']);
	});

	it('does not duplicate LanguageSwitcher if already present', () => {
		const header: Block[] = [
			{ id: 'lang1', component: 'LanguageSwitcher', props: {}, styles: {} }
		];
		const result = injectLanguageSwitcherIntoHeader(header);
		expect(result.inserted).toBe(false);
		expect(result.blocks).toHaveLength(1);
	});
});
