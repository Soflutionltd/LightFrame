import { describe, expect, it } from 'vitest';
import { blocksAreStaticSafe } from './static-render.js';
import { instantiatePattern, SECTION_PATTERNS } from './section-patterns.js';

describe('section-patterns', () => {
	it('instantiates every pattern with fresh unique ids and 100% static-safe components', () => {
		expect(SECTION_PATTERNS.length).toBeGreaterThanOrEqual(8);
		for (const pattern of SECTION_PATTERNS) {
			const first = instantiatePattern(pattern.id);
			const second = instantiatePattern(pattern.id);
			expect(first).not.toBeNull();
			expect(second).not.toBeNull();
			expect(first!.id).not.toBe(second!.id);
			expect(blocksAreStaticSafe([first!])).toBe(true);
		}
	});

	it('returns null for an unknown pattern id', () => {
		expect(instantiatePattern('unknown-pattern')).toBeNull();
	});
});
