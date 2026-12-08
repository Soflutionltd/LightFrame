/**
 * LIGHTFRAME — Édition d'un texte directement dans l'aperçu de l'éditeur (cadre).
 *
 * Un widget marque l'élément qui affiche une de ses propriétés de texte (`data-lf-text`). Au clic,
 * l'élément devient modifiable sur place :
 *  - texte simple (titre, bouton…) : `contenteditable="plaintext-only"`, aucune balise possible ;
 *  - texte mis en forme (`data-lf-rich`, paragraphe) : Tiptap est monté dans l'élément, avec les
 *    seules marques et listes que le nettoyage de rich-text accepte.
 * Chaque frappe renvoie les propriétés à écrire ; l'éditeur reste seul maître du contenu.
 *
 * Svelte garde ses propres nœuds dans l'élément. Ils sont mis de côté au début et remis tels
 * qu'ils étaient à la fin (texte compris) : Svelte applique ensuite la nouvelle valeur lui-même,
 * sans jamais tomber sur un nœud que le navigateur aurait modifié ou retiré.
 */
import type { Editor } from '@tiptap/core';
import { cleanRichDoc, plainToRichDoc, richDocToPlain, RichTextError, type RichDoc } from '#lib/utils/rich-text.js';

export interface InlineTarget {
	element: HTMLElement;
	blockId: string;
	prop: string;
	rich: boolean;
	/** Retours à la ligne permis (Entrée) dans un texte simple. */
	multiline: boolean;
}

export interface InlineCallbacks {
	/** Propriétés du bloc à écrire, à chaque modification. */
	onchange: (props: Record<string, unknown>) => void;
	/** Fin de l'édition, validée ou annulée. */
	onend: () => void;
	/** Texte enrichi : sélection ou marques changées (la barre de mise en forme se relit). */
	onstate?: () => void;
}

export interface InlineSession {
	readonly target: InlineTarget;
	/** Éditeur Tiptap du texte enrichi, null pour un texte simple. */
	readonly editor: Editor | null;
	/** `commit` faux : la valeur d'avant l'édition est réécrite. */
	finish: (commit: boolean) => void;
}

/** Nœuds de l'élément et texte de chaque nœud de texte, tels que Svelte les a posés. */
function keepNodes(element: HTMLElement): () => void {
	const children = [...element.childNodes];
	const texts: [Text, string][] = [];
	const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
	for (let node = walker.nextNode(); node; node = walker.nextNode()) texts.push([node as Text, (node as Text).data]);
	return () => {
		for (const [node, data] of texts) if (node.data !== data) node.data = data;
		element.replaceChildren(...children);
	};
}

/** Place le curseur à l'endroit cliqué, sinon à la fin du texte. */
function placeCaret(element: HTMLElement, point: { x: number; y: number } | null) {
	const selection = window.getSelection();
	if (!selection) return;
	let range: Range | null = null;
	if (point) {
		// Typage à part : `caretRangeFromPoint` (repli des navigateurs sans `caretPositionFromPoint`) est marqué obsolète.
		const doc = document as unknown as {
			caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null;
			caretRangeFromPoint?: (x: number, y: number) => Range | null;
		};
		const position = doc.caretPositionFromPoint?.(point.x, point.y);
		if (position && element.contains(position.offsetNode)) {
			range = document.createRange();
			range.setStart(position.offsetNode, position.offset);
		} else {
			const found = doc.caretRangeFromPoint?.(point.x, point.y) ?? null;
			if (found && element.contains(found.startContainer)) range = found;
		}
	}
	if (!range) {
		range = document.createRange();
		range.selectNodeContents(element);
		range.collapse(false);
	}
	range.collapse(true);
	selection.removeAllRanges();
	selection.addRange(range);
}

/** Texte saisi : espaces insécables de l'édition rendus normaux, retours à la ligne gardés si permis. */
function readPlain(element: HTMLElement, multiline: boolean): string {
	const text = element.innerText.replace(/\u00a0/g, ' ').replace(/\r\n?/g, '\n');
	return multiline ? text.replace(/\n+$/, '') : text.replace(/\n+/g, ' ');
}

function startPlain(target: InlineTarget, initial: string, point: { x: number; y: number } | null, callbacks: InlineCallbacks): InlineSession {
	const { element, prop, multiline } = target;
	const restore = keepNodes(element);
	let done = false;
	/** Une valeur a déjà été envoyée : l'annulation doit réécrire celle d'avant. */
	let changed = false;

	const onInput = () => {
		changed = true;
		callbacks.onchange({ [prop]: readPlain(element, multiline) });
	};
	const onKey = (event: KeyboardEvent) => {
		if (event.key === 'Escape') {
			event.preventDefault();
			finish(false);
		} else if (event.key === 'Enter' && !(multiline && event.shiftKey)) {
			event.preventDefault();
			finish(true);
		}
	};
	const onBlur = () => finish(true);

	function finish(commit: boolean) {
		if (done) return;
		done = true;
		const value = readPlain(element, multiline);
		element.removeEventListener('input', onInput);
		element.removeEventListener('keydown', onKey);
		element.removeEventListener('blur', onBlur);
		element.removeAttribute('contenteditable');
		element.classList.remove('lf-inline-editing');
		restore();
		if (changed) callbacks.onchange({ [prop]: commit ? value : initial });
		callbacks.onend();
	}

	element.setAttribute('contenteditable', 'plaintext-only');
	element.classList.add('lf-inline-editing');
	element.addEventListener('input', onInput);
	element.addEventListener('keydown', onKey);
	element.addEventListener('blur', onBlur);
	element.focus({ preventScroll: true });
	placeCaret(element, point);
	return { target, editor: null, finish };
}

/** Propriétés d'un paragraphe à écrire pour un document : texte brut toujours tenu à jour. */
export function textBlockProps(doc: RichDoc): Record<string, unknown> {
	return { contentDoc: doc, content: richDocToPlain(doc) };
}

async function startRich(
	target: InlineTarget,
	initial: { content: string; contentDoc: unknown },
	point: { x: number; y: number } | null,
	callbacks: InlineCallbacks,
	/** Éléments de l'interface du pont : y passer le focus ne termine pas l'édition. */
	isOwnUi: (node: EventTarget | null) => boolean
): Promise<InlineSession> {
	const [{ Editor }, { StarterKit }] = await Promise.all([import('@tiptap/core'), import('@tiptap/starter-kit')]);
	const { element } = target;
	let startDoc: RichDoc;
	try {
		startDoc = initial.contentDoc ? cleanRichDoc(initial.contentDoc) : plainToRichDoc(initial.content);
	} catch {
		startDoc = plainToRichDoc(initial.content);
	}
	const restore = keepNodes(element);
	element.replaceChildren();
	element.classList.add('lf-inline-editing');
	let done = false;
	let changed = false;
	let lastDoc = startDoc;

	const editor = new Editor({
		element,
		extensions: [
			StarterKit.configure({
				heading: false,
				code: false,
				codeBlock: false,
				blockquote: false,
				horizontalRule: false,
				link: { openOnClick: false, autolink: true, HTMLAttributes: { rel: null, target: null } }
			})
		],
		content: startDoc,
		editorProps: { attributes: { class: 'lf-inline-rich', spellcheck: 'true' } },
		onUpdate: ({ editor: current }) => {
			try {
				lastDoc = cleanRichDoc(current.getJSON());
			} catch (error) {
				// Texte trop long : on garde le dernier état accepté.
				if (!(error instanceof RichTextError)) throw error;
				return;
			}
			changed = true;
			callbacks.onchange(textBlockProps(lastDoc));
		},
		onTransaction: () => callbacks.onstate?.(),
		onBlur: ({ event }) => {
			if (isOwnUi(event.relatedTarget)) return;
			finish(true);
		}
	});

	const onKey = (event: KeyboardEvent) => {
		if (event.key === 'Escape') {
			event.preventDefault();
			finish(false);
		}
	};
	element.addEventListener('keydown', onKey);

	function finish(commit: boolean) {
		if (done) return;
		done = true;
		element.removeEventListener('keydown', onKey);
		editor.destroy();
		element.classList.remove('lf-inline-editing');
		restore();
		if (changed) callbacks.onchange(commit ? textBlockProps(lastDoc) : { content: initial.content, contentDoc: initial.contentDoc ?? null });
		callbacks.onend();
	}

	const position = point ? editor.view.posAtCoords({ left: point.x, top: point.y }) : null;
	editor.commands.focus(position?.pos ?? 'end');
	return { target, editor, finish };
}

/** Commence l'édition sur place d'un texte du bloc. */
export function startInlineEdit(
	target: InlineTarget,
	props: Record<string, unknown>,
	point: { x: number; y: number } | null,
	callbacks: InlineCallbacks,
	isOwnUi: (node: EventTarget | null) => boolean
): Promise<InlineSession> {
	const value = props[target.prop];
	const text = typeof value === 'string' ? value : '';
	if (target.rich) return startRich(target, { content: text, contentDoc: props.contentDoc }, point, callbacks, isOwnUi);
	return Promise.resolve(startPlain(target, text, point, callbacks));
}
