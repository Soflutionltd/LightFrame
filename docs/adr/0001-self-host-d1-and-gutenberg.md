# ADR 0001 — Modèle self-host (D1 primaire) + adaptation Gutenberg

Statut : **accepté** — 2026-06

> **Avenant du 2026-12-04** : l'adaptateur Supabase est retiré du code (client, adaptateur,
> replis, dépendance `@supabase/supabase-js`, schémas `supabase/`). D1 et R2 sont la seule source
> de données ; sans liaison D1, l'administration tourne en démonstration locale. Les points 1 et 6
> ci-dessous qui parlent de Supabase décrivent l'état de 2026-06.
Contexte : LightFrame vise un « WordPress-killer » open source, déployable gratuitement
par l'utilisateur sur **son** Cloudflare (modèle B), plus puissant et plus léger que WordPress.

---

## 1. Décision : D1 comme store primaire (self-host)

### Problème
L'archi précédente faisait de **Supabase Cloud la source de vérité** et de **D1 un simple
cache edge en lecture seule** (`syncToD1`). Ce modèle (SaaS) **empêche le self-host** : un
utilisateur qui clone le repo doit créer un compte Supabase + configurer des clés → friction
rédhibitoire, incompatible avec « télécharge → déploie → c'est parti ».

### Choix
- **D1 (SQLite à l'edge) devient le store primaire en lecture ET écriture.**
- **Supabase devient un adaptateur optionnel** (dev / mode SaaS hébergé).
- Médias : **R2** (binaires) + métadonnées dans D1.
- Auth : inchangé (Better Auth sur D1 via Kysely).

### Pourquoi
- Gratuit (free tier Cloudflare) = le plus gros levier d'adoption d'un OSS grand public.
- Aligné Cloudflare (Pages + D1 + R2), edge, rapide.
- Mono-base SQLite = simplicité d'install « façon MySQL bundled » de WordPress.
- Ghost (le « WordPress moderne ») n'a jamais pu offrir un self-host gratuit (VPS+MySQL requis) :
  notre pari edge est *plus accessible*.

### Conséquences
- L'accès données passe **côté serveur** (`load` / actions / `/api`) : D1 n'est pas accessible
  au navigateur. C'est aussi le bon pattern SvelteKit (load + form actions).
- Le client (navigateur) garde Supabase via `$lib/db` (proxies) tant que le mode SaaS existe.
- Le serveur utilise `$lib/db/server` → `getServerDb(platform)` / `getServerStorage(platform)`
  qui choisissent D1+R2 si binding présent, sinon Supabase.

### Implémenté dans cette itération (additif, non-breaking — `$lib/db` n'était importé nulle part)
- `migrations/0001_init.sql` — schéma SQLite portable (toutes les tables contenu + artworks).
- `src/lib/db/d1-adapter.ts` — adapter **read/write** complet (sites, pages, posts, collections, menus).
- `src/lib/db/server.ts` — resolver serveur (D1 prioritaire, repli Supabase).
- `src/lib/db/index.ts` — clarifie le split client (Supabase) / serveur (`$lib/db/server`).
- `src/app.d.ts` — type `App.Platform.env` (D1/R2) + corrige les erreurs `D1Database` préexistantes.

### Reste à faire (prochaines sessions)
1. **Brancher l'admin** (pages liste + éditeurs) sur `getServerDb` via `load` + form actions.
2. **Brancher le rendu public** `/sites/[slug]` sur `getServerDb` (lecture D1).
3. **Médias → R2** : binding `MEDIA_BUCKET` + `MEDIA_PUBLIC_URL` (wrangler) + upload via action.
4. **Seed/onboarding** : wizard premier lancement (créer admin + 1er site) sur D1.
5. **Deploy 1-clic** : bouton « Deploy to Cloudflare » (provisionne Pages + D1 + R2 + migrations).
6. Retirer la dépendance Supabase du cœur OSS (la garder comme adaptateur optionnel).

---

## 2. Adaptation Gutenberg (s'inspirer du meilleur, en plus léger)

Référence : `WordPress/gutenberg` (block API, theme.json v3, block supports, bindings).
On **n'importe pas** PHP/Ember/REST ; on garde Svelte 5 (plus rapide). On **adapte les concepts**.

| Concept Gutenberg | Ce que c'est | État LightFrame | Adaptation à faire |
|---|---|---|---|
| **block.json** (métadonnées déclaratives) | Enregistrement canonique : category, attributes, supports, assets | `WidgetDefinition` (registry) — proche | Formaliser un manifeste déclaratif par widget ; charger le CSS du widget **seulement s'il est présent** (Svelte scoped le fait déjà au rendu) |
| **Block supports** | `supports:{spacing,color,typography,dimensions,align,layout}` → génère l'UI + classes/styles sur le wrapper | styles ad-hoc `Record<string,string>` + `stylesSchema` | **Contrat `supports` standardisé** mappé sur les **design tokens** → mêmes contrôles (espacement/couleur/typo) sur tous les widgets sans recoder un panneau par widget. **Gros gain de cohérence.** |
| **theme.json v3** | Tokens globaux (settings + styles) → CSS custom properties | `sites.global_styles` (déjà injecté en `--site-*`) | Formaliser un **schéma de thème** (palette, fontes, échelle d'espacement, radius) + éditeur de styles globaux dans l'admin (page Appearance) |
| **InnerBlocks / allowedBlocks** | Imbrication contrainte | `Block.children` + `isContainer` — déjà présent | Déclarer `allowedBlocks` sur les conteneurs (sections, colonnes) |
| **Block Bindings API** | Lier les attributs d'un bloc à une source de données dynamique | Manquant (ArtworkGrid câblé en dur) | **Concept de data-binding** : un widget se lie à une collection/artworks (« afficher les œuvres de l'artiste X »). C'est le chaînon builder↔contenu, **feature différenciante**. |
| **Interactivity API** | Interactivité front + navigation client (greffe sur PHP) | Natif via Svelte (îlots) | **Rien à copier** — Svelte fait mieux nativement |
| **Lazy asset loading** | Enqueue CSS/JS d'un bloc seulement si présent | Scoped CSS Svelte au rendu | Déjà acquis ; veiller à ne pas charger de gros widgets inutiles |

### Priorités d'adaptation (ordre)
1. **Design tokens (theme.json-like)** + éditeur de styles globaux → cohérence premium par site.
2. **Block supports standardisés** (spacing/color/typography) mappés aux tokens → UX d'édition unifiée.
3. **Data bindings** (widget ↔ collections/artworks) → builder relié au contenu réel.
4. `allowedBlocks` sur les conteneurs.

### Principe directeur
Garder **un seul paradigme** : **blocs JSON + tokens + canvas visuel**. Sortie HTML propre
(comme Gutenberg), ergonomie drag&drop (comme Elementor), **sans le bloat** de Divi/Elementor.
