import { describe, expect, it } from 'vitest';
import { ENGINE_BOUNDARY_RULE, INSTRUCTIONS } from './server';
import { settingsVersion } from './shared';
import { MCP_APP_MIME_TYPE, PAGE_PREVIEW_RESOURCE_URI, PAGE_PREVIEW_TOOL_META, pagePreviewAppHtml, pagePreviewResourceMeta } from './ui-preview';

describe('MCP App page preview, frontière moteur et versionnage des réglages', () => {
	it('impose dans les instructions MCP le refus immédiat de toute modification du moteur LightFrame', () => {
		expect(INSTRUCTIONS).toContain(ENGINE_BOUNDARY_RULE);
		expect(ENGINE_BOUNDARY_RULE).toContain('REFUSE IMMEDIATELY');
		expect(ENGINE_BOUNDARY_RULE).toContain('LightFrame core engine');
		expect(ENGINE_BOUNDARY_RULE).toContain('extensions and collections are 100% allowed');
	});
	it('déclare une ressource MCP App valide et déclare frameDomains uniquement pour les origines HTTP(S)', () => {
		expect(PAGE_PREVIEW_RESOURCE_URI).toBe('ui://lightframe/page-preview');
		expect(MCP_APP_MIME_TYPE).toBe('text/html;profile=mcp-app');
		expect(PAGE_PREVIEW_TOOL_META).toEqual({ ui: { resourceUri: 'ui://lightframe/page-preview' } });

		expect(pagePreviewResourceMeta('https://ideekdo.com')).toEqual({
			ui: { csp: { frameDomains: ['https://ideekdo.com'] } }
		});
		expect(pagePreviewResourceMeta('javascript:alert(1)')).toEqual({
			ui: { csp: {} }
		});
	});

	it('produit une page HTML autonome MCP Apps avec plein cadre PreviewShell en direct et repli captures', () => {
		const html = pagePreviewAppHtml('https://ideekdo.com');
		expect(html).toContain('ui/initialize');
		expect(html).toContain('2026-01-26');
		expect(html).toContain('ui/notifications/tool-result');
		expect(html).toContain('ui/open-link');
		expect(html).toContain('page_preview');
		expect(html).toContain('live-full');
		expect(html).toContain("Ouvrir l'aperçu en direct");
		const match = html.match(/<script>([\s\S]*?)<\/script>/);
		expect(match?.[1]).toBeTruthy();
		expect(() => new Function(match![1])).not.toThrow();
	});

	it('calcule une empreinte stable et sensible aux moindres changements pour menus et styles', () => {
		const v1 = settingsVersion([{ label: 'Accueil', url: '/' }]);
		const v2 = settingsVersion([{ label: 'Accueil', url: '/' }]);
		const v3 = settingsVersion([{ label: 'Contact', url: '/contact' }]);
		expect(v1).toBe(v2);
		expect(v1).not.toBe(v3);
		expect(v1).toMatch(/^[0-9a-f]{16}$/);
	});
});
