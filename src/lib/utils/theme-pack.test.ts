import { describe, expect, it } from 'vitest';
import { buildThemePack, parseThemePack } from './theme-pack.js';
import type { TemplatePart } from '#lib/types/index.js';

describe('theme-pack export / import', () => {
	it('builds and parses a portable JSON theme pack and sanitizes customCss', () => {
		const part: TemplatePart = {
			id: 'tp1',
			site_id: 's1',
			area: 'header',
			title: 'Header',
			content: { blocks: [{ id: 'b1', component: 'SiteLogo', props: {}, styles: {} }] },
			published_content: null,
			status: 'draft',
			created_at: '2026-12-09T00:00:00Z',
			updated_at: '2026-12-09T00:00:00Z'
		};
		const pack = buildThemePack(
			{
				colors: { background: '#ffffff', text: '#000000' },
				customCss: 'body { color: #000; } </style><script>alert(1)</script>'
			},
			[part]
		);
		expect(pack.format).toBe('lightframe-theme');
		expect(pack.global_styles.customCss).toBe('body { color: #000; } alert(1)');
		expect(pack.template_parts.header?.content.blocks).toHaveLength(1);

		const roundTrip = parseThemePack(JSON.parse(JSON.stringify(pack)));
		expect(roundTrip.global_styles.colors?.background).toBe('#ffffff');
		expect(roundTrip.template_parts.header?.title).toBe('Header');
	});

	it('rejects invalid theme pack formats', () => {
		expect(() => parseThemePack(null)).toThrow('invalid_theme_pack');
		expect(() => parseThemePack({ format: 'other', version: 1 })).toThrow('unsupported_theme_pack');
		expect(() => parseThemePack({ format: 'lightframe-theme', version: 1 })).toThrow('invalid_global_styles');
	});
});
