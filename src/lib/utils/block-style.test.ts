import { describe, expect, it } from 'vitest';
import { blockStyle } from './block-style';

describe('style d’un bloc', () => {
	it('convertit le camelCase et garde le reste', () => {
		expect(blockStyle({ maxWidth: '1200px', 'font-size': '15px', '--blog-cols': '3', padding: '0' })).toBe(
			'max-width: 1200px; font-size: 15px; --blog-cols: 3; padding: 0'
		);
		expect(blockStyle({ WebkitLineClamp: '2' })).toBe('-webkit-line-clamp: 2');
		expect(blockStyle(undefined)).toBe('');
	});
});
