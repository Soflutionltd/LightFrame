/**
 * LIGHTFRAME — Lightweight read-only HTML checks (no browser).
 * Intended for MCP and preview helpers: heuristic signals, not a full accessibility audit.
 */

export type VisualAuditIssue = {
	code: 'empty_image' | 'missing_alt' | 'fixed_width_overflow' | 'low_contrast_hint';
	severity: 'warning' | 'info';
	message: string;
	snippet?: string;
};

export type VisualAuditReport = {
	issue_count: number;
	issues: VisualAuditIssue[];
};

const IMG_TAG = /<img\b[^>]*>/gi;
const STYLE_WIDTH = /width\s*:\s*(\d{3,})px/gi;

function attr(tag: string, name: string): string | null {
	const match = new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, 'i').exec(tag);
	return match ? (match[2] ?? match[3] ?? '') : null;
}

export function auditRenderedHtml(html: string): VisualAuditReport {
	const issues: VisualAuditIssue[] = [];

	for (const tag of html.match(IMG_TAG) ?? []) {
		const src = attr(tag, 'src')?.trim() ?? '';
		if (!src || src === '#' || src === 'about:blank') {
			issues.push({
				code: 'empty_image',
				severity: 'warning',
				message: 'Image with missing or empty src.',
				snippet: tag.slice(0, 120)
			});
			continue;
		}
		const alt = attr(tag, 'alt');
		if (alt === null) {
			issues.push({
				code: 'missing_alt',
				severity: 'info',
				message: 'Image without alt attribute (decorative images should use alt="").',
				snippet: tag.slice(0, 120)
			});
		}
	}

	for (const match of html.matchAll(STYLE_WIDTH)) {
		const px = Number(match[1]);
		if (px >= 480) {
			issues.push({
				code: 'fixed_width_overflow',
				severity: 'warning',
				message: `Inline width ${px}px may overflow narrow viewports (~375px).`,
				snippet: match[0]
			});
		}
	}

	if (/class="hero[^"]*"[^>]*style="[^"]*background-image/i.test(html) && /class="hero-overlay"[^>]*style="[^"]*rgba\([^)]*,\s*0\.([0-2])\)/i.test(html)) {
		issues.push({
			code: 'low_contrast_hint',
			severity: 'info',
			message: 'Hero overlay opacity below 0.3: text on a photo background may be hard to read on mobile.'
		});
	}

	return { issue_count: issues.length, issues };
}