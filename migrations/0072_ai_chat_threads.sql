-- ============================================
-- LIGHTFRAME — Fils de conversation multiples pour le chat IA du constructeur
--
-- page_chat_threads : une entrée par conversation sur une page (titre auto, dates),
--   permettant de garder un historique multi-fenêtres dans le panneau gauche de l'éditeur.
-- page_chat_messages.thread_id : rattache chaque message à son fil (NULL = ancien fil unique).
-- ============================================

CREATE TABLE IF NOT EXISTS page_chat_threads (
	id TEXT PRIMARY KEY,
	site_id TEXT NOT NULL,
	page_id TEXT NOT NULL,
	user_id TEXT NOT NULL,
	title TEXT NOT NULL DEFAULT '',
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_page_chat_threads_page ON page_chat_threads (site_id, page_id, updated_at DESC);

ALTER TABLE page_chat_messages ADD COLUMN thread_id TEXT;
CREATE INDEX IF NOT EXISTS idx_page_chat_messages_thread ON page_chat_messages (site_id, page_id, thread_id, created_at);
