import { describe, expect, it } from 'vitest';
import { sanitizeEmbedUrl } from './embed-url.js';

describe('sanitizeEmbedUrl', () => {
	it('allows trusted HTTPS embed providers', () => {
		expect(sanitizeEmbedUrl('https://www.openstreetmap.org/export/embed.html?bbox=2.3,48.8,2.4,48.9')).toContain(
			'openstreetmap.org'
		);
		expect(sanitizeEmbedUrl('https://www.google.com/maps/embed?pb=!1m18')).toContain('google.com');
		expect(sanitizeEmbedUrl('https://calendly.com/demo/30min')).toBe('https://calendly.com/demo/30min');
		expect(sanitizeEmbedUrl('https://cal.com/team/intro')).toBe('https://cal.com/team/intro');
	});

	it('rejects non-HTTPS, javascript:, and arbitrary hosts', () => {
		expect(sanitizeEmbedUrl('http://www.openstreetmap.org/export/embed.html')).toBe('');
		expect(sanitizeEmbedUrl('javascript:alert(1)')).toBe('');
		expect(sanitizeEmbedUrl('https://evil.example.com/phish')).toBe('');
		expect(sanitizeEmbedUrl('')).toBe('');
	});
});
