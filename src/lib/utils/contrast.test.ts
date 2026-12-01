import { describe, expect, it } from 'vitest';
import { readableOn } from './contrast.js';

describe('readableOn', () => {
	it('met du texte clair sur un fond sombre et du texte sombre sur un fond clair', () => {
		expect(readableOn('#123456')).toBe('#ffffff');
		expect(readableOn('#4f46e5')).toBe('#ffffff');
		expect(readableOn('#000')).toBe('#ffffff');
		expect(readableOn('#f5e663')).toBe('#111827');
		expect(readableOn('#ffffff')).toBe('#111827');
		expect(readableOn('#F2EFE9cc')).toBe('#111827');
	});

	it('ne décide rien pour une couleur qu’il ne sait pas lire', () => {
		expect(readableOn('rgb(10, 20, 30)')).toBeUndefined();
		expect(readableOn('oklch(0.7 0.1 200)')).toBeUndefined();
		expect(readableOn(undefined)).toBeUndefined();
		expect(readableOn('')).toBeUndefined();
	});
});
