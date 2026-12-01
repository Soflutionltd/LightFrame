# Lightframe

**The modern CMS + Page Builder built with SvelteKit.** Public source code, self-hostable, blazing fast.

Build beautiful websites without code. Drag and drop, publish in one click. Clean HTML/CSS output, PageSpeed 100.

**[Download the latest release](https://github.com/Soflutionltd/lightframe-releases/releases/latest)** and install it on your own Cloudflare account.

---

## Why Lightframe?

- **Visual Page Builder** — Drag & drop editor with real-time preview. No code required.
- **CMS Built-in** — Blog, dynamic collections, media library, menus. Like WordPress, but modern.
- **Blazing Fast** — Built on Svelte 5 (#2 fastest JS framework). Sites score 100 on PageSpeed.
- **Clean Code Output** — Generates semantic HTML/CSS, not obfuscated divs.
- **Public source code** — Public code under the PolyForm Shield license: free for your sites, your clients' sites and your modules. Self-host or use our cloud. No vendor lock-in.
- **Secure Plugins** — Sandboxed execution via Cloudflare Workers. A broken plugin can never compromise your site.
- **Edge-First** — Cloudflare D1 + R2 for global ~5ms response times.

## Quick Start

### Option 1: Lightframe Cloud (Recommended)

The easiest way. We handle everything.

**[Start Building Free →](https://lightframe.pages.dev/app)**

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

Open the address the installer prints, followed by **`/setup`**: the onboarding wizard creates your admin account, your first site and its theme. Done — your CMS is live.

**4. Updates**

The admin (**Extensions**) shows the installed version and the latest one. With a Cloudflare API token of your account saved on the instance (`npx wrangler secret put CF_UPDATE_TOKEN`, permissions *Workers Scripts: Edit* and *D1: Edit*), a new version installs with one click, or by itself when **Automatic updates** is checked. Every update is checked against the release signature and fingerprint, and the instance goes back to the previous version if the new one answers with errors. Without a token, download the new release, copy your `wrangler.toml` into it and run `node install.mjs` again.

**Optional secrets**

```bash
# Emails (login codes, contact form notifications) via Resend
npx wrangler secret put RESEND_API_KEY
npx wrangler secret put RESEND_FROM
npx wrangler secret put INQUIRY_TO

# Workers AI works out of the box; to use OpenAI instead:
npx wrangler secret put OPENAI_API_KEY
```

**From source**

To build LightFrame yourself, clone the repository, create the D1 database and the R2 bucket (`npx wrangler d1 create`, `npx wrangler r2 bucket create`), add `database_id` to `wrangler.toml`, set `BETTER_AUTH_SECRET`, then run `npm run build && npm run deploy` (it applies the D1 migrations, then deploys). Full list of secrets: `.dev.vars.example`.

**Your site at the domain root (one site per instance)**

A self-hosted instance is dedicated to **one site served at the root** (`/` = your homepage, `/app` = the admin), exactly like WordPress. The release is configured for it (`SITE_MODE = "true"` in `wrangler.toml`): the first site you create is served at the root.

Then attach your custom domain (`yourdomain.com`) to the Worker in the Cloudflare dashboard (the domain's DNS must be on Cloudflare).

**8. Collaborative editing (on by default)**

Several people can edit the same page at once: each page gets a room, a Durable Object declared in `wrangler.toml` (`PAGE_ROOMS` binding and its `[[migrations]]` block, available on the Workers Free plan). Nothing to configure. An instance deployed before this feature needs that block copied from the current `wrangler.toml`; without it, the editor keeps saving automatically and refuses a save that would overwrite someone else's changes. Cloudflare cannot roll a Worker back past the version that introduced a Durable Object: to switch collaborative editing off, set `PAGE_ROOMS_DISABLED = "1"` in `[vars]` and deploy again.

**9. Draft screenshots for AI assistants (optional)**

The `page_preview` tool of the MCP server gives an assistant a 30-minute link to the draft of a page. With a Browser Run binding (`[browser] binding = "BROWSER"` in `wrangler.toml`), it also returns desktop and phone screenshots, so the assistant sees what it wrote. Each site is limited to 60 screenshots per hour; browser time is billed by Cloudflare. Without the binding, the tool returns the link only. An instance deployed before this feature gets screenshots once the `[browser]` block is copied into its `wrangler.toml`.

**One instance per client site**

`node scripts/new-site.mjs <slug> --name "Client"` creates everything for a new dedicated instance: D1 database, R2 bucket, `instances/<slug>/wrangler.toml`, the schema and the secrets, and adds it to `instances/fleet.json` so it receives updates. Run it with `--dry-run` first to see each step. It deploys no code.

**Updates**

Versions follow `MAJOR.MINOR.PATCH` and are published by release-please from commit messages (`fix:` → patch, `feat:` → minor, breaking change → major). The *Fleet update* workflow deploys a release to every site in `instances/fleet.json`, demo instance first, checking each site and rolling it back if it breaks. Patches always install automatically; minor versions only on sites that keep automatic updates on (admin → *Mises à jour*); major versions never install on their own.

**Preview sites**

A site marked `"preview": true` in `instances/fleet.json` also receives the work in progress before a release is published: a maintainer deploys the current branch to the test instance (`"recette": true`) first, then to the preview sites, and `main` advances to that commit. Every other site only changes when a release is published, through *Fleet update*. A new instance is never a preview site unless the flag is added by hand.

### Option 3: Deploy the source code in one click

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/Soflutionltd/LightFrame)

For developers who want their own copy of the code. Cloudflare copies this repository into your GitHub account, creates the D1 database and the R2 bucket, asks for `BETTER_AUTH_SECRET` (32 characters or more; the other secrets are optional), then builds and deploys. Open the address of your Worker followed by `/setup`. Every push to your copy is deployed again.

This instance follows **your** repository, not the LightFrame releases: the admin shows new versions but does not install them. For a site you keep, use Option 2.

## Compatible hosting

LightFrame runs on a **modern JavaScript runtime** (SvelteKit + Workers), not PHP. This makes it faster and lighter than WordPress, but it does **not** run on legacy shared PHP hosting.

| Profile | Where it runs | Backend | Notes |
|---|---|---|---|
| **Cloudflare** (free plan works) | Cloudflare Workers | D1 + R2 + Workers AI | Everything integrated, no external service. |
| **❌ Not supported** | Shared PHP hosting (IONOS, OVH mutualisé, o2switch…), VPS without a JS runtime | — | No server-side JavaScript runtime. |

> Two distinct things, two domains: **LightFrame the product** (this repo's landing + `/download` + admin) lives on one domain; **each site you build** lives on its own domain (root), served by its own instance.

## Tech Stack

| Layer | Technology |
|-------|-----------|
| Framework | SvelteKit 3 + Svelte 5 (Runes) |
| Styling | Tailwind CSS 4 |
| Database | Cloudflare D1 |
| Storage | Cloudflare R2 |
| Auth | Better Auth (Cloudflare D1 via Kysely) |
| Hosting | Cloudflare Workers |
| Animations | GSAP + ScrollTrigger |

## Features

### Page Builder
- Drag & drop visual editor
- 15+ widgets (Hero, Text, Image, Button, Grid, Gallery, Blog List...)
- Real-time preview (Desktop / Tablet / Mobile)
- Collaborative editing: live presence, changes merged block by block, offline edits replayed on reconnect
- Auto-save, with a conflict warning instead of a silent overwrite
- Version history that names everyone who edited each version
- Undo/Redo (your own changes only when editing with others)

### CMS
- Blog with posts, categories, tags, and a rich text editor rendered server-side
- New sites stay out of search engines until you go live
- Dynamic collections (create custom content types)
- Media library with upload
- Navigation menus
- SEO settings per page
- 5 starter templates (Landing, Business, Portfolio, Blog, Restaurant)

### Admin Panel
- WordPress-style sidebar navigation
- Dashboard with stats
- Pages manager
- Site settings (General, Domain, SEO, Custom Code)
- User management

### Architecture
- Database adapter pattern (D1-first)
- Edge rendering via Cloudflare D1 (~5ms global)
- Security headers (CSP, HSTS, X-Frame-Options)
- Plugin system with sandboxed capabilities
- Multi-tenant SaaS + self-hosted from the same codebase

## Requirements (Self-Hosted)

| Need | Options |
|------|---------|
| Hosting | **Cloudflare Workers** (the free plan is enough for most sites). **Not** shared PHP hosting (IONOS, OVH mutualisé…). |
| Database | Cloudflare D1 (free up to 500 MB per database), created by the installer |
| Storage | Cloudflare R2 (10 GB free), created by the installer |

## Development

```bash
git clone https://github.com/Soflutionltd/LightFrame.git
cd LightFrame
npm install
cp .dev.vars.example .dev.vars   # then set BETTER_AUTH_SECRET (openssl rand -base64 32)
npm run db:local                 # local database schema, nothing is created on Cloudflare
npm run dev
```

Open [http://localhost:5173](http://localhost:5173): a new instance sends you to `/setup`. Details in `CONTRIBUTING.md`.

## Project Structure

```
src/
├── lib/
│   ├── components/
│   │   ├── app/          # Admin panel (Sidebar, Topbar)
│   │   ├── builder/      # Page builder (Canvas, Toolbar, Panels)
│   │   ├── widgets/      # Renderable widgets (Hero, Text, Image...)
│   │   └── icons.ts      # Centralized icon exports
│   ├── db/               # Database adapters (D1-first, Supabase fallback, R2)
│   ├── ai/               # AI adapter (Workers AI / OpenAI BYOK) → block generation
│   ├── plugins/          # Plugin system (types, manifest, registry)
│   ├── stores/           # Svelte 5 rune stores (editor, history, UI)
│   ├── supabase/         # Supabase API layer
│   ├── types/            # TypeScript types
│   └── utils/            # Widgets registry, templates
├── routes/
│   ├── (auth)/           # Login, signup, reset password
│   ├── (marketing)/      # Landing page
│   ├── app/              # Admin panel + builder
│   ├── api/              # Server endpoints (pages, sites, media, ai)
│   ├── setup/            # Self-host onboarding wizard
│   ├── r2/               # Media serving route (R2 stream, same-origin)
│   ├── download/         # Download / Get Started page
│   └── sites/            # Published site renderer (+ in-place editing)
└── hooks.server.ts       # Security headers
```

## License

PolyForm Shield 1.0.0 (`LICENSE`) with additional permissions
(`LICENSE-ADDITIONAL-PERMISSIONS.md`), © 2026 Soflution Ltd. Free for personal and commercial
websites, including the sites you build and host for your clients, and for the modules you create
and sell. Using LightFrame to build or offer another CMS, page builder or website platform is not
allowed. `packages/lightframe-mcp` is MIT. Code from other projects: `THIRD_PARTY_NOTICES.md`.
Contributions: `CONTRIBUTING.md` and `CLA.md`. Name and logo: `TRADEMARKS.md`.

## Links

- **Website**: [lightframe.pages.dev](https://lightframe.pages.dev)
- **Download**: [lightframe.pages.dev/download](https://lightframe.pages.dev/download)
- **GitHub**: [github.com/Soflutionltd/LightFrame](https://github.com/Soflutionltd/LightFrame)

---

Built by [Soflution](https://soflution.com)
