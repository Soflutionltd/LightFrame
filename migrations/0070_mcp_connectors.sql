-- LIGHTFRAME — Connecteurs MCP distants HTTP par site (connexions directes depuis l'instance du site).
-- Les jetons/clés API sont chiffrés AES-GCM dans la base D1 du site. Le propriétaire du site reste
-- seul responsable des services tiers branchés.

CREATE TABLE IF NOT EXISTS site_mcp_connectors (
  id TEXT PRIMARY KEY,
  site_id TEXT NOT NULL,
  slug TEXT NOT NULL,
  name TEXT NOT NULL,
  endpoint_url TEXT NOT NULL,
  auth_header TEXT NOT NULL DEFAULT 'Authorization',
  auth_prefix TEXT NOT NULL DEFAULT 'Bearer',
  secret_enc TEXT,
  secret_hint TEXT NOT NULL DEFAULT '',
  enabled INTEGER NOT NULL DEFAULT 1,
  last_status TEXT,
  last_error TEXT,
  last_checked_at TEXT,
  tool_count INTEGER NOT NULL DEFAULT 0,
  created_by TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(site_id, slug)
);

CREATE INDEX IF NOT EXISTS idx_site_mcp_connectors_site
  ON site_mcp_connectors (site_id, enabled, name);
