// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { autop, htmlToRichDoc, originalImageUrl, parseWxr, richDocToBlocks, rewriteUrls, wpDate } from './wordpress';

const WXR = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:excerpt="http://wordpress.org/export/1.2/excerpt/" xmlns:content="http://purl.org/rss/1.0/modules/content/" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:wp="http://wordpress.org/export/1.2/">
<channel>
	<title>Galerie Exemple</title>
	<link>https://galerie.example</link>
	<item>
		<title>Affiche</title>
		<wp:post_id>10</wp:post_id>
		<wp:post_type>attachment</wp:post_type>
		<wp:status>inherit</wp:status>
		<wp:attachment_url>https://galerie.example/wp-content/uploads/2026/03/affiche.jpg</wp:attachment_url>
		<wp:postmeta><wp:meta_key>_wp_attachment_image_alt</wp:meta_key><wp:meta_value><![CDATA[Affiche du vernissage]]></wp:meta_value></wp:postmeta>
	</item>
	<item>
		<title>Vernissage d’été</title>
		<link>https://galerie.example/2026/03/vernissage-d-ete/</link>
		<wp:post_id>20</wp:post_id>
		<wp:post_type>post</wp:post_type>
		<wp:status>publish</wp:status>
		<wp:post_name><![CDATA[vernissage-d%c3%a9t%c3%a9]]></wp:post_name>
		<wp:post_date_gmt>2026-03-10 18:00:00</wp:post_date_gmt>
		<category domain="category" nicename="actualite"><![CDATA[Actualité]]></category>
		<category domain="post_tag" nicename="peinture"><![CDATA[Peinture]]></category>
		<content:encoded><![CDATA[<!-- wp:paragraph --><p>Venez <strong>nombreux</strong> au <a href="https://galerie.example/a-propos/">vernissage</a>.</p><!-- /wp:paragraph -->
<h2>Programme</h2><ul><li>18 h : accueil</li><li>19 h : <em>concert</em></li></ul>
<figure><img src="https://galerie.example/wp-content/uploads/2026/03/affiche-1024x768.jpg" alt="Affiche"/></figure>
<script>alert(1)</script>[gallery ids="1,2"]]]></content:encoded>
		<excerpt:encoded><![CDATA[Le vernissage de l’été.]]></excerpt:encoded>
		<wp:postmeta><wp:meta_key>_thumbnail_id</wp:meta_key><wp:meta_value>10</wp:meta_value></wp:postmeta>
		<wp:comment>
			<wp:comment_id>1</wp:comment_id><wp:comment_author><![CDATA[Marie]]></wp:comment_author>
			<wp:comment_author_email>marie@example.com</wp:comment_author_email>
			<wp:comment_date_gmt>2026-03-11 09:00:00</wp:comment_date_gmt>
			<wp:comment_content><![CDATA[Superbe !]]></wp:comment_content>
			<wp:comment_approved>1</wp:comment_approved><wp:comment_type></wp:comment_type><wp:comment_parent>0</wp:comment_parent>
		</wp:comment>
		<wp:comment>
			<wp:comment_id>2</wp:comment_id><wp:comment_author><![CDATA[Ping]]></wp:comment_author>
			<wp:comment_content><![CDATA[lien]]></wp:comment_content>
			<wp:comment_approved>1</wp:comment_approved><wp:comment_type>pingback</wp:comment_type><wp:comment_parent>0</wp:comment_parent>
		</wp:comment>
	</item>
	<item>
		<title>À propos</title>
		<link>https://galerie.example/a-propos/</link>
		<wp:post_id>30</wp:post_id>
		<wp:post_type>page</wp:post_type>
		<wp:status>draft</wp:status>
		<wp:post_name></wp:post_name>
		<wp:post_date_gmt>0000-00-00 00:00:00</wp:post_date_gmt>
		<content:encoded><![CDATA[Première ligne
deuxième ligne

Second paragraphe]]></content:encoded>
	</item>
	<item><title>Corbeille</title><wp:post_type>post</wp:post_type><wp:status>trash</wp:status></item>
</channel>
</rss>`;

const parser = new DOMParser();

describe('import WordPress', () => {
	it('lit articles, pages, médias et commentaires de l’export', () => {
		const site = parseWxr(WXR, parser);
		expect(site.title).toBe('Galerie Exemple');
		expect(site.media).toEqual([{ wpId: '10', url: 'https://galerie.example/wp-content/uploads/2026/03/affiche.jpg', title: 'Affiche', alt: 'Affiche du vernissage' }]);
		expect(site.posts).toHaveLength(1);
		const [post] = site.posts;
		expect(post).toMatchObject({
			slug: 'vernissage-dete',
			oldPath: '/2026/03/vernissage-d-ete',
			status: 'published',
			date: '2026-03-10T18:00:00.000Z',
			categories: ['Actualité'],
			tags: ['Peinture'],
			thumbnailWpId: '10',
			excerpt: 'Le vernissage de l’été.'
		});
		expect(post.comments).toEqual([{ wpId: '1', parentWpId: null, author: 'Marie', email: 'marie@example.com', date: '2026-03-11T09:00:00.000Z', content: 'Superbe !', status: 'approved' }]);
		expect(site.pages[0]).toMatchObject({ title: 'À propos', slug: 'a-propos', status: 'draft', date: null });
	});

	it('refuse un fichier qui n’est pas un export WordPress', () => {
		expect(() => parseWxr('<html><body>non</body></html>', parser)).toThrow('not_wxr');
	});

	it('convertit le HTML en texte riche, sans script ni code court', () => {
		const doc = htmlToRichDoc(parseWxr(WXR, parser).posts[0].html, parser);
		const types = doc.content.map((node) => node.type);
		expect(types).toEqual(['paragraph', 'heading', 'bulletList', 'image']);
		expect(doc.content[0].content).toEqual([
			{ type: 'text', text: 'Venez ' },
			{ type: 'text', text: 'nombreux', marks: [{ type: 'bold' }] },
			{ type: 'text', text: ' au ' },
			{ type: 'text', text: 'vernissage', marks: [{ type: 'link', attrs: { href: 'https://galerie.example/a-propos/' } }] },
			{ type: 'text', text: '.' }
		]);
		expect(JSON.stringify(doc)).not.toMatch(/alert|gallery/);
	});

	it('ajoute les paragraphes d’un contenu classique', () => {
		expect(autop('Première ligne\ndeuxième ligne\n\nSecond paragraphe')).toBe('<p>Première ligne<br>deuxième ligne</p><p>Second paragraphe</p>');
		expect(autop('<p>Déjà fait</p>')).toBe('<p>Déjà fait</p>');
	});

	it('remplace médias importés et liens internes, variantes redimensionnées comprises', () => {
		const doc = htmlToRichDoc(parseWxr(WXR, parser).posts[0].html, parser);
		expect(originalImageUrl('https://x.example/u/photo-300x200.webp?v=2')).toBe('https://x.example/u/photo.webp');
		const media = new Map([['https://galerie.example/wp-content/uploads/2026/03/affiche.jpg', '/r2/site/affiche.webp']]);
		const links = new Map([['https://galerie.example/a-propos', '/a-propos']]);
		const rewritten = JSON.stringify(rewriteUrls(doc, media, links));
		expect(rewritten).toContain('"src":"/r2/site/affiche.webp"');
		expect(rewritten).toContain('"href":"/a-propos"');
	});

	it('fait des blocs modifiables pour une page', () => {
		let next = 0;
		const blocks = richDocToBlocks(htmlToRichDoc(parseWxr(WXR, parser).posts[0].html, parser), () => `b${next++}`);
		const body = blocks[0].children?.[0].children ?? [];
		expect(body.map((block) => block.component)).toEqual(['Text', 'Heading', 'Text', 'Image']);
		expect(body[2].props.content).toBe('• 18 h : accueil\n• 19 h : concert');
	});

	it('lit les dates GMT de WordPress', () => {
		expect(wpDate('2026-03-10 18:00:00')).toBe('2026-03-10T18:00:00.000Z');
		expect(wpDate('0000-00-00 00:00:00')).toBeNull();
	});
});
