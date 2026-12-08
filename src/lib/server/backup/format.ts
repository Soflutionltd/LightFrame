/**
 * LIGHTFRAME — Sauvegarde complète d'un site : format et tables.
 *
 * Une sauvegarde est un dossier (ou une archive ZIP de même plan) :
 *   manifest.json            écrit en dernier : sa présence dit que la sauvegarde est entière
 *   files.json               liste des fichiers du site (clé, taille, empreinte, type)
 *   data/<table>.json        lignes de chaque table, telles qu'en base
 *   files/<empreinte>/<nom>  les fichiers eux-mêmes, partagés entre sauvegardes d'une destination
 *
 * Laissés dehors : sessions, clés d'API, invitations en attente, limites de débit, journaux de
 * sécurité, audits de vitesse et événements bruts de statistiques (les totaux par jour sont gardés).
 */

export * from '#lib/utils/backup-format.js';

export interface TableSpec {
	name: string;
	/** `content` : base du contenu ; `auth` : base des comptes. */
	base: 'content' | 'auth';
	/** Lecture des lignes du site ; `?1` est l'identifiant du site, sauf pour `auth`. */
	select: string;
	/**
	 * replace : les lignes du site sont remplacées par celles de la sauvegarde ;
	 * site    : la ligne du site est mise à jour, son identifiant, son propriétaire et son adresse restent ;
	 * merge   : les comptes sont ajoutés ou mis à jour, aucun compte n'est retiré ;
	 * keep    : sauvegardé pour mémoire, jamais restauré (état propre à l'hébergement).
	 */
	restore: 'replace' | 'site' | 'merge' | 'keep';
	/** Suppression des lignes du site avant restauration (`replace`). */
	clear?: string;
}

const bySite = (table: string): Pick<TableSpec, 'select' | 'clear'> => ({
	select: `SELECT * FROM ${table} WHERE site_id = ?1`,
	clear: `DELETE FROM ${table} WHERE site_id = ?1`
});

/** Ordre de restauration : les tables rattachées à une autre sont vidées avant elle. */
export const BACKUP_TABLES: readonly TableSpec[] = [
	{ name: 'sites', base: 'content', select: 'SELECT * FROM sites WHERE id = ?1', restore: 'site' },
	{
		name: 'page_versions',
		base: 'content',
		select: 'SELECT v.* FROM page_versions v JOIN pages p ON p.id = v.page_id WHERE p.site_id = ?1',
		clear: 'DELETE FROM page_versions WHERE page_id IN (SELECT id FROM pages WHERE site_id = ?1)',
		restore: 'replace'
	},
	{ name: 'page_changes', base: 'content', ...bySite('page_changes'), restore: 'replace' },
	{ name: 'page_comments', base: 'content', ...bySite('page_comments'), restore: 'replace' },
	{ name: 'pages', base: 'content', ...bySite('pages'), restore: 'replace' },
	{ name: 'posts', base: 'content', ...bySite('posts'), restore: 'replace' },
	{ name: 'post_versions', base: 'content', ...bySite('post_versions'), restore: 'replace' },
	{ name: 'artworks', base: 'content', ...bySite('artworks'), restore: 'replace' },
	{
		name: 'collection_items',
		base: 'content',
		select: 'SELECT i.* FROM collection_items i JOIN collections c ON c.id = i.collection_id WHERE c.site_id = ?1',
		clear: 'DELETE FROM collection_items WHERE collection_id IN (SELECT id FROM collections WHERE site_id = ?1)',
		restore: 'replace'
	},
	{ name: 'collections', base: 'content', ...bySite('collections'), restore: 'replace' },
	{ name: 'menus', base: 'content', ...bySite('menus'), restore: 'replace' },
	{ name: 'media_folders', base: 'content', ...bySite('media_folders'), restore: 'replace' },
	{ name: 'media', base: 'content', ...bySite('media'), restore: 'replace' },
	{ name: 'redirects', base: 'content', ...bySite('redirects'), restore: 'replace' },
	{ name: 'not_found_paths', base: 'content', ...bySite('not_found_paths'), restore: 'replace' },
	{ name: 'inquiries', base: 'content', ...bySite('inquiries'), restore: 'replace' },
	{ name: 'comments', base: 'content', ...bySite('comments'), restore: 'replace' },
	{ name: 'products', base: 'content', ...bySite('products'), restore: 'replace' },
	// Commandes : gardées pour mémoire, jamais restaurées ; une restauration n'efface pas les ventes faites depuis.
	{ name: 'orders', base: 'content', select: 'SELECT * FROM orders WHERE site_id = ?1', restore: 'keep' },
	{ name: 'order_downloads', base: 'content', select: 'SELECT * FROM order_downloads WHERE site_id = ?1', restore: 'keep' },
	{ name: 'shop_settings', base: 'content', ...bySite('shop_settings'), restore: 'replace' },
	{ name: 'site_seo', base: 'content', ...bySite('site_seo'), restore: 'replace' },
	{ name: 'analytics_daily', base: 'content', ...bySite('analytics_daily'), restore: 'replace' },
	{ name: 'site_members', base: 'content', ...bySite('site_members'), restore: 'replace' },
	{ name: 'content_translations', base: 'content', ...bySite('content_translations'), restore: 'replace' },
	{ name: 'assistant_briefs', base: 'content', ...bySite('assistant_briefs'), restore: 'replace' },
	{ name: 'assistant_notes', base: 'content', ...bySite('assistant_notes'), restore: 'replace' },
	{ name: 'translation_slugs', base: 'content', ...bySite('translation_slugs'), restore: 'replace' },
	{ name: 'translation_settings', base: 'content', ...bySite('translation_settings'), restore: 'replace' },
	{ name: 'site_domains', base: 'content', select: 'SELECT * FROM site_domains WHERE site_id = ?1', restore: 'keep' },
	{ name: 'user', base: 'auth', select: 'SELECT * FROM user WHERE id IN', restore: 'merge' },
	{ name: 'account', base: 'auth', select: 'SELECT * FROM account WHERE userId IN', restore: 'merge' },
	{ name: 'twoFactor', base: 'auth', select: 'SELECT * FROM twoFactor WHERE userId IN', restore: 'merge' },
	{ name: 'totp_authenticators', base: 'auth', select: 'SELECT * FROM totp_authenticators WHERE user_id IN', restore: 'merge' }
];

export const TABLE_NAMES = BACKUP_TABLES.map((table) => table.name);

export function isBackupTable(name: string): boolean {
	return TABLE_NAMES.includes(name);
}
