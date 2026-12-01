-- ============================================
-- LIGHTFRAME — Publication programmée des pages
--
-- pages.publish_at = date (ISO, UTC) à laquelle le brouillon sera mis en ligne ; NULL sans
--                    programmation. Toute publication, programmée ou non, l'efface.
-- pages.publish_by = compte qui a programmé : la version publiée lui est attribuée.
--
-- Un article programmé n'a pas besoin de colonne : il est en ligne (`status = 'published'`)
-- avec une date de publication future, et le site public ne l'affiche qu'à partir d'elle.
-- ============================================

ALTER TABLE pages ADD COLUMN publish_at TEXT;
ALTER TABLE pages ADD COLUMN publish_by TEXT;

CREATE INDEX IF NOT EXISTS idx_pages_publish_at ON pages (publish_at) WHERE publish_at IS NOT NULL;
-- Articles parus depuis le dernier passage du déclencheur (IndexNow), sans parcourir toute la table.
CREATE INDEX IF NOT EXISTS idx_posts_published_at ON posts (published_at) WHERE status = 'published';
