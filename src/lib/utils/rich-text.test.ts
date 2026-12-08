import { describe, expect, it } from 'vitest';
import {
	RichTextError,
	cleanRichDoc,
	isRichDocEmpty,
	parseStoredRichDoc,
	plainToRichDoc,
	renderRichText,
	richDocHasFormatting,
	richDocToPlain,
	richTextStats,
	textBlockHtml,
	safeImageSrc,
	safeLinkHref,
	type RichDoc
} from './rich-text';

const text = (value: string, marks?: unknown[]) => (marks ? { type: 'text', text: value, marks } : { type: 'text', text: value });
const paragraph = (...content: unknown[]) => ({ type: 'paragraph', content });
const doc = (...content: unknown[]) => ({ type: 'doc', content });

describe('cleanRichDoc', () => {
	it('garde les nœuds et marques prévus', () => {
		const input = doc(
			{ type: 'heading', attrs: { level: 2 }, content: [text('Titre')] },
			paragraph(text('Du '), text('gras', [{ type: 'bold' }]), text(' et un '), text('lien', [{ type: 'link', attrs: { href: '/contact' } }])),
			{ type: 'bulletList', content: [{ type: 'listItem', content: [paragraph(text('un'))] }] },
			{ type: 'image', attrs: { src: '/r2/photo.webp', alt: 'Une photo' } }
		);
		expect(cleanRichDoc(input)).toEqual(input);
	});

	it('refuse ce qui n’est pas un document', () => {
		for (const input of [null, 'texte', [], { type: 'paragraph' }]) {
			expect(() => cleanRichDoc(input)).toThrow(RichTextError);
		}
	});

	it('retire les attributs et marques inconnus', () => {
		const cleaned = cleanRichDoc(
			doc(
				paragraph(
					text('x', [
						{ type: 'bold', attrs: { style: 'color:red' } },
						{ type: 'highlight' },
						{ type: 'link', attrs: { href: 'https://example.com', target: '_self', class: 'onclick', rel: 'opener' } }
					])
				)
			)
		);
		expect(cleaned.content[0].content?.[0].marks).toEqual([{ type: 'bold' }, { type: 'link', attrs: { href: 'https://example.com' } }]);
	});

	it.each([
		'javascript:alert(1)',
		' JaVaScRiPt:alert(1)',
		'data:text/html,<script>alert(1)</script>',
		'vbscript:x',
		'//evil.example/x',
		'',
		42
	])('retire un lien vers %s en gardant son texte', (href) => {
		const cleaned = cleanRichDoc(doc(paragraph(text('clic', [{ type: 'link', attrs: { href } }]))));
		expect(cleaned.content[0].content).toEqual([{ type: 'text', text: 'clic' }]);
	});

	it('retire une image dont l’adresse n’est ni web ni du site', () => {
		const cleaned = cleanRichDoc(
			doc({ type: 'image', attrs: { src: 'data:image/svg+xml,<svg onload=alert(1)>' } }, { type: 'image', attrs: { src: 'javascript:alert(1)' } })
		);
		expect(cleaned.content).toEqual([]);
	});

	it('garde le texte d’un bloc inconnu', () => {
		const cleaned = cleanRichDoc(doc({ type: 'callout', content: [paragraph(text('dedans'))] }, { type: 'iframe', attrs: { src: 'https://x' } }));
		expect(cleaned.content).toEqual([paragraph(text('dedans'))]);
	});

	it('ramène un titre de niveau non prévu au niveau 2', () => {
		const cleaned = cleanRichDoc(doc({ type: 'heading', attrs: { level: 1 }, content: [text('Titre')] }));
		expect(cleaned.content[0].attrs).toEqual({ level: 2 });
	});

	it('retire les paragraphes vides de fin, pas ceux du milieu', () => {
		const cleaned = cleanRichDoc(doc(paragraph(text('a')), paragraph(), paragraph(text('b')), paragraph(), paragraph()));
		expect(cleaned.content).toHaveLength(3);
	});

	it('refuse un document démesuré', () => {
		const huge = doc(...Array.from({ length: 21_000 }, () => paragraph(text('x'))));
		expect(() => cleanRichDoc(huge)).toThrow(RichTextError);
	});

	it('n’explose pas sur une imbrication sans fin', () => {
		let nested: unknown = paragraph(text('fond'));
		for (let depth = 0; depth < 200; depth++) nested = { type: 'blockquote', content: [nested] };
		expect(() => cleanRichDoc(doc(nested))).not.toThrow();
	});
});

describe('renderRichText', () => {
	it('rend le HTML attendu', () => {
		const html = renderRichText(
			cleanRichDoc(
				doc(
					{ type: 'heading', attrs: { level: 3 }, content: [text('Titre')] },
					paragraph(text('Un '), text('mot', [{ type: 'italic' }, { type: 'bold' }]), { type: 'hardBreak' }, text('suite')),
					{ type: 'orderedList', attrs: { start: 3 }, content: [{ type: 'listItem', content: [paragraph(text('trois'))] }] },
					{ type: 'blockquote', content: [paragraph(text('cité'))] },
					{ type: 'codeBlock', content: [text('if (a < b) {}')] },
					{ type: 'horizontalRule' }
				)
			)
		);
		expect(html).toBe(
			'<h3>Titre</h3>' +
				'<p>Un <strong><em>mot</em></strong><br>suite</p>' +
				'<ol start="3"><li><p>trois</p></li></ol>' +
				'<blockquote><p>cité</p></blockquote>' +
				'<pre><code>if (a &lt; b) {}</code></pre>' +
				'<hr>'
		);
	});

	it('échappe tout texte et tout attribut', () => {
		const html = renderRichText(
			cleanRichDoc(
				doc(
					paragraph(text('<script>alert("x")</script> & \'y\'')),
					{ type: 'image', attrs: { src: '/r2/a.webp?x="><script>', alt: '"><img onerror=alert(1)>' } }
				)
			)
		);
		expect(html).not.toContain('<script>');
		expect(html).not.toContain('onerror=alert(1)>"');
		expect(html).toContain('&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; &#39;y&#39;');
		expect(html).toContain('alt="&quot;&gt;&lt;img onerror=alert(1)&gt;"');
	});

	it('ouvre un lien externe dans un nouvel onglet sans lui donner accès à la page', () => {
		const html = renderRichText(
			cleanRichDoc(
				doc(paragraph(text('dehors', [{ type: 'link', attrs: { href: 'https://example.com/a?b=1&c=2' } }]), text('dedans', [{ type: 'link', attrs: { href: '/contact' } }])))
			)
		);
		expect(html).toContain('<a href="https://example.com/a?b=1&amp;c=2" target="_blank" rel="noopener noreferrer">dehors</a>');
		expect(html).toContain('<a href="/contact">dedans</a>');
	});

	it('renettoie un document passé sans contrôle', () => {
		const unsafe = { type: 'doc', content: [paragraph(text('x', [{ type: 'link', attrs: { href: 'javascript:alert(1)' } }]))] } as unknown as RichDoc;
		expect(renderRichText(unsafe)).toBe('<p>x</p>');
	});
});

describe('texte brut', () => {
	it('convertit un ancien article en paragraphes', () => {
		expect(plainToRichDoc('Premier\nsuite\n\n\nSecond\r\n')).toEqual(
			doc(paragraph(text('Premier'), { type: 'hardBreak' }, text('suite')), paragraph(text('Second')))
		);
		expect(plainToRichDoc('   \n\n')).toEqual(doc(paragraph(text('   '))));
		expect(plainToRichDoc('')).toEqual(doc());
	});

	it('fait l’aller-retour texte, document, texte', () => {
		const source = 'Premier\nsuite\n\nSecond';
		expect(richDocToPlain(plainToRichDoc(source))).toBe(source);
	});

	it('extrait le texte des listes, citations et code', () => {
		const plain = richDocToPlain(
			cleanRichDoc(
				doc(
					{ type: 'heading', attrs: { level: 2 }, content: [text('Titre')] },
					{ type: 'bulletList', content: [{ type: 'listItem', content: [paragraph(text('un'))] }, { type: 'listItem', content: [paragraph(text('deux'))] }] },
					{ type: 'image', attrs: { src: '/r2/a.webp', alt: 'photo' } },
					{ type: 'codeBlock', content: [text('a\nb')] }
				)
			)
		);
		expect(plain).toBe('Titre\n\nun\n\ndeux\n\na\nb');
	});
});

describe('richTextStats', () => {
	it('compte mots, caractères et temps de lecture', () => {
		const stats = richTextStats(plainToRichDoc('Votre équipe peut écrire ensemble.\n\nL’historique garde chaque version.'), 'fr');
		// « L’historique » compte pour un mot, comme dans un traitement de texte.
		expect(stats.words).toBe(9);
		expect(stats.characters).toBe(68);
		expect(stats.minutes).toBe(1);
	});

	it('vaut zéro pour un document vide', () => {
		expect(richTextStats(plainToRichDoc(''))).toEqual({ words: 0, characters: 0, minutes: 0 });
		expect(isRichDocEmpty(cleanRichDoc(doc(paragraph())))).toBe(true);
		expect(isRichDocEmpty(cleanRichDoc(doc(paragraph(text('x')))))).toBe(false);
	});
});

describe('adresses', () => {
	it('admet le web, le courriel, le téléphone, les pages et ancres du site', () => {
		for (const href of ['https://example.com', 'http://example.com', 'mailto:a@example.com', 'tel:+33123456789', '/page', '#ancre']) {
			expect(safeLinkHref(href)).toBe(href);
		}
		expect(safeImageSrc('/r2/a.webp')).toBe('/r2/a.webp');
		expect(safeImageSrc('https://cdn.example.com/a.webp')).toBe('https://cdn.example.com/a.webp');
		expect(safeImageSrc('mailto:a@example.com')).toBeNull();
	});
});

describe('adresses déguisées en chemin du site', () => {
	it.each(['/\\evil.example', '/\t/evil.example', '/\n/evil.example', '\\\\evil.example', 'https://ok.example/\u0000'])(
		'refuse %j',
		(value) => {
			expect(safeLinkHref(value)).toBeNull();
			expect(safeImageSrc(value)).toBeNull();
		}
	);
});

describe('paragraphe de page mis en forme', () => {
	it('rend le HTML nettoyé, ou rien pour un document absent, vide ou illisible', () => {
		expect(textBlockHtml(doc(paragraph(text('Gras', [{ type: 'bold' }]))))).toBe('<p><strong>Gras</strong></p>');
		expect(textBlockHtml(null)).toBe('');
		expect(textBlockHtml(doc(paragraph()))).toBe('');
		expect(textBlockHtml({ type: 'autre' })).toBe('');
	});

	it('ne garde pas un lien dangereux', () => {
		const html = textBlockHtml(doc(paragraph(text('x', [{ type: 'link', attrs: { href: 'javascript:alert(1)' } }]))));
		expect(html).not.toContain('javascript');
	});

	it('distingue la mise en forme des simples paragraphes', () => {
		expect(richDocHasFormatting(cleanRichDoc(doc(paragraph(text('a')), paragraph(text('b')))))).toBe(false);
		expect(richDocHasFormatting(cleanRichDoc(doc(paragraph(text('a', [{ type: 'italic' }])))))).toBe(true);
		expect(richDocHasFormatting(cleanRichDoc(doc({ type: 'bulletList', content: [{ type: 'listItem', content: [paragraph(text('a'))] }] })))).toBe(true);
	});
});

describe('parseStoredRichDoc', () => {
	it('rend null pour une valeur absente ou illisible', () => {
		expect(parseStoredRichDoc(null)).toBeNull();
		expect(parseStoredRichDoc('')).toBeNull();
		expect(parseStoredRichDoc('{pas du json')).toBeNull();
		expect(parseStoredRichDoc('{"type":"autre"}')).toBeNull();
	});

	it('relit un document stocké', () => {
		const stored = JSON.stringify(doc(paragraph(text('ok'))));
		expect(parseStoredRichDoc(stored)).toEqual(doc(paragraph(text('ok'))));
	});
});
