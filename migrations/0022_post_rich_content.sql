-- ============================================
-- LIGHTFRAME — Texte riche des articles
--
-- posts.content_doc = corps de l'article tel que l'éditeur l'a structuré (document JSON :
--                     titres, listes, liens, images, citations, code). NULL : article
--                     d'avant l'éditeur riche, ou écrit en texte brut par l'API.
-- posts.content     = reste le texte seul de l'article (résumés, API, recherche).
-- ============================================

ALTER TABLE posts ADD COLUMN content_doc TEXT;
