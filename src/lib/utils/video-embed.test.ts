import { describe, expect, it } from 'vitest';
import { parseVideoUrl } from './video-embed.js';

describe('parseVideoUrl', () => {
	it('parses standard, short and embed YouTube URLs into privacy-enhanced embeds', () => {
		const watch = parseVideoUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ');
		expect(watch).toEqual({
			kind: 'youtube',
			id: 'dQw4w9WgXcQ',
			embedUrl: 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?autoplay=1&rel=0',
			posterUrl: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg'
		});
		expect(parseVideoUrl('https://youtu.be/dQw4w9WgXcQ')?.kind).toBe('youtube');
		expect(parseVideoUrl('https://www.youtube.com/embed/dQw4w9WgXcQ')?.kind).toBe('youtube');
	});

	it('parses Vimeo URLs with dnt=1', () => {
		expect(parseVideoUrl('https://vimeo.com/123456789')).toEqual({
			kind: 'vimeo',
			id: '123456789',
			embedUrl: 'https://player.vimeo.com/video/123456789?autoplay=1&dnt=1',
			posterUrl: ''
		});
	});

	it('allows local and https direct video files and rejects javascript/invalid URLs', () => {
		expect(parseVideoUrl('/r2/atelier.mp4')).toEqual({ kind: 'direct', src: '/r2/atelier.mp4' });
		expect(parseVideoUrl('javascript:alert(1)')).toBeNull();
		expect(parseVideoUrl('https://example.com/page')).toBeNull();
		expect(parseVideoUrl('')).toBeNull();
	});
});
