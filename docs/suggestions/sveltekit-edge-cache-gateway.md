# Suggestion: optional edge HTML cache hook for adapter-cloudflare

## Context (LightFrame)

LightFrame ships a **split Worker deployment**: a tiny gateway Worker (`slug-web`) can answer cached public HTML from D1 / Cache API, and only forwards misses to the SvelteKit pages Worker (`slug-pages`). This cuts cold cost and TTFB for anonymous GETs without changing the SvelteKit app’s routing model.

## Why SvelteKit does not ship this “out of the box”

1. **App-centric model** — SvelteKit is one deployable application (adapters turn `handle` + routes into a platform handler). A separate cache gateway is a **deployment topology** concern, not a framework routing concern.
2. **Cache safety is product-specific** — What is cacheable (preview cookies, auth, `Vary`, per-site build ids, purge on publish) depends on each product’s hooks and headers. A generic default would be wrong for many apps.
3. **Platforms differ** — Cloudflare Workers, Vercel, Netlify, and Node each expose different edge primitives (KV, D1, tag purge, middleware chains). The framework targets portable `handle`, not one vendor’s multi-Worker recipe.

## Upstream idea (documentation + optional hook)

Rather than bundling a second Worker inside the adapter, propose:

1. **Documented split-worker recipe** in `@sveltejs/adapter-cloudflare` docs: gateway script, env wiring (`PAGES` service binding), and where to call `platform.env` for D1/KV.
2. **Optional experimental hook** such as `handleEdgeCache` (name TBD) evaluated **before** the generated SvelteKit `fetch` handler on GET requests:
   - Returns a `Response` to short-circuit, or `null` to continue.
   - Receives normalized request + `platform` + a small helper API (read-through cache key, respect `cache-control` from route loaders).
3. **Clear non-goals** — No default HTML cache; preview/auth routes must remain opt-in; adapter does not manage D1 schemas.

## LightFrame reference

See `src/gateway/worker.ts`, `scripts/fleet/split.mjs`, and `src/lib/server/public-cache.ts` for a working pattern: build-scoped keys, refusal to store `private` / `no-store`, warm on publish.

## Issue?

This file is enough for internal/upstream discussion. Open a SvelteKit issue only if the team wants the hook API reviewed in public.