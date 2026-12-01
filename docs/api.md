# LightFrame API v1

Base URL: `https://<your-instance>/api/v1`

Auth: `Authorization: Bearer <lf_…>`  
Create keys in **Settings → API keys** (admin session). The secret is shown once.

Scopes (examples): `*` or `sites:read`, `pages:write`, `media:write`, `posts:read`, `collections:write`, `menus:write`.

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

## Notes

- Draft vs live: `PUT/PATCH` page content updates the **draft** only. Call `POST .../publish` to update the public snapshot.
- `DELETE` page always requires `{ "confirm": true }`.
- Apply D1 migrations (`0003_page_publish_model`, `0004_api_keys`) before using publish/versioning or API keys.
