import { describe, expect, it } from 'vitest';
import { cmsPageFindings, cmsPageIssues } from './seo-cms-checks';

const PAGE = 'https://www.example.com/galerie';

describe('cmsPageFindings', () => {
	it('relève l’icône, l’image décorative qui porte un texte et la vidéo imposée', () => {
		const findings = cmsPageFindings(
			`<head><link rel="shortcut icon" href="/f.ico"></head><body>
			<img src="/a.webp" role="presentation" alt="Un décor"><img src="/b.webp" role="none" alt=""><img src="/c.webp" alt="Photo">
			<video autoplay><source src="/v.mp4"></video>
			<video src="/muette.mp4" autoplay muted></video><video src="/pilotee.mp4" autoplay controls></video><video src="/fixe.mp4"></video></body>`,
			PAGE
		);
		expect(findings).toEqual({
			hasIcon: true,
			decorativeWithAlt: ['https://www.example.com/a.webp'],
			uncontrolledAutoplay: ['https://www.example.com/v.mp4']
		});
	});

	it('page sans icône ni défaut', () => {
		expect(cmsPageFindings('<p>Bonjour</p>', PAGE)).toEqual({ hasIcon: false, decorativeWithAlt: [], uncontrolledAutoplay: [] });
	});
});

describe('cmsPageIssues', () => {
	it('données structurées absentes, éléments dédoublonnés et bornés', () => {
		const issues = cmsPageIssues(
			{ jsonLd: [] },
			{ hasIcon: false, decorativeWithAlt: ['/a', '/a', '/b'], uncontrolledAutoplay: Array.from({ length: 12 }, (_, index) => `/v${index}`) }
		);
		expect(issues).toEqual([
			{ rule: 'jsonld-absent', count: null, items: [] },
			{ rule: 'image-decorative-alt', count: 2, items: ['/a', '/b'] },
			{ rule: 'video-autoplay-uncontrolled', count: 12, items: Array.from({ length: 10 }, (_, index) => `/v${index}`) }
		]);
		expect(cmsPageIssues({ jsonLd: [{ valid: true, value: {} }] }, { hasIcon: true, decorativeWithAlt: [], uncontrolledAutoplay: [] })).toEqual([]);
	});
});
