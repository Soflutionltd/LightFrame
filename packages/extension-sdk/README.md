# `@lightframe/extension-sdk`

Build custom extensions outside the LightFrame core engine, in the spirit of Home Assistant integrations: the core CMS stays small and fast while custom verticals live independently.

## Two extension modes

### 1. Satellite Worker (`mode: "satellite"`, zero rebuild)
Deploy a standalone Cloudflare Worker mounted on a path of the same domain (for example `/admin/crm/*`):
1. Expose `<mountPath>/.well-known/lightframe-extension.json` with `serveExtensionManifest(defineExtensionManifest(...))`.
2. Authenticate admin requests with `requireLightFrameSession(request, { minRole: 'editor' })`, which validates the LightFrame cookie and mandatory 2FA through `GET /api/linked/session`.
3. Allow same-origin framing on admin routes (`X-Frame-Options: SAMEORIGIN` and `Content-Security-Policy: frame-ancestors 'self'`) and hide your standalone sidebar when `?lf_embed=1` (or `window.self !== window.top`) is active, so the screen renders cleanly inside LightFrame's `/admin/extension/<slug>` shell.
4. Read/write custom data using `createLightFrameApiClient(...)` against `/api/v1/sites/:siteId/...`.
5. Install in one click from LightFrame Admin -> **Extensions** -> **Install from manifest** (`/admin/crm`).

### 2. Compiled extension (`mode: "compiled"`, assembled at build time)
Place a self-contained extension folder under `extensions/<id>/` (or reference it in `lightframe.extensions.json`) with:
- `lightframe.extension.json` (`apiVersion: 1`, `mode: "compiled"`, `tablePrefix: "ext_<id>_"`)
- Migrations using only `ext_<id>_*` tables
- Run `node scripts/extensions/sync.mjs` before building to register it without modifying any core file.
