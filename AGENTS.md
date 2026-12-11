# AGENTS.md — LightFrame

Guidance for coding agents and automated contributors working in this repository.

## Stack & Architecture

- **Framework**: SvelteKit 3 + Svelte 5 (**runes only**, never use `export let`).
- **Styling**: Tailwind CSS 4 + LightningCSS, semantic HTML/CSS output for public pages.
- **Database**: SQLite-compatible schema (`migrations/0001_init.sql` through latest) accessed via the `D1Like` interface (`src/lib/db/d1-adapter.ts`). Works on Cloudflare D1 in production and `node:sqlite` in tests.
- **Platform portability**: Avoid adding new direct imports of `cloudflare:workers` or `caches.default` inside business logic. Route environment lookups, background tasks, and HTML caching through `#lib/server/platform.js` and `#lib/server/html-cache.js` so LightFrame stays portable across Cloudflare Workers and Node/VPS hosts.
- **Extensions (mandatory isolation rule)**: Core CMS features (pages, media, SEO, menus, users, translations) live under `src/lib/`. **Every new vertical or optional feature added beyond the core CMS MUST be built as an isolated extension** under `src/lib/extensions/<id>/` (or as a satellite/compiled package via `npm run ext:create -- <id> --mode=builtin|satellite|compiled`) with:
  - `manifest.ts` (icon-free metadata: `id`, strict SemVer `version`, non-future ISO `updatedAt`, `name`, `description`, `components`, `templates`),
  - `admin.ts` (icon, home path, sidebar nav, ⌘K commands, keyboard shortcuts),
  - `server.ts` (server hooks: `mediaUsageSources`, `publicCacheTables`, `exportSections`, optional sitemap/data hooks),
  - `admin/layout-guard.ts` (calling generic `assertExtension(extensions, '<id>')`),
  - `index.ts` (barrel export),
  registered only in `src/lib/extensions/{index,admin,server}.ts`. Core files under `src/lib/` must never import directly from `src/lib/extensions/<id>/` (enforced automatically by `src/lib/extensions/boundaries.test.ts`). Every code change inside an extension must bump its SemVer `version`, update `updatedAt` to the real UTC date, and pass `npm run ext:check` (zero hardcoded secrets, zero `eval`/`new Function`).
- **Static public rendering**: Public visitor pages without interactive blocks render without client hydration (`src/lib/utils/static-render.ts`). Any widget component rendered by `SitePage.svelte` must resolve synchronously during SSR (`src/lib/utils/widget-registry-ssr.ts`).
- **i18n**: Admin strings live in `messages/{en,fr,de,es,it,pt}.json` (Paraglide). Keep all 6 locales in sync with identical keys and placeholders.

## Mandatory Checks Before Opening a PR

```bash
node scripts/fleet/check-migrations.mjs
npm run ext:check
npm run check
npm test
```

All three must exit with `0`, with **0 errors and 0 warnings** from `svelte-check`.

## Conventions

- Keep pull requests small, focused, and limited to one logical change.
- Commit messages follow Conventional Commits: `type(scope): description` (`feat`, `fix`, `refactor`, `docs`, `test`, `chore`).
- Never suppress diagnostics (`@ts-ignore`, `@ts-nocheck`, `eslint-disable`), weaken tests, or commit secrets/client data.
- Review `CLA.md` and `LICENSE` (PolyForm Shield 1.0.0 + `LICENSE-ADDITIONAL-PERMISSIONS.md`) before contributing.
