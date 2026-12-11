-- ============================================
-- LIGHTFRAME — Vérification d'adresse e-mail obligatoire à la création de compte
--
-- Les comptes créés avant cette mise à jour sont marqués comme vérifiés afin de ne
-- bloquer aucun membre déjà actif ; seuls les nouveaux comptes doivent saisir le
-- code à 6 chiffres reçu par e-mail (quand un transport e-mail est configuré).
-- ============================================

UPDATE user SET emailVerified = 1 WHERE emailVerified = 0;
