-- ============================================
-- LIGHTFRAME — Commentaires sur les pages
--
-- Une personne du site ou un assistant IA laisse une remarque sur une page, accrochée à un bloc
-- (block_id) ou à la page entière (block_id NULL). Une remarque ouvre un fil : les réponses portent
-- son identifiant dans parent_id. Un fil se règle d'un coup (resolved_at sur la remarque de tête).
-- author_kind : 'member' (compte du site) ou 'assistant' (assistant IA, connecté par author_id).
-- Le nom affiché est gardé avec le commentaire : il reste lisible si le compte disparaît.
-- Migration additive.
-- ============================================
CREATE TABLE IF NOT EXISTS page_comments (
  id TEXT PRIMARY KEY,
  site_id TEXT NOT NULL,
  page_id TEXT NOT NULL,
  block_id TEXT,
  parent_id TEXT,
  author_id TEXT,
  author_name TEXT NOT NULL,
  author_kind TEXT NOT NULL DEFAULT 'member',
  body TEXT NOT NULL,
  created_at TEXT NOT NULL,
  resolved_at TEXT,
  resolved_by TEXT
);

CREATE INDEX IF NOT EXISTS idx_page_comments_page ON page_comments (page_id, created_at);
CREATE INDEX IF NOT EXISTS idx_page_comments_site ON page_comments (site_id);
