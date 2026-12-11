/**
 * LIGHTFRAME — Export / Import de pack de thème JSON portable.
 * Regroupe les design tokens (`global_styles`) et les zones globales (`template_parts`)
 * pour transférer un design complet entre sites et hébergeurs (Cloudflare, VPS, Vercel).
 */
import {
	TEMPLATE_PART_AREAS,
	type GlobalStyles,
	type PageContent,
	type TemplatePart,
	type TemplatePartArea
} from '#lib/types/index.js';
import { sanitizeCustomCss } from './custom-css.js';

export interface ThemePackPart {
	title: string;
	content: PageContent;
}

export interface ThemePack {
	format: 'lightframe-theme';
	version: 1;
	exportedAt: string;
	global_styles: GlobalStyles;
	template_parts: Partial<Record<TemplatePartArea, ThemePackPart>>;
}

export function buildThemePack(
	globalStyles: GlobalStyles,
	parts: readonly TemplatePart[]
): ThemePack {
	const exportedParts: Partial<Record<TemplatePartArea, ThemePackPart>> = {};
	for (const part of parts) {
		if (!TEMPLATE_PART_AREAS.includes(part.area)) continue;
		exportedParts[part.area] = {
			title: part.title || part.area,
			content: part.content ?? { blocks: [] }
		};
	}
	const cleanStyles: GlobalStyles = { ...globalStyles };
	if (cleanStyles.customCss !== undefined) {
		const sanitized = sanitizeCustomCss(cleanStyles.customCss);
		if (sanitized) cleanStyles.customCss = sanitized;
		else delete cleanStyles.customCss;
	}
	return {
		format: 'lightframe-theme',
		version: 1,
		exportedAt: new Date().toISOString(),
		global_styles: cleanStyles,
		template_parts: exportedParts
	};
}

export function parseThemePack(raw: unknown): ThemePack {
	if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
		throw new Error('invalid_theme_pack');
	}
	const data = raw as Record<string, unknown>;
	if (data.format !== 'lightframe-theme' || data.version !== 1) {
		throw new Error('unsupported_theme_pack');
	}
	if (!data.global_styles || typeof data.global_styles !== 'object' || Array.isArray(data.global_styles)) {
		throw new Error('invalid_global_styles');
	}
	const styles = { ...(data.global_styles as GlobalStyles) };
	if (styles.customCss !== undefined) {
		const sanitized = sanitizeCustomCss(styles.customCss);
		if (sanitized) styles.customCss = sanitized;
		else delete styles.customCss;
	}

	const parts: Partial<Record<TemplatePartArea, ThemePackPart>> = {};
	if (data.template_parts && typeof data.template_parts === 'object' && !Array.isArray(data.template_parts)) {
		const rawParts = data.template_parts as Record<string, unknown>;
		for (const area of TEMPLATE_PART_AREAS) {
			const entry = rawParts[area];
			if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
			const obj = entry as Record<string, unknown>;
			const content = obj.content as { blocks?: unknown } | undefined;
			if (!content || !Array.isArray(content.blocks)) continue;
			parts[area] = {
				title: typeof obj.title === 'string' && obj.title.trim() ? obj.title.trim().slice(0, 120) : area,
				content: { blocks: content.blocks as PageContent['blocks'] }
			};
		}
	}

	return {
		format: 'lightframe-theme',
		version: 1,
		exportedAt: typeof data.exportedAt === 'string' ? data.exportedAt : new Date().toISOString(),
		global_styles: styles,
		template_parts: parts
	};
}
