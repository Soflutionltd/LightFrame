# LightFrame API v1

Base URL: `https://<your-instance>/api/v1`

Auth: `Authorization: Bearer <lf_…>`  
Create keys in **Settings → API keys** (admin session). The secret is shown once.

Scopes (examples): `*` or `sites:read`, `pages:write`, `media:write`, `posts:read`, `collections:write`, `menus:write`.
The scope `appstats:write` is separate: it is not accepted by any `/api/v1` route (see [Application analytics](#application-analytics)).

All mutating responses that touch a page include `preview_url` when possible.

---

## Sites

### List sites

```bash
curl -sS -H "Authorization: Bearer $LIGHTFRAME_API_KEY" \
  "$LIGHTFRAME_URL/api/v1/sites"
```

### Get site

```bash
curl -sS -H "Authorization: Bearer $LIGHTFRAME_API_KEY" \
  "$LIGHTFRAME_URL/api/v1/sites/$SITE_ID"
```

---

## Pages

### List pages

```bash
curl -sS -H "Authorization: Bearer $LIGHTFRAME_API_KEY" \
  "$LIGHTFRAME_URL/api/v1/sites/$SITE_ID/pages"
```

### Create page

```bash
curl -sS -X POST -H "Authorization: Bearer $LIGHTFRAME_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"title":"About","slug":"/about","status":"draft"}' \
  "$LIGHTFRAME_URL/api/v1/sites/$SITE_ID/pages"
```

### Get page

```bash
curl -sS -H "Authorization: Bearer $LIGHTFRAME_API_KEY" \
  "$LIGHTFRAME_URL/api/v1/pages/$PAGE_ID"
```

### Patch page metadata

```bash
curl -sS -X PATCH -H "Authorization: Bearer $LIGHTFRAME_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"title":"About us","slug":"/about"}' \
  "$LIGHTFRAME_URL/api/v1/pages/$PAGE_ID"
```

### Delete page (requires confirm)

```bash
curl -sS -X DELETE -H "Authorization: Bearer $LIGHTFRAME_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"confirm":true}' \
  "$LIGHTFRAME_URL/api/v1/pages/$PAGE_ID"
```

---

## Blocks

### Get block tree (draft + published snapshot)

```bash
curl -sS -H "Authorization: Bearer $LIGHTFRAME_API_KEY" \
  "$LIGHTFRAME_URL/api/v1/pages/$PAGE_ID/blocks"
```

### Replace entire block tree (draft)

```bash
curl -sS -X PUT -H "Authorization: Bearer $LIGHTFRAME_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"blocks":[{"id":"b1","component":"Heading","props":{"text":"Hello"}}]}' \
  "$LIGHTFRAME_URL/api/v1/pages/$PAGE_ID/blocks"
```

### Patch one block

```bash
curl -sS -X PATCH -H "Authorization: Bearer $LIGHTFRAME_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"props":{"text":"Updated headline"}}' \
  "$LIGHTFRAME_URL/api/v1/pages/$PAGE_ID/blocks/$BLOCK_ID"
```

### Publish (snapshot previous live → versions)

```bash
curl -sS -X POST -H "Authorization: Bearer $LIGHTFRAME_API_KEY" \
  "$LIGHTFRAME_URL/api/v1/pages/$PAGE_ID/publish"
```

### List versions (newest first)

```bash
curl -sS -H "Authorization: Bearer $LIGHTFRAME_API_KEY" \
  "$LIGHTFRAME_URL/api/v1/pages/$PAGE_ID/versions"
```

Returns `id`, `version_name`, `created_by`, `created_at`, `block_count`, `kind` and `edited_by`, without the
content itself. `kind` tells where the version comes from: `publish` (former live content), `save` (draft saved
on request in the editor), `restore` (draft replaced by a restore), `initial` (draft as it was before a series of
edits) or `recovery` (edits that could not be merged, or a draft another person chose to replace). `edited_by`
lists the accounts behind that content, as `{ "id", "name" }`.

Every write to a page draft made through this API is credited to the owner of the API key, and shows up live in
the editors that have the page open when the instance runs collaborative editing (`PAGE_ROOMS` binding).

### Restore a version

```bash
curl -sS -X POST -H "Authorization: Bearer $LIGHTFRAME_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{}' \
  "$LIGHTFRAME_URL/api/v1/pages/$PAGE_ID/revert"
```

Without `versionId`, restores the most recent snapshot.
Restores the version into the draft only; the public page is unchanged until the next publish.
The replaced draft is kept as a version. Optional: `{ "versionId": "<id>", "publish": true }`
(`publish` puts the restored version live in the same call). Each page keeps its 50 most recent versions.

---

## Media

### List

```bash
curl -sS -H "Authorization: Bearer $LIGHTFRAME_API_KEY" \
  "$LIGHTFRAME_URL/api/v1/sites/$SITE_ID/media"
```

### Upload

```bash
curl -sS -X POST -H "Authorization: Bearer $LIGHTFRAME_API_KEY" \
  -F "file=@./photo.jpg" \
  "$LIGHTFRAME_URL/api/v1/sites/$SITE_ID/media"
```

### Replace (keeps id + url)

```bash
curl -sS -X POST -H "Authorization: Bearer $LIGHTFRAME_API_KEY" \
  -F "file=@./photo-v2.jpg" \
  "$LIGHTFRAME_URL/api/v1/sites/$SITE_ID/media/$MEDIA_ID/replace"
```

---

## Posts

### List / create

```bash
curl -sS -H "Authorization: Bearer $LIGHTFRAME_API_KEY" \
  "$LIGHTFRAME_URL/api/v1/sites/$SITE_ID/posts"

curl -sS -X POST -H "Authorization: Bearer $LIGHTFRAME_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"title":"News","slug":"news","status":"draft"}' \
  "$LIGHTFRAME_URL/api/v1/sites/$SITE_ID/posts"
```

### Get / patch / delete

```bash
curl -sS -H "Authorization: Bearer $LIGHTFRAME_API_KEY" \
  "$LIGHTFRAME_URL/api/v1/sites/$SITE_ID/posts/$POST_ID"

curl -sS -X PATCH -H "Authorization: Bearer $LIGHTFRAME_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"status":"published","content":"# Hello"}' \
  "$LIGHTFRAME_URL/api/v1/sites/$SITE_ID/posts/$POST_ID"

curl -sS -X DELETE -H "Authorization: Bearer $LIGHTFRAME_API_KEY" \
  "$LIGHTFRAME_URL/api/v1/sites/$SITE_ID/posts/$POST_ID"
```

---

## Collections (+ items)

```bash
curl -sS -H "Authorization: Bearer $LIGHTFRAME_API_KEY" \
  "$LIGHTFRAME_URL/api/v1/sites/$SITE_ID/collections"

curl -sS -X POST -H "Authorization: Bearer $LIGHTFRAME_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"name":"Products","slug":"products","fields":[{"key":"title","label":"Title","type":"text"}]}' \
  "$LIGHTFRAME_URL/api/v1/sites/$SITE_ID/collections"

curl -sS -H "Authorization: Bearer $LIGHTFRAME_API_KEY" \
  "$LIGHTFRAME_URL/api/v1/sites/$SITE_ID/collections/$COLLECTION_ID"

curl -sS -X POST -H "Authorization: Bearer $LIGHTFRAME_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"data":{"title":"Chair"}}' \
  "$LIGHTFRAME_URL/api/v1/sites/$SITE_ID/collections/$COLLECTION_ID/items"
```

---

## Menus

```bash
curl -sS -H "Authorization: Bearer $LIGHTFRAME_API_KEY" \
  "$LIGHTFRAME_URL/api/v1/sites/$SITE_ID/menus"

curl -sS -X POST -H "Authorization: Bearer $LIGHTFRAME_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"name":"Header","slug":"header","items":[{"label":"Home","url":"/"}]}' \
  "$LIGHTFRAME_URL/api/v1/sites/$SITE_ID/menus"

curl -sS -X PATCH -H "Authorization: Bearer $LIGHTFRAME_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"items":[{"label":"Home","url":"/"},{"label":"About","url":"/about"}]}' \
  "$LIGHTFRAME_URL/api/v1/sites/$SITE_ID/menus/$MENU_ID"
```

---

## Linked screens

A linked screen is an admin page served by **another Worker on the same hostname** as a single-site LightFrame instance. The site owner declares it in **Extensions → Linked screens** (a label and a path, for example `Catalogue` and `/admin/catalogue`). It then appears on the Extensions page, in the same list as the installed extensions, for every member of the site: its name opens the screen. It also appears in the admin menu, under Extensions, unless the owner turns off its **Sidebar** switch on that list; a screen taken out of the menu stays reachable from the Extensions page and the command palette. This is not part of the key-based API above: it relies on the admin session cookie.

Setup:

1. **Route by path.** Give the other Worker a Cloudflare route more specific than the one of LightFrame, for example `example.com/admin/catalogue*`. Cloudflare sends those requests to it, and everything else on the hostname stays with LightFrame. Since both share the hostname, the browser sends the admin session cookies to the other Worker too.
2. **Bind LightFrame as a service** in the other Worker, so the call does not go back through the public routes:

```toml
[[services]]
binding = "LIGHTFRAME"
service = "<lightframe-worker-name>"
```

3. **Ask who is signed in** on every request, forwarding the `Cookie` header as received. Keep the public hostname in the URL: LightFrame reads the session against it.

```ts
const response = await env.LIGHTFRAME.fetch(new URL('/api/linked/session', request.url), {
  headers: { cookie: request.headers.get('cookie') ?? '' }
});
if (response.status !== 200) return Response.redirect(new URL('/admin/login', request.url), 302);
const { user, site, role } = await response.json();
```

### Get the linked session

`GET /api/linked/session` (session cookie, no API key)

| Status | Body | Meaning |
| --- | --- | --- |
| 200 | `{ "user": { "id", "email", "name" }, "site": { "id" }, "role" }` | Signed in, with a role on the site of the instance. `role` is `owner`, `admin`, `editor` or `author`; `name` is `null` when the account has none. |
| 401 | `{ "error": "unauthenticated" }` | No valid session. |
| 403 | `{ "error": "forbidden" }` | The account has no role on the site, or has not turned on two-factor authentication yet (in that case the body is `{ "message": "…" }`). |
| 404 | `{ "error": "not_found" }` | The instance is not a single-site instance, or has no site yet. |

Every response carries `Cache-Control: no-store`. Decide on the status code alone, never cache the answer, and check `role` against what your screen requires: LightFrame shows the link to every member of the site.

---

## Application analytics

A site whose publisher also has a mobile app (iPhone, Android) can see the usage of that app in its admin: active people, opens, screens viewed and named events. This is the built-in extension **App statistics** (`appstats`), turned off by default; the site owner turns it on in **Extensions**. Its dashboard is at `/admin/app-statistics` (or `/app/sites/<siteId>/app-statistics`).

The app sends its events to one endpoint, outside `/api/v1`:

`POST /api/collect/app`

### Sending key

Create the key in **Settings → API keys** with the type **Sending app statistics**, and choose the site. It carries the single scope `appstats:write` and is always tied to one site.

- The key designates the site: the body never names one.
- A key shipped inside an app can be extracted from it. This one can only write app events: it reads nothing, and every `/api/v1` route answers `403` to it.
- The endpoint accepts this scope only. A `*` key, or a key with any other scope, gets `403`: never put a full-access key in an app.
- Revoke the key in the same screen if it leaks; create a new one for the next release of the app.

### Request

Headers: `Authorization: Bearer <lf_…>` and `Content-Type: application/json` (required). One event per request, 4096 bytes at most. Unknown fields are rejected.

| Field | Required | Value |
| --- | --- | --- |
| `type` | yes | `open` (the app was opened), `screen` (a screen was viewed) or `event` (a named action). |
| `name` | for `screen` and `event` | Screen or event name: lowercase letters, digits, `_`, `-`, `.`, `/`, 64 characters at most. Examples: `accueil`, `reglages/compte`, `inscription_terminee`. Not allowed with `open`. |
| `label` | no | Free text for a `screen` or `event`, 120 characters at most, for example the plan chosen. E-mail addresses and phone numbers in it are masked before storage. Not allowed with `open`. |
| `platform` | yes | `ios` (iPhone and iPad) or `android`. |
| `app_version` | no | Version of the app, for example `2.4.1` or `2.4.1+312`: letters, digits, `.`, `+`, `_`, `-`, 32 characters at most. |
| `os_version` | no | Version of the system, for example `18.1` or `15`. Same format. |
| `language` | no | Language of the app, for example `fr` or `fr-FR`. A value that is not a language tag is ignored. |

```bash
curl -i -X POST "$LIGHTFRAME_URL/api/collect/app" \
  -H "Authorization: Bearer $LIGHTFRAME_APP_KEY" \
  -H "Content-Type: application/json" \
  -d '{"type":"event","name":"inscription_terminee","label":"Formule annuelle","platform":"ios","app_version":"2.4.1","os_version":"18.1","language":"fr-FR"}'
```

Send `open` once each time the app comes to the foreground, `screen` when a screen is shown, `event` for the actions you want to count.

### Responses

| Status | Meaning |
| --- | --- |
| 204 | Accepted. Also returned, with nothing stored, when the extension is not turned on for the site of the key. |
| 400 | The body is not JSON, or does not match the format above (unknown field included). |
| 401 | No key, unknown key or revoked key. |
| 403 | The key does not carry the scope `appstats:write` alone, or is not tied to a site. Also returned when `Content-Type: application/json` is missing. |
| 413 | Body larger than 4096 bytes. |
| 429 | More than 240 events in one minute from the same daily fingerprint (same IP address and HTTP client). Drop the event; do not retry in a loop. |
| 503 | The instance has no D1 database. |

Every response carries `Cache-Control: no-store`. There are no CORS headers: the endpoint is meant for native apps, not for pages in a browser.

### What is never collected

- No device identifier and no personal identifier (advertising ID, vendor ID, install ID, account ID, e-mail address): there is no field for them, and a request that adds one is rejected.
- The IP address is never stored. It is only used, with the `User-Agent` header, to compute an anonymous fingerprint with a salt that changes every day and is deleted the next day. A person cannot be recognised from one day to the next; "active people" is the sum of the distinct fingerprints of each day. The `User-Agent` itself is not stored.
- The location is limited to the country, read from the Cloudflare request metadata. No region, no city, no coordinates.
- Events are kept for 25 months at most, then deleted.

People who share an IP address and use the same version of the app on the same system (a mobile carrier network, an office) count as one person that day, and share the limit of 240 events per minute.

---

## Notes

- Draft vs live: `PUT/PATCH` page content updates the **draft** only. Call `POST .../publish` to update the public snapshot.
- `DELETE` page always requires `{ "confirm": true }`.
- Apply D1 migrations (`0003_page_publish_model`, `0004_api_keys`) before using publish/versioning or API keys.
- Linked screens need the D1 migration `0044_linked_screens`; the sidebar setting of extensions needs `0045_extension_sidebar`.
- Application analytics need the D1 migration `0046_app_events`.
