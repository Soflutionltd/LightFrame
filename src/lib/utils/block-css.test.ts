import { describe, expect, it } from 'vitest';
import type { Block } from '#lib/types/index.js';
import { compileBlocksCss } from './block-css.js';

describe('compileBlocksCss', () => {
	it('returns empty string when blocks only use basic desktop styles', () => {
		const blocks: Block[] = [
			{ id: 'b1', component: 'Text', props: { content: 'Hello' }, styles: { padding: '24px' } }
		];
		expect(compileBlocksCss([blocks])).toBe('');
	});

	it('compiles hoverStyles, device visibility and responsive tablet/mobile overrides recursively', () => {
		const blocks: Block[] = [
			{
				id: 'sec-1',
				component: 'Section',
				props: {},
				styles: {},
				visibility: { mobile: false },
				children: [
					{
						id: 'card-1',
						component: 'Container',
						props: {},
						styles: {},
						hoverStyles: { transform: 'translateY(-4px)', boxShadow: '0 12px 24px rgba(0,0,0,0.12)' },
						responsive: {
							tablet: { styles: { padding: '24px' } },
							mobile: { styles: { padding: '16px', fontSize: '14px' } }
						}
					}
				]
			}
		];

		const css = compileBlocksCss([blocks]);
		expect(css).toContain('[data-lf-block="card-1"]>:first-child{transition:all 180ms ease}');
		expect(css).toContain(
			'[data-lf-block="card-1"]:hover>:first-child{transform:translateY(-4px) !important;box-shadow:0 12px 24px rgba(0,0,0,0.12) !important}'
		);
		expect(css).toContain('@media (max-width:1024px){[data-lf-block="card-1"]>:first-child{padding:24px !important}}');
		expect(css).toContain(
			'@media (max-width:640px){[data-lf-block="sec-1"]{display:none !important}[data-lf-block="card-1"]>:first-child{padding:16px !important;font-size:14px !important}}'
		);
	});

	it('rejects unsafe block ids and css injection payloads', () => {
		const blocks: Block[] = [
			{
				id: 'bad"</style><script>',
				component: 'Text',
				props: {},
				styles: {},
				hoverStyles: { color: 'red' }
			},
			{
				id: 'safe-1',
				component: 'Text',
				props: {},
				styles: {},
				hoverStyles: {
					color: 'blue</style><script>alert(1)</script>',
					backgroundColor: '#111111'
				}
			}
		];
		const css = compileBlocksCss([blocks]);
		expect(css).not.toContain('script');
		expect(css).toContain('background-color:#111111 !important');
	});

	it('compiles scroll-reveal animations with prefers-reduced-motion fallback', () => {
		const blocks: Block[] = [
			{
				id: 'hero-1',
				component: 'Hero',
				props: {},
				styles: {},
				animation: { type: 'slide-up', durationMs: 700, delayMs: 120 }
			}
		];
		const css = compileBlocksCss([blocks]);
		expect(css).toContain('[data-lf-anim="slide-up"]{transform:translateY(24px)}');
		expect(css).toContain('prefers-reduced-motion:reduce');
		expect(css).toContain('[data-lf-block="hero-1"]{--lf-anim-dur:700ms;--lf-anim-delay:120ms}');
	});
});
