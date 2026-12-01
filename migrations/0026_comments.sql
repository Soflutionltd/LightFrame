-- ============================================
-- LIGHTFRAME — Commentaires des articles
--
-- Laissés par des visiteurs (nom + e-mail, sans compte) ou par un membre du site qui répond
-- depuis l'administration. Un commentaire de visiteur attend la validation (`pending`) ;
-- il n'est affiché qu'une fois approuvé (`approved`). `spam` et `trash` restent visibles
-- dans l'administration jusqu'à leur suppression définitive.
--
-- author_email n'est jamais affiché sur le site. ip_hash (empreinte de l'adresse IP, jamais
-- l'adresse elle-même) sert seulement à limiter le nombre d'envois.
-- parent_id : réponse à un autre commentaire du même article (un seul niveau).
-- ============================================

CREATE TABLE IF NOT EXISTS comments (
  id           TEXT PRIMARY KEY,
  site_id      TEXT NOT NULL,
  post_id      TEXT NOT NULL,
  parent_id    TEXT,
  author_name  TEXT NOT NULL,
  author_email TEXT NOT NULL DEFAULT '',
  author_user  TEXT,
  content      TEXT NOT NULL,
  status       TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'spam', 'trash')),
  bot_check    TEXT NOT NULL DEFAULT 'skipped' CHECK (bot_check IN ('skipped', 'passed', 'unverified')),
  lang         TEXT NOT NULL DEFAULT '',
  ip_hash      TEXT NOT NULL DEFAULT '',
  created_at   TEXT NOT NULL,
  updated_at   TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_comments_post ON comments (post_id, status, created_at);
CREATE INDEX IF NOT EXISTS idx_comments_site ON comments (site_id, status, created_at);
CREATE INDEX IF NOT EXISTS idx_comments_ip ON comments (ip_hash, created_at);
