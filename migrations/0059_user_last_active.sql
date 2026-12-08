-- ============================================
-- LIGHTFRAME — Dernière activité durable des comptes (date + nature de l'action).
--
-- Auparavant la colonne « Dernière activité » des membres ne lisait que la table `session`,
-- effacée par Better Auth dès la déconnexion : un membre venant de se déconnecter affichait
-- donc « Jamais ». Ces deux colonnes gardent l'horodatage et la nature de la dernière action
-- au-delà de la déconnexion et de la rétention 6 mois du journal de sécurité.
-- ============================================

ALTER TABLE user ADD COLUMN last_active_at TEXT;
ALTER TABLE user ADD COLUMN last_activity_kind TEXT;

-- Reprise initiale depuis les sessions actives et le journal de sécurité existants.
UPDATE user
SET
  last_active_at = (
    SELECT MAX(ts) FROM (
      SELECT strftime('%Y-%m-%dT%H:%M:%fZ', updatedAt) AS ts
      FROM session
      WHERE session.userId = user.id AND updatedAt IS NOT NULL
      UNION ALL
      SELECT strftime('%Y-%m-%dT%H:%M:%fZ', created_at) AS ts
      FROM security_events
      WHERE security_events.user_id = user.id
        AND security_events.kind IN (
          'login_success',
          'twofa_enabled',
          'twofa_disabled',
          'password_changed',
          'email_changed',
          'sessions_revoked',
          'api_key_created',
          'api_key_revoked',
          'domain_changed',
          'preview_links_revoked',
          'site_ownership_transferred',
          'super_admin_transfer_requested',
          'super_admin_transfer_cancelled'
        )
    )
  ),
  last_activity_kind = CASE
    WHEN (
      SELECT MAX(strftime('%Y-%m-%dT%H:%M:%fZ', updatedAt))
      FROM session
      WHERE session.userId = user.id AND updatedAt IS NOT NULL
    ) IS NOT NULL
    AND (
      (
        SELECT MAX(strftime('%Y-%m-%dT%H:%M:%fZ', created_at))
        FROM security_events
        WHERE security_events.user_id = user.id
          AND security_events.kind IN (
            'login_success', 'twofa_enabled', 'twofa_disabled', 'password_changed',
            'email_changed', 'sessions_revoked', 'api_key_created', 'api_key_revoked',
            'domain_changed', 'preview_links_revoked', 'site_ownership_transferred',
            'super_admin_transfer_requested', 'super_admin_transfer_cancelled'
          )
      ) IS NULL
      OR (
        SELECT MAX(strftime('%Y-%m-%dT%H:%M:%fZ', updatedAt))
        FROM session
        WHERE session.userId = user.id AND updatedAt IS NOT NULL
      ) > (
        SELECT MAX(strftime('%Y-%m-%dT%H:%M:%fZ', created_at))
        FROM security_events
        WHERE security_events.user_id = user.id
          AND security_events.kind IN (
            'login_success', 'twofa_enabled', 'twofa_disabled', 'password_changed',
            'email_changed', 'sessions_revoked', 'api_key_created', 'api_key_revoked',
            'domain_changed', 'preview_links_revoked', 'site_ownership_transferred',
            'super_admin_transfer_requested', 'super_admin_transfer_cancelled'
          )
      )
    )
    THEN 'session'
    ELSE (
      SELECT CASE kind
        WHEN 'login_success' THEN 'login'
        WHEN 'twofa_enabled' THEN 'twofa_updated'
        WHEN 'twofa_disabled' THEN 'twofa_updated'
        WHEN 'password_changed' THEN 'password_changed'
        WHEN 'email_changed' THEN 'email_changed'
        WHEN 'sessions_revoked' THEN 'sessions_revoked'
        WHEN 'api_key_created' THEN 'security_updated'
        WHEN 'api_key_revoked' THEN 'security_updated'
        WHEN 'domain_changed' THEN 'domain_updated'
        WHEN 'preview_links_revoked' THEN 'security_updated'
        WHEN 'site_ownership_transferred' THEN 'members_updated'
        WHEN 'super_admin_transfer_requested' THEN 'members_updated'
        WHEN 'super_admin_transfer_cancelled' THEN 'members_updated'
        ELSE 'login'
      END
      FROM security_events
      WHERE security_events.user_id = user.id
        AND security_events.kind IN (
          'login_success', 'twofa_enabled', 'twofa_disabled', 'password_changed',
          'email_changed', 'sessions_revoked', 'api_key_created', 'api_key_revoked',
          'domain_changed', 'preview_links_revoked', 'site_ownership_transferred',
          'super_admin_transfer_requested', 'super_admin_transfer_cancelled'
        )
      ORDER BY strftime('%Y-%m-%dT%H:%M:%fZ', created_at) DESC
      LIMIT 1
    )
  END
WHERE last_active_at IS NULL;
