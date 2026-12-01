-- ============================================
-- LIGHTFRAME — Retrait des liens d'aperçu
--
-- Un lien d'aperçu est signé, pas enregistré : il ne se retire pas un par un. Cette table garde,
-- par site, deux instants : `revoked_at`, dernier retrait de tous les liens, et
-- `assistant_revoked_at`, dernier retrait des seuls liens courts rendus aux assistants (quand on
-- en déconnecte un, les liens partagés à des personnes restent). Tout lien fabriqué avant
-- l'instant qui le concerne ne fonctionne plus.
-- Migration additive.
-- ============================================
CREATE TABLE IF NOT EXISTS preview_revocations (
  site_id TEXT PRIMARY KEY,
  revoked_at TEXT,
  assistant_revoked_at TEXT,
  revoked_by TEXT
);
