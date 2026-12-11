import { describe, expect, it, vi } from 'vitest';
import {
	buildClonePagePrompt,
	buildScannedPageList,
	generateClonedPageBlocksWithCloudAi,
	mapLookToGlobalStyles,
	normalizeCloneUrl,
	parseAndSanitizeClonedBlocks,
	rewriteMenuLinks,
	slugFromPath
} from './site-clone.js';
import type { PageOutline } from './site-reader.js';

const SAMPLE_OUTLINE: PageOutline = {
	url: 'https://example.com/a-propos',
	title: 'À propos',
	description: 'Présentation de notre studio.',
	lang: 'fr',
	shareImage: 'https://example.com/og.jpg',
	logo: '',
	menu: [],
	footerLinks: [],
	footerText: [],
	content: [
		{ kind: 'heading', level: 1, text: 'Notre histoire' },
		{ kind: 'text', text: 'Nous concevons des sites rapides et simples.' },
		{ kind: 'image', url: 'https://example.com/studio.jpg', alt: 'Le studio' },
		{ kind: 'button', text: 'Nous contacter', url: 'https://example.com/contact' }
	],
	links: [],
	truncated: false
};

describe('normalizeCloneUrl', () => {
	it('adds https:// when missing and strips hashes', () => {
		expect(normalizeCloneUrl('example.com/about#team')).toBe('https://example.com/about');
		expect(normalizeCloneUrl('http://example.com/')).toBe('https://example.com/');
	});

	it('rejects non-standard ports and invalid inputs', () => {
		expect(() => normalizeCloneUrl('')).toThrow(TypeError);
		expect(() => normalizeCloneUrl('https://example.com:8443/')).toThrow(TypeError);
		expect(() => normalizeCloneUrl('javascript:alert(1)')).toThrow(TypeError);
	});
});

describe('slugFromPath', () => {
	it('converts source paths into clean LightFrame slugs', () => {
		expect(slugFromPath('/')).toBe('');
		expect(slugFromPath('/index.html')).toBe('');
		expect(slugFromPath('/À-propos/')).toBe('a-propos');
		expect(slugFromPath('/services/création-web.php')).toBe('services-creation-web');
	});
});

describe('buildScannedPageList', () => {
	it('places the homepage first and deduplicates colliding slugs', () => {
		const list = buildScannedPageList(
			[
				'https://example.com/contact',
				'https://example.com/',
				'https://example.com/contact.html',
				'https://example.com/tarifs'
			],
			'https://example.com/',
			10
		);
		expect(list[0]).toMatchObject({ url: 'https://example.com/', slug: '', isHomepage: true });
		expect(list.map((p) => p.slug)).toEqual(['', 'contact', 'contact-2', 'tarifs']);
	});
});

describe('parseAndSanitizeClonedBlocks', () => {
	it('rewrites source image URLs, strips unsafe links and drops unknown components', () => {
		const imageMap = { 'https://example.com/studio.jpg': '/api/media/s1/studio.webp' };
		const raw = JSON.stringify({
			title: 'À propos',
			description: 'Studio web',
			blocks: [
				{ component: 'Heading', props: { text: 'Notre histoire', level: 'h1' }, styles: {} },
				{ component: 'Image', props: { src: 'https://example.com/studio.jpg', alt: 'Le studio' }, styles: {} },
				{ component: 'Button', props: { text: 'Malveillant', link: 'javascript:alert(1)' }, styles: {} },
				{ component: 'FakeWidget', props: {}, styles: {} }
			]
		});

		const result = parseAndSanitizeClonedBlocks(raw, SAMPLE_OUTLINE, imageMap, []);
		expect(result.fallbackUsed).toBe(false);
		expect(result.blocks).toHaveLength(2);
		expect(result.blocks[0].component).toBe('Heading');
		expect(result.blocks[1].component).toBe('Image');
		expect(result.blocks[1].props.src).toBe('/api/media/s1/studio.webp');
	});

	it('falls back deterministically when the AI output is invalid JSON', () => {
		const imageMap = { 'https://example.com/studio.jpg': '/api/media/s1/studio.webp' };
		const result = parseAndSanitizeClonedBlocks('not json at all', SAMPLE_OUTLINE, imageMap, []);
		expect(result.fallbackUsed).toBe(true);
		expect(result.blocks.length).toBeGreaterThanOrEqual(3);
		expect(result.blocks.some((block) => block.component === 'Image' && block.props.src === '/api/media/s1/studio.webp')).toBe(true);
	});
});

describe('mapLookToGlobalStyles', () => {
	it('maps extracted colors, closest serif/sans fonts and border radius', () => {
		const next = mapLookToGlobalStyles(
			{},
			{
				colors: { background: '#faf9f7', text: '#1b1b1b', accent: '#2563eb' },
				palette: ['#2563eb'],
				fonts: {
					heading: { family: 'Cormorant Garamond', kind: 'serif' },
					body: { family: 'Inter', kind: 'sans-serif' }
				},
				borderRadius: '10px'
			}
		);
		expect(next.colors?.background).toBe('#faf9f7');
		expect(next.colors?.text).toBe('#1b1b1b');
		expect(next.colors?.primary).toBe('#2563eb');
		expect(next.fonts?.heading).toContain('Instrument Serif');
		expect(next.fonts?.body).toContain('Inter');
		expect(next.borderRadius).toBe('10px');
	});
});

describe('rewriteMenuLinks', () => {
	it('maps same-site links to internal slugs and strips unsafe URLs', () => {
		const links = rewriteMenuLinks(
			[
				{ text: 'Accueil', url: 'https://example.com/' },
				{ text: 'À propos', url: 'https://example.com/a-propos/' },
				{ text: 'Lien externe', url: 'https://autresite.org' },
				{ text: 'XSS', url: 'javascript:alert(1)' }
			],
			'https://example.com/',
			{ '/': '', '/a-propos': 'a-propos' }
		);
		expect(links).toEqual([
			{ label: 'Accueil', url: '/' },
			{ label: 'À propos', url: '/a-propos' },
			{ label: 'Lien externe', url: 'https://autresite.org' }
		]);
	});
});

describe('generateClonedPageBlocksWithCloudAi', () => {
	it('calls OpenRouter and parses the generated JSON blocks', async () => {
		const prompt = buildClonePagePrompt({
			outline: SAMPLE_OUTLINE,
			imageMap: {},
			extensions: [],
			siteLanguage: 'fr',
			siteTitle: 'Studio',
			isHomepage: false
		});

		const mockFetch = vi.fn<typeof fetch>().mockResolvedValue(
			new Response(
				JSON.stringify({
					choices: [
						{
							message: {
								content: JSON.stringify({
									title: 'À propos',
									description: 'Studio',
									blocks: [{ component: 'Heading', props: { text: 'Notre histoire', level: 'h1' }, styles: {} }]
								})
							}
						}
					],
					usage: { prompt_tokens: 420, completion_tokens: 110 }
				}),
				{ status: 200, headers: { 'content-type': 'application/json' } }
			)
		);

		const result = await generateClonedPageBlocksWithCloudAi(
			{ provider: 'openrouter', model: 'google/gemini-2.5-flash', apiKey: 'sk-or-test' },
			prompt,
			SAMPLE_OUTLINE,
			{},
			[],
			mockFetch
		);

		expect(mockFetch).toHaveBeenCalledTimes(1);
		expect(result.fallbackUsed).toBe(false);
		expect(result.blocks).toHaveLength(1);
		expect(result.inputTokens).toBe(420);
		expect(result.outputTokens).toBe(110);
	});
});
