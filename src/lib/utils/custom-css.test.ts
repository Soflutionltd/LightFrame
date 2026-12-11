import { describe, expect, it } from 'vitest';
import { CUSTOM_CSS_MAX_BYTES, sanitizeCustomCss } from './custom-css.js';

describe('sanitizeCustomCss', () => {
	it('returns empty string for non-string or blank values', () => {
		expect(sanitizeCustomCss(undefined)).toBe('');
		expect(sanitizeCustomCss(null)).toBe('');
		expect(sanitizeCustomCss('   ')).toBe('');
	});

	it('preserves standard CSS rules, media queries and custom properties', () => {
		const css = `
			:root { --lf-accent: #000; }
			.lf-nav-menu a { letter-spacing: 0.08em; }
			@media (max-width: 768px) { .lf-side-rail { display: none; } }
		`;
		expect(sanitizeCustomCss(css)).toContain('--lf-accent: #000');
		expect(sanitizeCustomCss(css)).toContain('@media (max-width: 768px)');
	});

	it('strips style breakouts, @import and script vectors', () => {
		const nasty = `
			@import url("https://evil.test/x.css");
			body { color: black; width: expression(alert(1)); }
			</style><script>alert(1)</script>
		`;
		const clean = sanitizeCustomCss(nasty);
		expect(clean.toLowerCase()).not.toContain('@import');
		expect(clean.toLowerCase()).not.toContain('</style');
		expect(clean.toLowerCase()).not.toContain('<script');
		expect(clean.toLowerCase()).not.toContain('expression(');
		expect(clean).toContain('color: black');
	});

	it('allows site-relative urls and blocks external or javascript urls', () => {
		const css = `
			.a { background: url('/r2/bg.webp'); }
			.b { background: url("https://tracker.example/pixel.png"); }
			.c { background: url(//evil.example/a.png); }
			.d { mask: url(#clip); }
		`;
		const clean = sanitizeCustomCss(css);
		expect(clean).toContain("url('/r2/bg.webp')");
		expect(clean).toContain('url(#clip)');
		expect(clean).not.toContain('tracker.example');
		expect(clean).not.toContain('evil.example');
	});

	it('truncates oversized stylesheets to CUSTOM_CSS_MAX_BYTES', () => {
		const huge = 'a{color:red}'.repeat(5000);
		expect(sanitizeCustomCss(huge).length).toBeLessThanOrEqual(CUSTOM_CSS_MAX_BYTES);
	});
});
