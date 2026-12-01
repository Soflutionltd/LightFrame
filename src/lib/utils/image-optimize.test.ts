import { describe, expect, it } from 'vitest';
import { fitWithin, optimizeImage, renamed } from './image-optimize';

describe('optimisation des images', () => {
	it('réduit au plus grand côté sans agrandir', () => {
		expect(fitWithin(6000, 4000)).toEqual({ width: 2560, height: 1707 });
		expect(fitWithin(3000, 6000)).toEqual({ width: 1280, height: 2560 });
		expect(fitWithin(800, 600)).toEqual({ width: 800, height: 600 });
	});

	it('change l’extension selon le format obtenu', () => {
		expect(renamed('Vernissage 2026.JPG', 'image/webp')).toBe('Vernissage 2026.webp');
		expect(renamed('affiche.final.png', 'image/avif')).toBe('affiche.final.avif');
		expect(renamed('.png', 'image/webp')).toBe('image.webp');
	});

	it('laisse passer tel quel ce qu’il ne sait pas convertir', async () => {
		const gif = new File([new Uint8Array([71, 73, 70])], 'anim.gif', { type: 'image/gif' });
		expect(await optimizeImage(gif)).toEqual({ file: gif, converted: null });
		// Hors navigateur (pas de createImageBitmap) : le fichier d'origine part.
		const jpeg = new File([new Uint8Array([255, 216, 255])], 'photo.jpg', { type: 'image/jpeg' });
		expect((await optimizeImage(jpeg)).file).toBe(jpeg);
	});
});
