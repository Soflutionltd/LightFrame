// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import { initSite, revealTargets } from './runtime.js';

afterEach(() => {
	document.body.innerHTML = '';
	document.documentElement.style.overflow = '';
});

describe('revealTargets', () => {
	it('ignore les widgets qui s’animent seuls et les éléments déjà contenus dans une cible', () => {
		document.body.innerHTML = `
			<main>
				<h2 id="a">Titre</h2>
				<figure id="b"><p id="dans-figure">Légende</p></figure>
				<section data-lf-motion="self"><p id="autonome">Compteur</p></section>
			</main>`;
		const ids = revealTargets(document.querySelector('main') as HTMLElement).map((el) => el.id);
		expect(ids).toEqual(['a', 'b']);
	});
});

describe('initSite', () => {
	const HEADER = `
		<header data-lf-header>
			<button data-lf-burger data-lf-open="Ouvrir le menu" data-lf-close="Fermer le menu" aria-expanded="false" aria-label="Ouvrir le menu"></button>
		</header>
		<div data-lf-mobile-nav hidden></div>`;

	it('ouvre et ferme le menu mobile, puis remet tout en place au nettoyage', () => {
		document.body.innerHTML = HEADER;
		const burger = document.querySelector('[data-lf-burger]') as HTMLButtonElement;
		const overlay = document.querySelector('[data-lf-mobile-nav]') as HTMLElement;
		const cleanup = initSite(document);

		burger.click();
		expect(overlay.hidden).toBe(false);
		expect(burger.getAttribute('aria-expanded')).toBe('true');
		expect(burger.getAttribute('aria-label')).toBe('Fermer le menu');
		expect(document.documentElement.style.overflow).toBe('hidden');

		window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
		expect(overlay.hidden).toBe(true);
		expect(burger.getAttribute('aria-label')).toBe('Ouvrir le menu');

		burger.click();
		cleanup();
		expect(overlay.hidden).toBe(true);
		expect(document.documentElement.style.overflow).toBe('');

		burger.click();
		expect(overlay.hidden).toBe(true);
	});

	it('lève le masquage des contenus quand la page est prête', () => {
		document.body.innerHTML = '<main class="lf-motion-pending" data-lf-reveal><h2>Titre</h2></main>';
		initSite(document);
		expect(document.querySelector('main')?.classList.contains('lf-motion-pending')).toBe(false);
	});
});
