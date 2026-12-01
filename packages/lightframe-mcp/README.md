# lightframe-mcp

MCP server that pilots a LightFrame instance through **API v1**.

Transport: **stdio** (Cursor, Claude Code). HTTP-ready architecture later (same tools, different transport).

## Requirements

- Node 18+
- LightFrame with D1 migrations applied (`0003`, `0004`)
- An API key from **Settings → API keys**

## Env

| Variable | Description |
|---|---|
| `LIGHTFRAME_URL` | Base URL of the LightFrame instance (no trailing slash) |
| `LIGHTFRAME_API_KEY` | Bearer key (`lf_…`) |

## Install & build

```bash
cd packages/lightframe-mcp
npm install
npm run build
```

## Cursor (`mcp.json`)

```json
{
  "mcpServers": {
    "lightframe": {
      "command": "node",
      "args": ["/ABSOLUTE/PATH/TO/LightFrame/packages/lightframe-mcp/dist/index.js"],
      "env": {
        "LIGHTFRAME_URL": "https://lightframe.pages.dev",
        "LIGHTFRAME_API_KEY": "lf_your_key_here"
      }
    }
  }
}
```

## Claude Code

```bash
claude mcp add lightframe --env LIGHTFRAME_URL=https://lightframe.pages.dev --env LIGHTFRAME_API_KEY=lf_xxx -- node /ABSOLUTE/PATH/TO/LightFrame/packages/lightframe-mcp/dist/index.js
```

Or in `.mcp.json`:

```json
{
  "mcpServers": {
    "lightframe": {
      "command": "node",
      "args": ["./packages/lightframe-mcp/dist/index.js"],
      "env": {
        "LIGHTFRAME_URL": "https://lightframe.pages.dev",
        "LIGHTFRAME_API_KEY": "lf_your_key_here"
      }
    }
  }
}
```

## Tools

| Tool | Purpose |
|---|---|
| `list_sites` / `get_site` | Discover sites |
| `list_pages` / `get_page` / `create_page` / `update_page_meta` | Pages |
| `update_block` / `replace_page_blocks` | Edit draft blocks |
| `publish_page` / `list_page_versions` / `revert_page` | Safe publish + rollback |
| `delete_page` | Destructive — requires `confirm: true` |
| `list_media` / `upload_media_from_url` / `replace_media` | Media |
| `create_post` / `update_post` / `publish_post` | Blog |
| `list_menus` / `create_menu` / `update_menu` / `delete_menu` | Menus: `primary` feeds the site header, `footer` the footer |
| `get_preview_url` | Preview helper |

## Safety model

- Draft edits never go live until `publish_page`.
- Each publish snapshots the previous live content → `revert_page` restores it into the draft
  (`publish: true` puts it live in the same call). 50 versions are kept per page.
- `delete_page` and `delete_menu` require explicit `confirm: true`.
- `create_menu` goes live at once (a new menu has no draft); `update_menu` edits the draft, published from the admin.
