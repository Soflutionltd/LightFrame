-- ============================================
-- LIGHTFRAME — Suivi des tokens mis en cache (Prompt Caching) dans le chat IA.
-- Permet de calculer le coût réel (lecture cache -90 % à -95 % selon le modèle)
-- au lieu de facturer les tokens en cache au plein tarif.
-- ============================================

ALTER TABLE page_chat_messages ADD COLUMN cache_read_tokens INTEGER NOT NULL DEFAULT 0;
ALTER TABLE page_chat_messages ADD COLUMN cache_write_tokens INTEGER NOT NULL DEFAULT 0;
