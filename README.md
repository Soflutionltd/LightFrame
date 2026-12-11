# LightFrame

**The modern CMS, Visual Page Builder & Agency Hub built with SvelteKit 3 + Svelte 5.** Public source code, self-hostable, zero-hydration 100/100 performance.

Build fast websites visually without code, edit entire site layouts (Full Site Editing), collaborate with cloud or local AI right inside the left sidebar, and manage all your self-hosted sites from one secure Agency Hub.

**[Download the latest release](https://github.com/Soflutionltd/lightframe-releases/releases/latest)** and install it on your own Cloudflare account in minutes.

---

## Why LightFrame?

- **Full Site Editing (FSE) & Visual Page Builder** — Visually design pages, global headers, footers, and overlays. Reuse synced components across pages, export/import portable JSON theme packs, and build with 25+ static-safe widgets, responsive style controls, and scroll animations.
- **Zero-Hydration 100/100 Speed** — Public pages without interactive blocks render as pure semantic HTML and CSS via Svelte 5, Tailwind CSS 4, and LightningCSS, with smart HTML edge caching automatically purged on publish.
- **Built-In AI Sidebar & Native MCP** — Chat with AI directly from a full-height left sidebar (with multi-conversation history per page) without ever covering your live preview. Bring your own keys (OpenRouter 1-click, Anthropic, OpenAI, Google Gemini, Workers AI) or auto-detect local models (oMLX, Ollama, LM Studio, llama-server, Jan). Connect Claude, Cursor, or ChatGPT over native OAuth 2.1 MCP with live draft previews and explicit publish approvals.
- **Isolated, Ed25519-Signed Extensions** — Core CMS features stay lean and independent. Extensions (Blog, Shop, App Statistics, and custom verticals) run in strict boundaries with SemVer versioning, 0–100% health bars, dedicated full-screen shells, cryptographic Ed25519 signing, and a public Extension Directory with ratings and anonymous active install counts.
- **Agency Hub (`/hub`)** — Manage up to 50 independent self-hosted sites from one umbrella console with 1-click Jetpack-style OAuth linking, mandatory TOTP 2FA, live health/version monitoring, 30s single-use SSO, public Extension Directory, vertical Product Roadmap, auto-synced Changelog, and Product Blog.
- **Public Source Code, Zero Lock-In** — Licensed under PolyForm Shield 1.0.0 with additional permissions: free for personal, agency, and client websites, and for the extensions you create and sell. Self-host on Cloudflare Workers (D1 + R2) or Linux/Docker.

---

## Tech Stack

| Layer | Technology |
|-------|-----------|
| Framework | SvelteKit 3 + Svelte 5 (100% Runes) |
| Styling | Tailwind CSS 4 + LightningCSS |
| Database | SQLite-compatible D1Like adapter (Cloudflare D1 in production, `node:sqlite` in tests) |
| Storage | Cloudflare R2 (same-origin media streaming & edge caching) |
| Auth & Security | Better Auth (Kysely + D1), mandatory TOTP 2FA, 6-digit email verification, username/email sign-in, strict CSP/security headers |
| Realtime Collab | Cloudflare Durable Objects (WebSocket Hibernation API) |
| AI & MCP | Native OAuth 2.1 MCP server, OpenRouter / Anthropic / OpenAI / Gemini / Workers AI, local OpenAI-compatible auto-detection, prompt caching & block compaction |
| Extensions | Isolated built-in & satellite modules, Ed25519 signature verification, automated security/SemVer audit (`npm run ext:check`) |
| Internationalization | Paraglide i18n — 6 synchronized admin locales (`en`, `fr`, `de`, `es`, `it`, `pt`) + multilingual public sites |
| Animations | GSAP + ScrollTrigger (respecting `prefers-reduced-motion`) |
| Mobile Companion | Native Flutter companion foundation (`/mobile`) with QR code pairing |

---

## Quick Start

### Option 1: Agency Hub & Official Site

Explore the live interactive demo, vertical Product Roadmap, day-by-day Changelog, and Public Extension Directory on the **LightFrame Hub**, and link all your self-hosted sites in one click.

### Option 2: Self-Hosted, on your own Cloudflare account

LightFrame installs like any CMS: download one file, install it on **your** Cloudflare account, then update from the admin. It uses **D1** for data and **R2** for media. No external database required.

**1. Download**

Get `lightframe-vX.Y.Z.zip` from the [latest release](https://github.com/Soflutionltd/lightframe-releases/releases/latest) (the download page of the LightFrame site serves the same file). The release is already built: you need a Cloudflare account and Node.js 20 or newer, nothing else.

**2. Install**

```bash
unzip lightframe-v*.zip -d lightframe && cd lightframe
node install.mjs --name my-site
```

The installer signs you in to Cloudflare in your browser and creates, on your account, the D1 database, the R2 bucket, the `BETTER_AUTH_SECRET` key, the schema and the Worker. `--dry-run` shows every step without changing anything. `INSTALL.md`, inside the archive, has the details.

**3. First run**

Open the address the installer prints, followed by **`/setup`**: the 5-step onboarding wizard creates your owner account, email verification, optional AI provider, first site, and initial theme. Done — your CMS is live.

**4. Updates**

The admin topbar and **Extensions** screen show the installed version, installation date, and latest release. With a Cloudflare API token saved on the instance (`npx wrangler secret put CF_UPDATE_TOKEN`, permissions *Workers Scripts: Edit* and *D1: Edit*), updates install in one click or automatically when **Automatic updates** is enabled. Every update is verified against the release signature and rolls back automatically if the new version answers with errors.

**Optional secrets**

```bash
# Emails (verification codes, login alerts, contact form notifications) via Resend
npx wrangler secret put RESEND_API_KEY
npx wrangler secret put RESEND_FROM
npx wrangler secret put INQUIRY_TO

# Workers AI works out of the box; bring your own keys or configure them encrypted in the admin:
npx wrangler secret put OPENAI_API_KEY
```

**From source**

To build LightFrame yourself, clone the repository, create the D1 database and the R2 bucket (`npx wrangler d1 create`, `npx wrangler r2 bucket create`), add `database_id` to `wrangler.toml`, set `BETTER_AUTH_SECRET`, then run `npm run build && npm run deploy` (applies D1 migrations and deploys). Full list of secrets: `.dev.vars.example`.

**Your site at the domain root (one site per instance)**

A self-hosted instance is dedicated to **one site served at the root** (`/` = your homepage, `/app` = the admin), just like WordPress (`SITE_MODE = "true"` in `wrangler.toml`). Attach your custom domain (`yourdomain.com`) in Cloudflare or from the **Domain** tab.

**Collaborative editing (on by default)**

Multiple editors and AI assistants can work on the same page simultaneously via Cloudflare Durable Objects (`PAGE_ROOMS` using the WebSocket Hibernation API, included in the Workers Free plan). Idle tabs close cleanly after edits are confirmed and reopen automatically on the next interaction. To disable collaborative rooms, set `PAGE_ROOMS_DISABLED = "1"` in `[vars]`.

**Draft screenshots for AI assistants (optional)**

The MCP `page_preview` tool generates a 30-minute live draft preview link. With `[browser] binding = "BROWSER"` in `wrangler.toml`, it also returns desktop and mobile screenshots so external AI assistants can visually inspect their work (up to 60 screenshots/hour per site).

**Fleet & Split Sites (Cloudflare fleet)**

- `node scripts/new-site.mjs <slug> --name "Site"` scaffolds a dedicated site instance (D1, R2, `wrangler.toml`, secrets) and registers it in `instances/fleet.json`.
- Versions follow `MAJOR.MINOR.PATCH` via release-please (`fix:` -> patch, `feat:` -> minor, breaking -> major). The *Fleet update* workflow rolls releases out with health checks and automatic rollback.
- Split sites (`"split": true`) separate the ultra-light public Worker (`<slug>-pages`) from the full admin Worker (`<slug>`) behind a tiny edge gateway (`<slug>-web`).

### Option 3: Deploy the source code in one click

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/Soflutionltd/LightFrame)

Cloudflare clones this repository into your GitHub account, provisions D1 and R2, prompts for `BETTER_AUTH_SECRET`, builds, and deploys. Open `/setup` to finish onboarding.

### Option 4: Your own server, with Docker (beta)

The same release runs on Linux (x86-64 / ARM64) with Docker via [celld](https://github.com/denoland/celld) behind Caddy (automatic HTTPS) and any S3-compatible bucket (R2, S3, GCS, Tigris, Azure):

```bash
unzip lightframe-v*.zip -d lightframe && cd lightframe
sh vps/install.sh
```

---

## Compatible Hosting

LightFrame runs on a **modern JavaScript runtime** (SvelteKit 3 + Workers), not PHP.

| Profile | Where it runs | Backend | Notes |
|---|---|---|---|
| **Cloudflare** (free plan works) | Cloudflare Workers | D1 + R2 + Workers AI | Everything integrated, zero external database. |
| **Your own server** (beta) | Docker + celld + Caddy (Linux x86-64, ARM64) | S3-compatible storage | `vps/install.sh`. Bring your own AI key or local model. |
| **Not supported** | Shared PHP hosting | — | No server-side JavaScript runtime. |

---

## Key Features

### Visual Page Builder & Full Site Editing (FSE)
- Drag-and-drop visual editor with instant Desktop, Tablet, and Mobile previews + one-click **View site** topbar action
- Visual editing of global **Template Parts** (headers, footers, overlays) and **Synced Reusable Components**
- Portable **JSON Theme Packs** (export and import palettes, typography, global styles, and template parts)
- 25+ static-safe design widgets, ready-to-drop section patterns, responsive Style Panel, hover states, and scroll animations
- Visual CMS data bindings (`CollectionLoop`), self-hosted Fontsource font library (2,000+ free fonts), and per-form recipients
- Real-time collaborative editing, live presence avatars, block-level locking, page comments, page revision history, and per-user Undo/Redo

### Left-Sidebar AI Assistant & Native MCP
- Full-height **AI Assistant** tab tucked neatly inside the left sidebar right below **Blocks | Sections** (smoothly widens while active, keeping the live site preview 100% unobstructed)
- **Multi-conversation history per page**: start fresh threads, switch back to previous conversations, or delete individual threads without losing work
- 1-click OpenRouter OAuth, encrypted per-provider API keys (Anthropic, OpenAI, Google Gemini, Workers AI), and automatic local model detection (oMLX, Ollama, LM Studio, llama-server, Jan)
- Prompt caching, block compaction, bulk-edit confirmation, and one-click Undo on AI edits
- Native **OAuth 2.1 MCP server** (`/mcp`) + remote HTTP MCP connectors with AES-GCM storage and anti-SSRF guards

### CMS & Core Administration
- Pages manager, navigation menus, media library with folders & responsive variants, SEO audit, sitemaps, and redirects
- Dynamic custom collections and multilingual public routes with reviewable translation workflows
- Full and incremental scheduled backups with one-click restore
- Cookie-free analytics, site error log console, hourly security checks, and 6-language admin UI (`en`, `fr`, `de`, `es`, `it`, `pt`)
- What's New release modal automatically synced with the official public Changelog

### Isolated Extensions & Public Directory
- Mandatory isolation architecture enforced by automated boundary tests (`src/lib/extensions/boundaries.test.ts`)
- Built-in & satellite extensions scaffolded via `npm run ext:create`, audited via `npm run ext:check`, and cryptographically signed via `npm run ext:sign` (Ed25519)
- Dedicated full-screen extension shell with side AI drawer, SemVer tracking, install dates, and 0–100% health bars
- Included verticals: **Blog** (rich editor, categories, tags, comments, RSS, scheduled publishing), **Shop** (physical/digital products, Stripe & PayPal, recurring subscriptions, signed event bus), **App Statistics** (mobile telemetry with 25-month retention)
- Online **Extension Directory** on the Agency Hub with verified 1–5 star ratings, moderation queue, anonymous active install counts, and 1-click submission from any LightFrame site

### Agency Hub (`/hub`)
- Standalone multi-site umbrella dashboard free for up to 50 self-hosted sites
- 1-click Jetpack-style site linking (zero site passwords stored on the Hub), mandatory TOTP 2FA, and 30s single-use SSO
- Official bilingual (FR/EN) landing page with interactive 3-mode demo, vertical **Product Roadmap** (`/roadmap`), day-by-day **Changelog** (`/changelog`) synced automatically from release notes, **Product Blog** (`/blog`), and **Extension Directory** (`/extensions`)

---

## Development

```bash
git clone https://github.com/Soflutionltd/LightFrame.git
cd LightFrame
npm install
cp .dev.vars.example .dev.vars   # set BETTER_AUTH_SECRET (openssl rand -base64 32)
npm run db:local                 # apply local D1 migrations
npm run dev
```

Open [http://localhost:5173](http://localhost:5173) (new instances redirect to `/setup`).

Before opening a PR, run the mandatory checks:

```bash
node scripts/fleet/check-migrations.mjs
npm run ext:check
npm run check
npm test
```

See `CONTRIBUTING.md` and `AGENTS.md` for architecture rules and extension guidelines.

## Project Structure

```
src/
├── lib/
│   ├── ai/               # Model presets, local AI auto-detection (oMLX/Ollama/LM Studio)
│   ├── collab/           # Durable Object real-time sync & presence
│   ├── components/
│   │   ├── ai/           # AI connection & extension drawers
│   │   ├── app/          # Admin shell, sidebar, topbar, What's New
│   │   ├── builder/      # Visual builder, left-sidebar AI chat, StylePanel, Template Parts
│   │   └── widgets/      # Static-safe SSR widgets
│   ├── db/               # D1Like database adapter (Cloudflare D1 & node:sqlite)
│   ├── extensions/       # Isolated extensions (blog, shop, appstats) + boundaries & signing
│   ├── release-notes/    # 6-language release notes JSON (shared by in-app popup & Hub changelog)
│   ├── server/           # Auth, MCP server, AI chat engine/threads, backups, domains, security
│   └── stores/           # Svelte 5 runes stores
├── routes/               # Admin, builder, public site renderer, MCP OAuth, API endpoints
hub/                      # Official LightFrame landing page, Roadmap, Changelog, Blog, Extensions & Agency Hub
mobile/                   # Flutter companion app foundation (QR pairing)
migrations/               # Additive SQLite/D1 schema migrations
packages/lightframe-mcp/  # MIT-licensed MCP bridge package
```

## License

PolyForm Shield 1.0.0 (`LICENSE`) with additional permissions
(`LICENSE-ADDITIONAL-PERMISSIONS.md`), © 2026 Soflution Ltd. Free for personal and commercial
websites, including the sites you build and host for your clients, and for the extensions you create
and sell. Using LightFrame to build or offer another CMS, page builder or website platform is not
allowed. `packages/lightframe-mcp` is MIT. Code from other projects: `THIRD_PARTY_NOTICES.md`.
Contributions: `CONTRIBUTING.md` and `CLA.md`. Name and logo: `TRADEMARKS.md`.

## Links

- **Official Site & Agency Hub**: [lightframe-hub.antoinep-templates.workers.dev](https://lightframe-hub.antoinep-templates.workers.dev)
- **Latest Releases**: [github.com/Soflutionltd/lightframe-releases/releases/latest](https://github.com/Soflutionltd/lightframe-releases/releases/latest)
- **GitHub**: [github.com/Soflutionltd/LightFrame](https://github.com/Soflutionltd/LightFrame)

---

Built by [Soflution](https://soflution.com)
