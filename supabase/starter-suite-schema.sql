-- ============================================
-- STARTER SUITE - Schema Supabase
-- Suite d'outils SaaS pour WordPress
-- ============================================

-- ============================================
-- 1. EXTENSIONS
-- ============================================

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- ============================================
-- 2. ENUMS
-- ============================================

CREATE TYPE billing_cycle AS ENUM ('monthly', 'yearly');
CREATE TYPE subscription_status AS ENUM ('active', 'canceled', 'past_due', 'trialing');
CREATE TYPE org_role AS ENUM ('owner', 'admin', 'member');
CREATE TYPE app_category AS ENUM ('wordpress', 'saas', 'tool');
CREATE TYPE site_status AS ENUM ('draft', 'deploying', 'live', 'paused', 'error');

-- ============================================
-- 3. TABLES PRINCIPALES
-- ============================================

-- Apps disponibles dans la suite
CREATE TABLE apps (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  slug TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  description TEXT,
  category app_category NOT NULL DEFAULT 'wordpress',
  icon_url TEXT,
  monthly_price INTEGER NOT NULL DEFAULT 0, -- en centimes
  yearly_price INTEGER NOT NULL DEFAULT 0,  -- en centimes
  is_active BOOLEAN NOT NULL DEFAULT true,
  features JSONB DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Plans/Forfaits
CREATE TABLE plans (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  slug TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  description TEXT,
  monthly_price INTEGER NOT NULL DEFAULT 0,
  yearly_price INTEGER NOT NULL DEFAULT 0,
  max_apps INTEGER, -- NULL = illimité
  max_sites INTEGER, -- NULL = illimité
  max_members INTEGER DEFAULT 1,
  features JSONB DEFAULT '[]'::jsonb,
  is_active BOOLEAN NOT NULL DEFAULT true,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Apps incluses dans chaque plan
CREATE TABLE plan_apps (
  plan_id UUID NOT NULL REFERENCES plans(id) ON DELETE CASCADE,
  app_id UUID NOT NULL REFERENCES apps(id) ON DELETE CASCADE,
  PRIMARY KEY (plan_id, app_id)
);

-- Organisations (agences, freelances, clients)
CREATE TABLE organizations (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  name TEXT NOT NULL,
  slug TEXT UNIQUE NOT NULL,
  owner_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  logo_url TEXT,
  website TEXT,
  billing_email TEXT,
  metadata JSONB DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Membres d'une organisation
CREATE TABLE organization_members (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role org_role NOT NULL DEFAULT 'member',
  invited_by UUID REFERENCES auth.users(id),
  invited_at TIMESTAMPTZ,
  joined_at TIMESTAMPTZ DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (organization_id, user_id)
);

-- Abonnements
CREATE TABLE subscriptions (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  plan_id UUID REFERENCES plans(id) ON DELETE SET NULL,
  billing_cycle billing_cycle NOT NULL DEFAULT 'monthly',
  status subscription_status NOT NULL DEFAULT 'trialing',
  current_period_start TIMESTAMPTZ NOT NULL DEFAULT now(),
  current_period_end TIMESTAMPTZ NOT NULL DEFAULT (now() + INTERVAL '30 days'),
  trial_end TIMESTAMPTZ,
  cancel_at TIMESTAMPTZ,
  canceled_at TIMESTAMPTZ,
  stripe_subscription_id TEXT UNIQUE,
  stripe_customer_id TEXT,
  stripe_price_id TEXT,
  metadata JSONB DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Apps individuelles ajoutées hors plan (à la carte)
CREATE TABLE subscription_apps (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  subscription_id UUID NOT NULL REFERENCES subscriptions(id) ON DELETE CASCADE,
  app_id UUID NOT NULL REFERENCES apps(id) ON DELETE CASCADE,
  added_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  stripe_subscription_item_id TEXT,
  UNIQUE (subscription_id, app_id)
);

-- ============================================
-- 4. TABLES MÉTIER (avec app_id)
-- ============================================

-- Sites WordPress (starter-builder)
CREATE TABLE sites (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  app_id UUID NOT NULL REFERENCES apps(id) ON DELETE RESTRICT,
  name TEXT NOT NULL,
  slug TEXT NOT NULL,
  domain TEXT,
  custom_domain TEXT,
  template_id UUID,
  status site_status NOT NULL DEFAULT 'draft',
  wp_version TEXT DEFAULT '6.4',
  php_version TEXT DEFAULT '8.2',
  server_region TEXT DEFAULT 'eu-west',
  ssl_enabled BOOLEAN NOT NULL DEFAULT true,
  settings JSONB DEFAULT '{}'::jsonb,
  metadata JSONB DEFAULT '{}'::jsonb,
  last_deployed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (organization_id, slug)
);

-- Templates de sites
CREATE TABLE templates (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  app_id UUID NOT NULL REFERENCES apps(id) ON DELETE RESTRICT,
  name TEXT NOT NULL,
  slug TEXT UNIQUE NOT NULL,
  description TEXT,
  thumbnail_url TEXT,
  preview_url TEXT,
  category TEXT NOT NULL DEFAULT 'general',
  tags TEXT[] DEFAULT '{}',
  is_public BOOLEAN NOT NULL DEFAULT false,
  is_premium BOOLEAN NOT NULL DEFAULT false,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  download_count INTEGER NOT NULL DEFAULT 0,
  rating DECIMAL(2,1) DEFAULT 0,
  metadata JSONB DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Deployments / Historique des déploiements
CREATE TABLE deployments (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  site_id UUID NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
  app_id UUID NOT NULL REFERENCES apps(id) ON DELETE RESTRICT,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending', -- pending, building, deploying, success, failed
  version TEXT,
  commit_sha TEXT,
  build_logs TEXT,
  duration_ms INTEGER,
  triggered_by UUID REFERENCES auth.users(id),
  error_message TEXT,
  metadata JSONB DEFAULT '{}'::jsonb,
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Chat widgets (starter-chat) - préparé pour le futur
CREATE TABLE chat_widgets (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  app_id UUID NOT NULL REFERENCES apps(id) ON DELETE RESTRICT,
  site_id UUID REFERENCES sites(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  domain TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT true,
  settings JSONB DEFAULT '{
    "position": "bottom-right",
    "primary_color": "#0066ff",
    "welcome_message": "Bonjour ! Comment puis-je vous aider ?",
    "offline_message": "Nous sommes hors ligne. Laissez-nous un message !",
    "show_branding": true
  }'::jsonb,
  business_hours JSONB DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Messages de chat
CREATE TABLE chat_messages (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  widget_id UUID NOT NULL REFERENCES chat_widgets(id) ON DELETE CASCADE,
  app_id UUID NOT NULL REFERENCES apps(id) ON DELETE RESTRICT,
  conversation_id UUID NOT NULL,
  sender_type TEXT NOT NULL, -- 'visitor', 'agent', 'bot'
  sender_id TEXT, -- user_id si agent, visitor_id si visitor
  content TEXT NOT NULL,
  attachments JSONB DEFAULT '[]'::jsonb,
  metadata JSONB DEFAULT '{}'::jsonb,
  read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Index pour les messages
CREATE INDEX idx_chat_messages_conversation ON chat_messages(conversation_id, created_at);
CREATE INDEX idx_chat_messages_widget ON chat_messages(widget_id, created_at);

-- ============================================
-- 5. INDEXES
-- ============================================

CREATE INDEX idx_organizations_owner ON organizations(owner_id);
CREATE INDEX idx_organization_members_user ON organization_members(user_id);
CREATE INDEX idx_organization_members_org ON organization_members(organization_id);
CREATE INDEX idx_subscriptions_org ON subscriptions(organization_id);
CREATE INDEX idx_subscriptions_status ON subscriptions(status);
CREATE INDEX idx_sites_org ON sites(organization_id);
CREATE INDEX idx_sites_app ON sites(app_id);
CREATE INDEX idx_sites_status ON sites(status);
CREATE INDEX idx_templates_app ON templates(app_id);
CREATE INDEX idx_templates_public ON templates(is_public) WHERE is_public = true;
CREATE INDEX idx_deployments_site ON deployments(site_id);
CREATE INDEX idx_chat_widgets_org ON chat_widgets(organization_id);

-- ============================================
-- 6. FONCTIONS HELPER
-- ============================================

-- Vérifie si un user a accès à une app spécifique
CREATE OR REPLACE FUNCTION has_app_access(p_user_id UUID, p_app_slug TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
STABLE
AS $$
DECLARE
  v_has_access BOOLEAN := false;
BEGIN
  SELECT EXISTS (
    -- Accès via le plan de l'organisation
    SELECT 1
    FROM organization_members om
    JOIN organizations o ON o.id = om.organization_id
    JOIN subscriptions s ON s.organization_id = o.id
    JOIN plan_apps pa ON pa.plan_id = s.plan_id
    JOIN apps a ON a.id = pa.app_id
    WHERE om.user_id = p_user_id
      AND a.slug = p_app_slug
      AND a.is_active = true
      AND s.status IN ('active', 'trialing')
      AND s.current_period_end > now()
    
    UNION
    
    -- Accès via app individuelle (à la carte)
    SELECT 1
    FROM organization_members om
    JOIN organizations o ON o.id = om.organization_id
    JOIN subscriptions s ON s.organization_id = o.id
    JOIN subscription_apps sa ON sa.subscription_id = s.id
    JOIN apps a ON a.id = sa.app_id
    WHERE om.user_id = p_user_id
      AND a.slug = p_app_slug
      AND a.is_active = true
      AND s.status IN ('active', 'trialing')
      AND s.current_period_end > now()
  ) INTO v_has_access;
  
  RETURN v_has_access;
END;
$$;

-- Récupère l'organization_id d'un user (première org ou celle par défaut)
CREATE OR REPLACE FUNCTION get_user_organization(p_user_id UUID)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
STABLE
AS $$
DECLARE
  v_org_id UUID;
BEGIN
  -- Prend l'organisation dont l'user est owner, sinon la première
  SELECT o.id INTO v_org_id
  FROM organizations o
  LEFT JOIN organization_members om ON om.organization_id = o.id AND om.user_id = p_user_id
  WHERE o.owner_id = p_user_id OR om.user_id = p_user_id
  ORDER BY (o.owner_id = p_user_id) DESC, o.created_at ASC
  LIMIT 1;
  
  RETURN v_org_id;
END;
$$;

-- Vérifie le rôle d'un user dans une organisation
CREATE OR REPLACE FUNCTION get_user_role(p_user_id UUID, p_org_id UUID)
RETURNS org_role
LANGUAGE plpgsql
SECURITY DEFINER
STABLE
AS $$
DECLARE
  v_role org_role;
BEGIN
  -- Owner via organizations table
  IF EXISTS (SELECT 1 FROM organizations WHERE id = p_org_id AND owner_id = p_user_id) THEN
    RETURN 'owner'::org_role;
  END IF;
  
  -- Role via membership
  SELECT role INTO v_role
  FROM organization_members
  WHERE organization_id = p_org_id AND user_id = p_user_id;
  
  RETURN v_role;
END;
$$;

-- ============================================
-- 7. VUES
-- ============================================

-- Vue des apps accessibles par un user
CREATE OR REPLACE VIEW user_accessible_apps AS
SELECT DISTINCT
  om.user_id,
  o.id AS organization_id,
  o.name AS organization_name,
  a.id AS app_id,
  a.slug AS app_slug,
  a.name AS app_name,
  a.category,
  a.icon_url,
  s.status AS subscription_status,
  s.current_period_end,
  CASE 
    WHEN pa.app_id IS NOT NULL THEN 'plan'
    ELSE 'addon'
  END AS access_type,
  p.name AS plan_name
FROM organization_members om
JOIN organizations o ON o.id = om.organization_id
JOIN subscriptions s ON s.organization_id = o.id
LEFT JOIN plan_apps pa ON pa.plan_id = s.plan_id
LEFT JOIN subscription_apps sa ON sa.subscription_id = s.id
JOIN apps a ON (a.id = pa.app_id OR a.id = sa.app_id)
LEFT JOIN plans p ON p.id = s.plan_id
WHERE a.is_active = true
  AND s.status IN ('active', 'trialing')
  AND s.current_period_end > now()

UNION

-- Ajouter les owners qui ne sont pas dans organization_members
SELECT DISTINCT
  o.owner_id AS user_id,
  o.id AS organization_id,
  o.name AS organization_name,
  a.id AS app_id,
  a.slug AS app_slug,
  a.name AS app_name,
  a.category,
  a.icon_url,
  s.status AS subscription_status,
  s.current_period_end,
  CASE 
    WHEN pa.app_id IS NOT NULL THEN 'plan'
    ELSE 'addon'
  END AS access_type,
  p.name AS plan_name
FROM organizations o
JOIN subscriptions s ON s.organization_id = o.id
LEFT JOIN plan_apps pa ON pa.plan_id = s.plan_id
LEFT JOIN subscription_apps sa ON sa.subscription_id = s.id
JOIN apps a ON (a.id = pa.app_id OR a.id = sa.app_id)
LEFT JOIN plans p ON p.id = s.plan_id
WHERE a.is_active = true
  AND s.status IN ('active', 'trialing')
  AND s.current_period_end > now();

-- Vue résumé des organisations avec leur abonnement
CREATE OR REPLACE VIEW organization_summary AS
SELECT 
  o.id,
  o.name,
  o.slug,
  o.owner_id,
  o.created_at,
  s.id AS subscription_id,
  s.status AS subscription_status,
  s.billing_cycle,
  s.current_period_end,
  p.name AS plan_name,
  p.slug AS plan_slug,
  (SELECT COUNT(*) FROM organization_members WHERE organization_id = o.id) + 1 AS member_count,
  (SELECT COUNT(*) FROM sites WHERE organization_id = o.id) AS site_count
FROM organizations o
LEFT JOIN subscriptions s ON s.organization_id = o.id
LEFT JOIN plans p ON p.id = s.plan_id;

-- ============================================
-- 8. RLS POLICIES
-- ============================================

ALTER TABLE apps ENABLE ROW LEVEL SECURITY;
ALTER TABLE plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE plan_apps ENABLE ROW LEVEL SECURITY;
ALTER TABLE organizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE organization_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE subscription_apps ENABLE ROW LEVEL SECURITY;
ALTER TABLE sites ENABLE ROW LEVEL SECURITY;
ALTER TABLE templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE deployments ENABLE ROW LEVEL SECURITY;
ALTER TABLE chat_widgets ENABLE ROW LEVEL SECURITY;
ALTER TABLE chat_messages ENABLE ROW LEVEL SECURITY;

-- APPS (lecture publique pour les apps actives)
CREATE POLICY "Apps are viewable by everyone" ON apps
  FOR SELECT USING (is_active = true);

-- PLANS (lecture publique pour les plans actifs)
CREATE POLICY "Plans are viewable by everyone" ON plans
  FOR SELECT USING (is_active = true);

-- PLAN_APPS (lecture publique)
CREATE POLICY "Plan apps are viewable by everyone" ON plan_apps
  FOR SELECT USING (true);

-- ORGANIZATIONS
CREATE POLICY "Users can view their organizations" ON organizations
  FOR SELECT USING (
    owner_id = auth.uid() OR
    id IN (SELECT organization_id FROM organization_members WHERE user_id = auth.uid())
  );

CREATE POLICY "Users can create organizations" ON organizations
  FOR INSERT WITH CHECK (owner_id = auth.uid());

CREATE POLICY "Owners can update their organizations" ON organizations
  FOR UPDATE USING (owner_id = auth.uid());

CREATE POLICY "Owners can delete their organizations" ON organizations
  FOR DELETE USING (owner_id = auth.uid());

-- ORGANIZATION_MEMBERS
CREATE POLICY "Members can view their org members" ON organization_members
  FOR SELECT USING (
    organization_id IN (
      SELECT id FROM organizations WHERE owner_id = auth.uid()
      UNION
      SELECT organization_id FROM organization_members WHERE user_id = auth.uid()
    )
  );

CREATE POLICY "Owners and admins can manage members" ON organization_members
  FOR ALL USING (
    organization_id IN (
      SELECT id FROM organizations WHERE owner_id = auth.uid()
    ) OR
    organization_id IN (
      SELECT organization_id FROM organization_members 
      WHERE user_id = auth.uid() AND role IN ('owner', 'admin')
    )
  );

-- SUBSCRIPTIONS
CREATE POLICY "Users can view their org subscriptions" ON subscriptions
  FOR SELECT USING (
    organization_id IN (
      SELECT id FROM organizations WHERE owner_id = auth.uid()
      UNION
      SELECT organization_id FROM organization_members WHERE user_id = auth.uid()
    )
  );

CREATE POLICY "Owners can manage subscriptions" ON subscriptions
  FOR ALL USING (
    organization_id IN (SELECT id FROM organizations WHERE owner_id = auth.uid())
  );

-- SUBSCRIPTION_APPS
CREATE POLICY "Users can view their subscription apps" ON subscription_apps
  FOR SELECT USING (
    subscription_id IN (
      SELECT s.id FROM subscriptions s
      JOIN organizations o ON o.id = s.organization_id
      WHERE o.owner_id = auth.uid()
      UNION
      SELECT s.id FROM subscriptions s
      JOIN organization_members om ON om.organization_id = s.organization_id
      WHERE om.user_id = auth.uid()
    )
  );

-- SITES (avec vérification app_id)
CREATE POLICY "Users can view their org sites" ON sites
  FOR SELECT USING (
    organization_id IN (
      SELECT id FROM organizations WHERE owner_id = auth.uid()
      UNION
      SELECT organization_id FROM organization_members WHERE user_id = auth.uid()
    )
    AND has_app_access(auth.uid(), 'starter-builder')
  );

CREATE POLICY "Users can create sites" ON sites
  FOR INSERT WITH CHECK (
    organization_id IN (
      SELECT id FROM organizations WHERE owner_id = auth.uid()
      UNION
      SELECT organization_id FROM organization_members WHERE user_id = auth.uid() AND role IN ('owner', 'admin')
    )
    AND has_app_access(auth.uid(), 'starter-builder')
  );

CREATE POLICY "Users can update their sites" ON sites
  FOR UPDATE USING (
    organization_id IN (
      SELECT id FROM organizations WHERE owner_id = auth.uid()
      UNION
      SELECT organization_id FROM organization_members WHERE user_id = auth.uid() AND role IN ('owner', 'admin')
    )
    AND has_app_access(auth.uid(), 'starter-builder')
  );

CREATE POLICY "Users can delete their sites" ON sites
  FOR DELETE USING (
    organization_id IN (
      SELECT id FROM organizations WHERE owner_id = auth.uid()
      UNION
      SELECT organization_id FROM organization_members WHERE user_id = auth.uid() AND role IN ('owner', 'admin')
    )
    AND has_app_access(auth.uid(), 'starter-builder')
  );

-- TEMPLATES
CREATE POLICY "Public templates are viewable by everyone" ON templates
  FOR SELECT USING (is_public = true);

CREATE POLICY "Users can view org templates" ON templates
  FOR SELECT USING (
    created_by = auth.uid() OR
    is_public = true
  );

CREATE POLICY "Users can create templates" ON templates
  FOR INSERT WITH CHECK (created_by = auth.uid());

CREATE POLICY "Users can update their templates" ON templates
  FOR UPDATE USING (created_by = auth.uid());

-- DEPLOYMENTS
CREATE POLICY "Users can view their deployments" ON deployments
  FOR SELECT USING (
    organization_id IN (
      SELECT id FROM organizations WHERE owner_id = auth.uid()
      UNION
      SELECT organization_id FROM organization_members WHERE user_id = auth.uid()
    )
  );

-- CHAT_WIDGETS
CREATE POLICY "Users can view their chat widgets" ON chat_widgets
  FOR SELECT USING (
    organization_id IN (
      SELECT id FROM organizations WHERE owner_id = auth.uid()
      UNION
      SELECT organization_id FROM organization_members WHERE user_id = auth.uid()
    )
    AND has_app_access(auth.uid(), 'starter-chat')
  );

CREATE POLICY "Users can manage their chat widgets" ON chat_widgets
  FOR ALL USING (
    organization_id IN (
      SELECT id FROM organizations WHERE owner_id = auth.uid()
      UNION
      SELECT organization_id FROM organization_members WHERE user_id = auth.uid() AND role IN ('owner', 'admin')
    )
    AND has_app_access(auth.uid(), 'starter-chat')
  );

-- CHAT_MESSAGES (accès via widget)
CREATE POLICY "Users can view messages of their widgets" ON chat_messages
  FOR SELECT USING (
    widget_id IN (
      SELECT id FROM chat_widgets WHERE organization_id IN (
        SELECT id FROM organizations WHERE owner_id = auth.uid()
        UNION
        SELECT organization_id FROM organization_members WHERE user_id = auth.uid()
      )
    )
  );

-- ============================================
-- 9. TRIGGERS
-- ============================================

-- Fonction pour mettre à jour updated_at
CREATE OR REPLACE FUNCTION update_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Triggers updated_at
CREATE TRIGGER update_apps_updated_at
  BEFORE UPDATE ON apps
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

CREATE TRIGGER update_organizations_updated_at
  BEFORE UPDATE ON organizations
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

CREATE TRIGGER update_subscriptions_updated_at
  BEFORE UPDATE ON subscriptions
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

CREATE TRIGGER update_sites_updated_at
  BEFORE UPDATE ON sites
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

CREATE TRIGGER update_templates_updated_at
  BEFORE UPDATE ON templates
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

CREATE TRIGGER update_chat_widgets_updated_at
  BEFORE UPDATE ON chat_widgets
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

-- Ajouter automatiquement le owner comme membre
CREATE OR REPLACE FUNCTION add_owner_as_member()
RETURNS TRIGGER AS $$
BEGIN
  INSERT INTO organization_members (organization_id, user_id, role, joined_at)
  VALUES (NEW.id, NEW.owner_id, 'owner', now())
  ON CONFLICT (organization_id, user_id) DO NOTHING;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER add_owner_as_member_trigger
  AFTER INSERT ON organizations
  FOR EACH ROW EXECUTE FUNCTION add_owner_as_member();

-- ============================================
-- 10. SEED DATA
-- ============================================

-- Apps
INSERT INTO apps (slug, name, description, category, monthly_price, yearly_price, is_active, features) VALUES
  (
    'starter-builder',
    'Starter Builder',
    'Builder et starter de sites WordPress. Templates, clonage, déploiement en un clic.',
    'wordpress',
    1900,  -- 19€
    15900, -- 159€ (économie de 2 mois)
    true,
    '["Templates premium", "Clonage de sites", "Déploiement automatique", "SSL gratuit", "Backups quotidiens"]'::jsonb
  ),
  (
    'starter-chat',
    'Starter Chat',
    'Widget de chat moderne pour vos sites WordPress. Support client en temps réel.',
    'wordpress',
    900,   -- 9€
    7900,  -- 79€
    false, -- Pas encore actif
    '["Chat en temps réel", "Chatbot personnalisable", "Historique illimité", "Intégration WordPress", "Apps mobile"]'::jsonb
  ),
  (
    'starter-forms',
    'Starter Forms',
    'Formulaires avancés avec logique conditionnelle et intégrations.',
    'wordpress',
    900,
    7900,
    false,
    '["Formulaires illimités", "Logique conditionnelle", "Intégrations CRM", "Anti-spam", "Exports CSV"]'::jsonb
  ),
  (
    'starter-seo',
    'Starter SEO',
    'Outils SEO avancés pour WordPress. Audit, optimisation, suivi de positions.',
    'wordpress',
    1400,
    11900,
    false,
    '["Audit SEO automatique", "Suivi de positions", "Analyse concurrents", "Suggestions IA", "Rapports clients"]'::jsonb
  );

-- Plans
INSERT INTO plans (slug, name, description, monthly_price, yearly_price, max_apps, max_sites, max_members, sort_order, features) VALUES
  (
    'starter',
    'Starter',
    'Parfait pour débuter. 1 app au choix.',
    1900,   -- 19€
    15900,  -- 159€
    1,
    3,
    1,
    1,
    '["1 app au choix", "3 sites max", "Support email", "Mises à jour incluses"]'::jsonb
  ),
  (
    'pro',
    'Pro',
    'Pour les freelances. Accès à 3 apps.',
    4900,   -- 49€
    41900,  -- 419€
    3,
    10,
    3,
    2,
    '["3 apps au choix", "10 sites max", "3 membres", "Support prioritaire", "Domaines personnalisés"]'::jsonb
  ),
  (
    'agency',
    'Agency',
    'Pour les agences. Toutes les apps, sites illimités.',
    9900,   -- 99€
    83900,  -- 839€
    NULL,   -- Illimité
    NULL,   -- Illimité
    10,
    3,
    '["Toutes les apps", "Sites illimités", "10 membres", "Support dédié", "White label", "API access"]'::jsonb
  );

-- Plan Apps (quelles apps sont incluses dans le plan Agency par défaut)
-- Note: Pour Starter et Pro, les apps sont choisies par l'utilisateur via subscription_apps
INSERT INTO plan_apps (plan_id, app_id)
SELECT p.id, a.id
FROM plans p, apps a
WHERE p.slug = 'agency' AND a.is_active = true;

-- ============================================
-- 11. GRANTS (pour l'API)
-- ============================================

-- Accès en lecture sur les vues
GRANT SELECT ON user_accessible_apps TO authenticated;
GRANT SELECT ON organization_summary TO authenticated;

-- ============================================
-- FIN DU SCHEMA
-- ============================================

COMMENT ON TABLE apps IS 'Applications disponibles dans la suite Starter';
COMMENT ON TABLE plans IS 'Plans d''abonnement disponibles';
COMMENT ON TABLE organizations IS 'Organisations (agences, freelances, clients)';
COMMENT ON TABLE subscriptions IS 'Abonnements actifs des organisations';
COMMENT ON TABLE sites IS 'Sites WordPress créés via Starter Builder';
COMMENT ON TABLE templates IS 'Templates de sites disponibles';
COMMENT ON TABLE chat_widgets IS 'Widgets de chat Starter Chat';
COMMENT ON FUNCTION has_app_access IS 'Vérifie si un utilisateur a accès à une application spécifique';
