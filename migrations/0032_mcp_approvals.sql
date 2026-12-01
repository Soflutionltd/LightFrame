-- ============================================
-- LIGHTFRAME — Accords donnés dans l'administration aux mises en ligne d'un assistant IA
--
-- Un assistant connecté (MCP) ne met rien en ligne seul : l'outil crée une demande, la personne
-- l'ouvre dans l'administration avec sa session et accepte ou refuse, puis l'assistant rappelle
-- l'outil. La demande vaut pour un compte, un outil et exactement le contenu résumé, une seule fois.
--
-- summary : résumé rendu à l'assistant ; details : ce que la personne lit avant d'accepter (JSON).
-- status : pending (en attente), approved (acceptée), denied (refusée), used (déjà servie).
-- Migration additive.
-- ============================================

CREATE TABLE IF NOT EXISTS mcp_approvals (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  site_id TEXT NOT NULL,
  tool TEXT NOT NULL,
  request_hash TEXT NOT NULL,
  summary TEXT NOT NULL,
  details TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'denied', 'used')),
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  decided_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_mcp_approvals_user ON mcp_approvals (user_id, status, expires_at);
