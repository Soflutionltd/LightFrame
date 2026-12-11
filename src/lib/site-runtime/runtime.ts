/**
 * LIGHTFRAME — Comportements du site publié, sans framework ni bibliothèque d'animation.
 *
 * Un seul code pour les deux rendus :
 *   - pages servies sans hydratation (visiteurs) : ce fichier est intégré à la page (`inline.ts`) ;
 *   - pages hydratées (aperçu du constructeur, membre du site, formulaires) : `SitePage.svelte`
 *     appelle `initSite` après le rendu.
 * Ce que l'on voit en aperçu est donc ce que voit le visiteur.
 *
 * Tout passe par des attributs `data-lf-*` posés par les composants ; rien n'est animé quand le
 * visiteur a demandé à réduire les animations.
 */

export const REVEAL_SELECTOR = 'h1, h2, h3, h4, p, figure, blockquote, form, .lf-reveal';
const SELF_ANIMATED = '[data-lf-motion="self"]';
const REDUCED_MOTION = '(prefers-reduced-motion: reduce)';

type Cleanup = () => void;
type Root = Document | HTMLElement;

/** Écouteur retiré au nettoyage. */
function listen<T extends EventTarget>(
	cleanups: Cleanup[],
	target: T,
	type: string,
	handler: (event: Event) => void,
	options?: AddEventListenerOptions
): void {
	target.addEventListener(type, handler, options);
	cleanups.push(() => target.removeEventListener(type, handler, options));
}

/** `power3.out` : départ vif, arrivée douce. */
const easeOut = (t: number) => 1 - (1 - t) ** 3;

/** Cibles à faire apparaître : hors widgets autonomes, et jamais un élément déjà contenu dans une cible. */
export function revealTargets(root: HTMLElement): HTMLElement[] {
	return Array.from(root.querySelectorAll<HTMLElement>(REVEAL_SELECTOR)).filter((el) => {
		if (el.closest(SELF_ANIMATED)) return false;
		const outer = el.parentElement?.closest(REVEAL_SELECTOR);
		return !(outer && root.contains(outer));
	});
}

/** En-tête : fond dépoli dès que la page défile, menu plein écran sous 900 px. */
function initHeader(root: Root, cleanups: Cleanup[]): void {
	const header = root.querySelector<HTMLElement>('[data-lf-header]');
	if (!header) return;
	const burger = header.querySelector<HTMLButtonElement>('[data-lf-burger]');
	const overlay = root.querySelector<HTMLElement>('[data-lf-mobile-nav]');
	let open = false;

	const paint = () => header.classList.toggle('is-scrolled', open || scrollY > 12);
	listen(cleanups, window, 'scroll', paint, { passive: true });
	paint();
	cleanups.push(() => header.classList.remove('is-scrolled'));
	if (!burger || !overlay) return;

	const setOpen = (next: boolean) => {
		open = next;
		overlay.hidden = !open;
		burger.classList.toggle('is-open', open);
		burger.setAttribute('aria-expanded', String(open));
		burger.setAttribute('aria-label', (open ? burger.dataset.lfClose : burger.dataset.lfOpen) ?? '');
		document.documentElement.style.overflow = open ? 'hidden' : '';
		paint();
	};
	const wide = matchMedia('(min-width: 900px)');
	listen(cleanups, burger, 'click', () => setOpen(!open));
	listen(cleanups, window, 'keydown', (event) => {
		if (open && (event as KeyboardEvent).key === 'Escape') setOpen(false);
	});
	listen(cleanups, wide, 'change', () => {
		if (open && wide.matches) setOpen(false);
	});
	cleanups.push(() => {
		if (open) setOpen(false);
	});
}

/** Pied de page : le nom du site occupe toute la largeur disponible. */
function initFit(root: Root, cleanups: Cleanup[]): void {
	for (const el of root.querySelectorAll<HTMLElement>('[data-lf-fit]')) {
		const fit = () => {
			const probe = 100;
			const previous = el.style.fontSize;
			el.style.fontSize = `${probe}px`;
			const natural = (el.firstElementChild as HTMLElement | null)?.offsetWidth ?? 0;
			const available = el.clientWidth;
			el.style.fontSize =
				natural > 0 && available > 0 ? `${Math.min(400, (available / natural) * probe * 0.98)}px` : previous;
		};
		fit();
		const observer = new ResizeObserver(fit);
		observer.observe(el);
		void document.fonts?.ready.then(fit);
		cleanups.push(() => observer.disconnect());
	}
}

/** Apparition des contenus à l'entrée dans l'écran (option du site). */
function initReveal(root: Root, cleanups: Cleanup[], reduced: boolean): void {
	const host = root.querySelector<HTMLElement>('[data-lf-reveal]');
	if (!host) return;
	// Le masquage posé par le serveur est levé dès que les styles de départ sont en place.
	const ready = () => host.classList.remove('lf-motion-pending');
	if (reduced) {
		ready();
		return;
	}

	const targets = revealTargets(host);
	const settle = (el: HTMLElement) => {
		el.classList.remove('lf-rv', 'lf-rv-in');
		el.style.transitionDelay = '';
	};
	for (const el of targets) el.classList.add('lf-rv');
	ready();

	const observer = new IntersectionObserver(
		(entries) => {
			let rank = 0;
			for (const entry of entries) {
				if (!entry.isIntersecting) continue;
				const el = entry.target as HTMLElement;
				observer.unobserve(el);
				el.style.transitionDelay = `${rank * 100}ms`;
				rank += 1;
				el.classList.add('lf-rv-in');
				// Une fois apparu, l'élément retrouve ses propres transitions et transformations.
				// `transitionend` remonte aussi des enfants : seul celui de l'élément compte.
				const onEnd = (event: Event) => {
					if (event.target !== el) return;
					el.removeEventListener('transitionend', onEnd);
					settle(el);
				};
				el.addEventListener('transitionend', onEnd);
			}
		},
		{ rootMargin: '0px 0px -8% 0px' }
	);
	for (const el of targets) observer.observe(el);
	cleanups.push(() => {
		observer.disconnect();
		targets.forEach(settle);
	});
}

/** Bouton d'impression du catalogue. */
function initPrint(root: Root, cleanups: Cleanup[]): void {
	for (const button of root.querySelectorAll<HTMLElement>('[data-lf-print]')) {
		listen(cleanups, button, 'click', () => window.print());
	}
}

/** Format des nombres dans la langue du site ; celle du navigateur si la balise de langue est refusée. */
function numberFormat(lang: string | undefined): Intl.NumberFormat {
	try {
		return new Intl.NumberFormat(lang || undefined);
	} catch {
		return new Intl.NumberFormat();
	}
}

/** Chiffres clés : compteur de zéro à la valeur, la première fois que le bloc entre dans l'écran. */
function initFigures(root: Root, cleanups: Cleanup[]): void {
	for (const section of root.querySelectorAll<HTMLElement>('[data-lf-figures]')) {
		const box = section.getBoundingClientRect();
		const shown = Math.min(box.bottom, innerHeight) - Math.max(box.top, 0);
		// Déjà à l'écran au chargement : les valeurs restent affichées telles quelles.
		if (box.height > 0 && shown / box.height >= 0.2) continue;

		const nodes = Array.from(section.querySelectorAll<HTMLElement>('[data-count]')).filter((node) =>
			Number.isFinite(Number(node.dataset.count))
		);
		if (nodes.length === 0) continue;
		const formatter = numberFormat(section.dataset.lfFigures);
		const show = (ratio: number) => {
			for (const node of nodes) node.textContent = formatter.format(Math.round(Number(node.dataset.count) * ratio));
		};
		let frame = 0;
		show(0);
		const observer = new IntersectionObserver(
			([entry]) => {
				if (!entry?.isIntersecting) return;
				observer.disconnect();
				const start = performance.now();
				const tick = (now: number) => {
					const progress = Math.min(1, (now - start) / 1600);
					show(easeOut(progress));
					if (progress < 1) frame = requestAnimationFrame(tick);
				};
				frame = requestAnimationFrame(tick);
			},
			{ rootMargin: '0px 0px -20% 0px' }
		);
		observer.observe(section);
		cleanups.push(() => {
			observer.disconnect();
			cancelAnimationFrame(frame);
			show(1);
		});
	}
}

/** Image en parallaxe : elle glisse de -7 % à +7 % pendant que son cadre traverse l'écran. */
function initParallax(root: Root, cleanups: Cleanup[]): void {
	for (const frameEl of root.querySelectorAll<HTMLElement>('[data-lf-parallax]')) {
		const image = frameEl.querySelector<HTMLElement>('img');
		if (!image) continue;
		let frame = 0;
		const place = () => {
			frame = 0;
			const box = frameEl.getBoundingClientRect();
			const progress = Math.min(1, Math.max(0, (innerHeight - box.top) / (innerHeight + box.height)));
			image.style.transform = `translate3d(0, ${(-7 + 14 * progress).toFixed(3)}%, 0)`;
		};
		const onScroll = () => {
			frame ||= requestAnimationFrame(place);
		};
		// Le calcul ne tourne que lorsque le cadre est à l'écran.
		const observer = new IntersectionObserver(([entry]) => {
			if (entry?.isIntersecting) {
				addEventListener('scroll', onScroll, { passive: true });
				place();
			} else {
				removeEventListener('scroll', onScroll);
			}
		});
		observer.observe(frameEl);
		cleanups.push(() => {
			observer.disconnect();
			removeEventListener('scroll', onScroll);
			cancelAnimationFrame(frame);
			image.style.transform = '';
		});
	}
}

/** Bandeau défilant (animation CSS) : il ralentit au survol. */
function initMarquee(root: Root, cleanups: Cleanup[]): void {
	for (const track of root.querySelectorAll<HTMLElement>('[data-lf-marquee]')) {
		const animation = track.getAnimations?.()[0];
		if (!animation) continue;
		let frame = 0;
		const rampTo = (target: number) => {
			cancelAnimationFrame(frame);
			const from = animation.playbackRate;
			const start = performance.now();
			const tick = (now: number) => {
				const progress = Math.min(1, (now - start) / 600);
				animation.playbackRate = from + (target - from) * easeOut(progress);
				if (progress < 1) frame = requestAnimationFrame(tick);
			};
			frame = requestAnimationFrame(tick);
		};
		listen(cleanups, track, 'mouseenter', () => rampTo(0.25));
		listen(cleanups, track, 'mouseleave', () => rampTo(1));
		cleanups.push(() => {
			cancelAnimationFrame(frame);
			animation.playbackRate = 1;
		});
	}
}

/**
 * Index des artistes : au survol d'un nom (souris seulement), une œuvre de l'artiste suit le
 * curseur. La position est lissée ; l'apparition et l'échelle de la carte sont en CSS.
 */
function initArtistIndex(root: Root, cleanups: Cleanup[]): void {
	if (!matchMedia('(hover: hover) and (pointer: fine)').matches) return;
	for (const section of root.querySelectorAll<HTMLElement>('[data-lf-artist-index]')) {
		const card = section.querySelector<HTMLElement>('[data-ai-preview]');
		if (!card) continue;
		const current = { x: 0, y: 0, tilt: 0 };
		const aim = { x: 0, y: 0, tilt: 0 };
		let lastX = 0;
		let frame = 0;

		const place = () => {
			card.style.transform = `translate3d(${current.x.toFixed(1)}px, ${current.y.toFixed(1)}px, 0) translate(-50%, -50%)`;
			card.style.rotate = `${current.tilt.toFixed(2)}deg`;
		};
		const step = () => {
			current.x += (aim.x - current.x) * 0.16;
			current.y += (aim.y - current.y) * 0.16;
			aim.tilt *= 0.9;
			current.tilt += (aim.tilt - current.tilt) * 0.12;
			place();
			const settled = Math.abs(aim.x - current.x) < 0.5 && Math.abs(aim.y - current.y) < 0.5 && Math.abs(current.tilt) < 0.05;
			frame = settled ? 0 : requestAnimationFrame(step);
		};
		const show = (index: string | undefined) => {
			let shown = false;
			// Relues à chaque fois : dans l'aperçu du constructeur, les images changent sans rechargement.
			for (const image of card.querySelectorAll<HTMLElement>('[data-ai-image]')) {
				const active = index !== undefined && image.dataset.aiImage === index;
				image.classList.toggle('is-active', active);
				shown ||= active;
			}
			card.classList.toggle('is-visible', shown);
		};

		listen(cleanups, section, 'pointerenter', (event) => {
			const { clientX, clientY } = event as PointerEvent;
			lastX = clientX;
			Object.assign(current, { x: clientX, y: clientY, tilt: 0 });
			Object.assign(aim, current);
			place();
		});
		listen(cleanups, section, 'pointermove', (event) => {
			const { clientX, clientY, target } = event as PointerEvent;
			show((target as Element | null)?.closest<HTMLElement>('[data-ai-index]')?.dataset.aiIndex);
			aim.x = clientX;
			aim.y = clientY;
			aim.tilt = Math.max(-10, Math.min(10, (clientX - lastX) * 0.6));
			lastX = clientX;
			frame ||= requestAnimationFrame(step);
		});
		listen(cleanups, section, 'pointerleave', () => show(undefined));
		// Au clavier : l'œuvre de l'artiste en cours s'affiche à droite de son nom.
		listen(cleanups, section, 'focusin', (event) => {
			const row = (event.target as Element | null)?.closest<HTMLElement>('[data-ai-index]');
			if (row && !row.matches(':hover')) {
				const box = row.getBoundingClientRect();
				Object.assign(current, { x: box.right - card.offsetWidth / 2, y: box.top + box.height / 2, tilt: 0 });
				Object.assign(aim, current);
				place();
			}
			show(row?.dataset.aiIndex);
		});
		listen(cleanups, section, 'focusout', () => show(undefined));
		cleanups.push(() => {
			cancelAnimationFrame(frame);
			show(undefined);
			card.style.transform = '';
			card.style.rotate = '';
		});
	}
}

/**
 * Frise des expositions : sur grand écran, la frise reste épinglée à l'écran (`position: sticky`)
 * pendant que le défilement vertical la fait avancer horizontalement. Un espace ajouté après la
 * frise, haut de la distance à parcourir, lui laisse la place de rester épinglée dans sa section ; sur petit écran, la frise reste défilable au doigt.
 */
function initTimeline(root: Root, cleanups: Cleanup[]): void {
	for (const viewport of root.querySelectorAll<HTMLElement>('[data-lf-timeline]')) {
		const section = viewport.parentElement;
		const head = viewport.previousElementSibling;
		const track = viewport.querySelector<HTMLElement>('[data-lf-timeline-track]');
		const bar = viewport.querySelector<HTMLElement>('[data-lf-timeline-progress]');
		if (!section || !track) continue;

		const wide = matchMedia('(min-width: 900px)');
		let pinned = false;
		let distance = 0;
		let shift = 0;
		let frame = 0;
		// Un élément épinglé ne sort pas de son parent : cet espace allonge la section d'autant.
		const spacer = document.createElement('div');
		spacer.setAttribute('aria-hidden', 'true');

		const progress = () => {
			// Bas de l'en-tête de la section : là où la frise se trouvait avant d'être épinglée.
			const start = head ? head.getBoundingClientRect().bottom : section.getBoundingClientRect().top;
			return distance > 0 ? Math.min(1, Math.max(0, -start / distance)) : 0;
		};
		const step = () => {
			const ratio = progress();
			const aim = -distance * ratio;
			shift += (aim - shift) * 0.14;
			if (Math.abs(aim - shift) < 0.5) shift = aim;
			track.style.transform = `translate3d(${shift.toFixed(1)}px, 0, 0)`;
			if (bar) bar.style.transform = `scaleX(${ratio.toFixed(4)})`;
			frame = shift === aim ? 0 : requestAnimationFrame(step);
		};
		const onScroll = () => {
			frame ||= requestAnimationFrame(step);
		};
		const measure = () => {
			distance = Math.max(0, track.scrollWidth - viewport.clientWidth);
			spacer.style.height = `${distance}px`;
			onScroll();
		};
		const unpin = () => {
			if (!pinned) return;
			pinned = false;
			removeEventListener('scroll', onScroll);
			removeEventListener('resize', measure);
			cancelAnimationFrame(frame);
			frame = 0;
			shift = 0;
			viewport.classList.remove('is-pinned');
			spacer.remove();
			track.style.transform = '';
			if (bar) bar.style.transform = '';
		};
		const pin = () => {
			if (pinned) return;
			pinned = true;
			viewport.scrollLeft = 0;
			viewport.classList.add('is-pinned');
			viewport.insertAdjacentElement('afterend', spacer);
			addEventListener('scroll', onScroll, { passive: true });
			addEventListener('resize', measure);
			measure();
		};
		const sync = () => (wide.matches ? pin() : unpin());

		listen(cleanups, wide, 'change', sync);
		// Les images chargées après coup allongent la frise : la distance est remesurée.
		const observer = new ResizeObserver(() => {
			if (pinned) measure();
		});
		observer.observe(track);
		sync();
		cleanups.push(() => {
			observer.disconnect();
			unpin();
		});
	}
}

/** Diaporamas en fondu enchaîné (widget FadeSlider, zéro hydratation). */
function initFadeSliders(root: Root, cleanups: Cleanup[], reduced: boolean): void {
	if (reduced) return;
	for (const slider of root.querySelectorAll<HTMLElement>('[data-lf-fade-slider]')) {
		const slides = Array.from(slider.querySelectorAll<HTMLElement>('.lf-fade-slide'));
		if (slides.length < 2) continue;
		const interval = Math.max(1500, Math.min(30000, Number(slider.dataset.lfInterval) || 4500));
		let index = slides.findIndex((slide) => slide.classList.contains('is-active'));
		if (index < 0) index = 0;
		const timer = setInterval(() => {
			slides[index]?.classList.remove('is-active');
			index = (index + 1) % slides.length;
			slides[index]?.classList.add('is-active');
		}, interval);
		cleanups.push(() => clearInterval(timer));
	}
}

/** Façade vidéo légère : l'iframe YouTube/Vimeo n'est chargée qu'au clic. */
function initVideos(root: Root, cleanups: Cleanup[]): void {
	for (const button of root.querySelectorAll<HTMLButtonElement>('[data-lf-video-play]')) {
		const src = button.dataset.lfVideoSrc;
		if (!src || !/^https:\/\/(?:www\.youtube-nocookie\.com|player\.vimeo\.com)\//.test(src)) continue;
		listen(cleanups, button, 'click', () => {
			const iframe = document.createElement('iframe');
			iframe.src = src;
			iframe.title = button.dataset.lfVideoTitle || 'Video';
			iframe.allow = 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture';
			iframe.allowFullscreen = true;
			iframe.loading = 'eager';
			button.replaceWith(iframe);
		});
	}
}

/** Animations d'apparition configurées par bloc (`data-lf-anim`). */
function initBlockAnimations(root: Root, cleanups: Cleanup[], reduced: boolean): void {
	const nodes = Array.from(root.querySelectorAll<HTMLElement>('[data-lf-anim]'));
	if (nodes.length === 0) return;
	if (reduced || typeof IntersectionObserver === 'undefined') {
		for (const el of nodes) el.classList.add('lf-anim-in');
		return;
	}
	const observer = new IntersectionObserver(
		(entries) => {
			for (const entry of entries) {
				if (!entry.isIntersecting) continue;
				const el = entry.target as HTMLElement;
				observer.unobserve(el);
				el.classList.add('lf-anim-in');
			}
		},
		{ rootMargin: '0px 0px -6% 0px' }
	);
	for (const el of nodes) observer.observe(el);
	cleanups.push(() => {
		observer.disconnect();
		for (const el of nodes) el.classList.add('lf-anim-in');
	});
}

/**
 * Active les comportements du site sous `root`. Renvoie la fonction de nettoyage, à appeler
 * avant de relancer (changement de page sur un rendu hydraté).
 */
export function initSite(root: Root = document): Cleanup {
	const cleanups: Cleanup[] = [];
	const reduced = matchMedia(REDUCED_MOTION).matches;

	initHeader(root, cleanups);
	initFit(root, cleanups);
	initPrint(root, cleanups);
	initVideos(root, cleanups);
	initFadeSliders(root, cleanups, reduced);
	initReveal(root, cleanups, reduced);
	initBlockAnimations(root, cleanups, reduced);
	if (!reduced) {
		initFigures(root, cleanups);
		initParallax(root, cleanups);
		initMarquee(root, cleanups);
		initArtistIndex(root, cleanups);
		initTimeline(root, cleanups);
	}

	return () => {
		for (const cleanup of cleanups.splice(0).reverse()) cleanup();
	};
}
