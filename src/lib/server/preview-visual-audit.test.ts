import { describe, expect, it } from 'vitest';
import { auditRenderedHtml } from './preview-visual-audit';

describe('auditRenderedHtml', () => {
	it('flags empty image src and wide inline widths', () => {
		const html = '<img src="" alt="x"><div style="width: 600px;">';
		const report = auditRenderedHtml(html);
		expect(report.issues.some((issue) => issue.code === 'empty_image')).toBe(true);
		expect(report.issues.some((issue) => issue.code === 'fixed_width_overflow')).toBe(true);
	});
});