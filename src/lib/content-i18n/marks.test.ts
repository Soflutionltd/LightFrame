import { describe, expect, it } from 'vitest';
import { htmlToMarked, markedPieces, markedToHtml } from './marks';
import { isValidMarked } from './rich';

describe('repères de mise en forme vers le HTML du moteur, et retour', () => {
	it('donne les repères et les retours à la ligne sous forme de balises', () => {
		expect(markedToHtml('Venez <1>nombreux</1> au <2>vernissage</2>.<br/>Entrée libre')).toBe(
			'Venez <span data-lf="1">nombreux</span> au <span data-lf="2">vernissage</span>.<br>Entrée libre'
		);
		expect(markedToHtml('Prix &lt; 10 &amp; plus')).toBe('Prix &lt; 10 &amp; plus');
	});

	it('retrouve le texte d’origine après un aller-retour', () => {
		for (const text of ['Texte simple', 'Venez <1>nombreux</1> !', '<1>a</1><br/><2>b</2> c <1>d</1>', 'Prix &lt; 10 &amp; <12>plus</12>', '']) {
			expect(htmlToMarked(markedToHtml(text))).toBe(text);
		}
	});

	it('accepte les écritures équivalentes rendues par un moteur', () => {
		expect(htmlToMarked("Come <SPAN data-lf='1' >in numbers</SPAN><br />now")).toBe('Come <1>in numbers</1><br/>now');
		expect(htmlToMarked('<span data-lf=2>x</span>')).toBe('<2>x</2>');
	});

	it('ne garde que les séquences &lt; &gt; &amp; dans le texte', () => {
		expect(htmlToMarked('&quot;A&quot; &#39;B&#39; &#x26; &apos;C&apos; R&D 1 &lt; 2 &gt; 0 &amp;lt;')).toBe('"A" \'B\' &amp; \'C\' R&amp;D 1 &lt; 2 &gt; 0 &amp;lt;');
		expect(htmlToMarked('a&#60;b&#62;c&nbsp;d')).toBe('a&lt;b&gt;c d');
		expect(htmlToMarked('&eacute; &#0; &#xD800;')).toBe('&amp;eacute; &amp;#0; &amp;#xD800;');
	});

	it('refuse toute balise qui n’est pas un repère', () => {
		for (const html of ['<b>x</b>', '<span>x</span>', '<span class="a" data-lf="1">x</span>', '<span data-lf="1" onclick="x">x</span>', '<script>x</script>', '<a href="/">x</a>', 'x < y', '<span data-lf="1">x', 'x</span>', '<img src=x>']) {
			expect(htmlToMarked(html), html).toBeNull();
		}
	});

	it('laisse à isValidMarked le refus d’un repère perdu ou imbriqué', () => {
		const source = 'Venez <1>nombreux</1> au <2>vernissage</2>';
		const split = htmlToMarked('<span data-lf="1">Come</span> to the <span data-lf="2">opening</span> <span data-lf="1">in numbers</span>');
		expect(split).toBe('<1>Come</1> to the <2>opening</2> <1>in numbers</1>');
		expect(isValidMarked(source, split ?? '')).toBe(true);
		const lost = htmlToMarked('Come to the <span data-lf="2">opening</span>');
		expect(isValidMarked(source, lost ?? '')).toBe(false);
		const nested = htmlToMarked('<span data-lf="1">Come <span data-lf="2">to</span></span>');
		expect(nested).toBe('<1>Come <2>to</2></1>');
		expect(isValidMarked(source, nested ?? '')).toBe(false);
	});

	it('découpe un texte à repères en morceaux à traduire et repères', () => {
		expect(markedPieces('Venez <1>nombreux</1> !<br/>')).toEqual([
			{ text: 'Venez ', translate: true },
			{ text: '<1>', translate: false },
			{ text: 'nombreux', translate: true },
			{ text: '</1>', translate: false },
			{ text: ' !', translate: false },
			{ text: '<br/>', translate: false }
		]);
	});
});
