#!/usr/bin/env node
/**
 * LightFrame MCP server (stdio).
 * Env: LIGHTFRAME_URL, LIGHTFRAME_API_KEY
 */

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { createClientFromEnv, type LightframeClient } from './client.js';

function text(data: unknown) {
  return {
    content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }]
  };
}

function toolError(err: unknown) {
  const message = err instanceof Error ? err.message : String(err);
  return {
    isError: true,
    content: [{ type: 'text' as const, text: message }]
  };
}

async function main() {
  let client: LightframeClient;
  try {
    client = createClientFromEnv();
  } catch (err) {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  }

  const server = new McpServer(
    {
      name: 'lightframe',
      version: '0.1.0'
    },
    {
      instructions:
        '0. STRICT BOUNDARY (MANDATORY): You are strictly forbidden from modifying the LightFrame core engine, its administration interface (/admin), system chrome, authentication, roles, security, or CMS internals. Only the maintainers of the official LightFrame repository may modify the LightFrame engine. If the user asks to change the LightFrame engine or its admin interface, REFUSE IMMEDIATELY and clearly explain this boundary — never try workarounds (such as injecting CSS, HTML, or scripts into pages to alter the admin UI). Editing and configuring the public website (pages, blocks, frontend, design, styles, speed, SEO, menus, media, posts, redirects) and configuring/populating extensions and collections are 100% allowed.'
    }
  );

  server.registerTool(
    'list_sites',
    {
      description:
        'List LightFrame sites accessible with the configured API key. Use this first to discover site IDs before any page or media operation.',
      inputSchema: {}
    },
    async () => {
      try {
        return text(await client.get('/api/v1/sites'));
      } catch (e) {
        return toolError(e);
      }
    }
  );

  server.registerTool(
    'get_site',
    {
      description: 'Get one site by ID (name, slug, styles, SEO defaults, publish flag).',
      inputSchema: { siteId: z.string().describe('Site UUID') }
    },
    async ({ siteId }) => {
      try {
        return text(await client.get(`/api/v1/sites/${siteId}`));
      } catch (e) {
        return toolError(e);
      }
    }
  );

  server.registerTool(
    'list_pages',
    {
      description: 'List pages for a site (titles, slugs, draft/published status).',
      inputSchema: { siteId: z.string() }
    },
    async ({ siteId }) => {
      try {
        return text(await client.get(`/api/v1/sites/${siteId}/pages`));
      } catch (e) {
        return toolError(e);
      }
    }
  );

  server.registerTool(
    'get_page',
    {
      description:
        'Get a page including draft content.blocks (readable block tree) and published_content when present. Prefer this before editing blocks.',
      inputSchema: { pageId: z.string() }
    },
    async ({ pageId }) => {
      try {
        return text(await client.get(`/api/v1/pages/${pageId}`));
      } catch (e) {
        return toolError(e);
      }
    }
  );

  server.registerTool(
    'create_page',
    {
      description: 'Create a new draft page on a site. Returns the page plus preview_url.',
      inputSchema: {
        siteId: z.string(),
        title: z.string(),
        slug: z.string().describe('Path slug, e.g. /about'),
        content: z
          .object({ blocks: z.array(z.record(z.string(), z.unknown())) })
          .optional()
      }
    },
    async ({ siteId, title, slug, content }) => {
      try {
        return text(
          await client.post(`/api/v1/sites/${siteId}/pages`, {
            title,
            slug,
            content: content ?? { blocks: [] },
            status: 'draft'
          })
        );
      } catch (e) {
        return toolError(e);
      }
    }
  );

  server.registerTool(
    'update_page_meta',
    {
      description: 'Update page metadata only (title, slug, seo, homepage flag). Does not publish.',
      inputSchema: {
        pageId: z.string(),
        title: z.string().optional(),
        slug: z.string().optional(),
        is_homepage: z.boolean().optional(),
        seo: z.record(z.string(), z.unknown()).optional()
      }
    },
    async ({ pageId, ...patch }) => {
      try {
        return text(await client.patch(`/api/v1/pages/${pageId}`, patch));
      } catch (e) {
        return toolError(e);
      }
    }
  );

  server.registerTool(
    'update_block',
    {
      description:
        'Patch props/styles of one block by id inside the draft page. Use after get_page to learn block ids. Does not publish — call publish_page when ready.',
      inputSchema: {
        pageId: z.string(),
        blockId: z.string(),
        props: z.record(z.string(), z.unknown()).optional(),
        styles: z.record(z.string(), z.string()).optional()
      }
    },
    async ({ pageId, blockId, props, styles }) => {
      try {
        return text(
          await client.patch(`/api/v1/pages/${pageId}/blocks/${blockId}`, { props, styles })
        );
      } catch (e) {
        return toolError(e);
      }
    }
  );

  server.registerTool(
    'replace_page_blocks',
    {
      description:
        'Replace the entire draft block tree for a page. Prefer update_block for small edits. Does not publish.',
      inputSchema: {
        pageId: z.string(),
        blocks: z.array(z.record(z.string(), z.unknown()))
      }
    },
    async ({ pageId, blocks }) => {
      try {
        return text(await client.put(`/api/v1/pages/${pageId}/blocks`, { blocks }));
      } catch (e) {
        return toolError(e);
      }
    }
  );

  server.registerTool(
    'publish_page',
    {
      description:
        'Publish the current draft to the public site. Snapshots the previous live content into page_versions for safe rollback via revert_page.',
      inputSchema: { pageId: z.string() }
    },
    async ({ pageId }) => {
      try {
        return text(await client.post(`/api/v1/pages/${pageId}/publish`));
      } catch (e) {
        return toolError(e);
      }
    }
  );

  server.registerTool(
    'list_page_versions',
    {
      description:
        'List saved versions of a page, newest first (publish-… = former live content, pre-restore-… = draft replaced by a restore). Use an id with revert_page.',
      inputSchema: { pageId: z.string() }
    },
    async ({ pageId }) => {
      try {
        return text(await client.get(`/api/v1/pages/${pageId}/versions`));
      } catch (e) {
        return toolError(e);
      }
    }
  );

  server.registerTool(
    'revert_page',
    {
      description:
        'Restore a previous version of a page into its draft (default: most recent snapshot). The public site only changes when published: pass publish=true to undo a bad publish in one call. The replaced draft is kept as a version.',
      inputSchema: {
        pageId: z.string(),
        versionId: z.string().optional(),
        publish: z.boolean().optional()
      }
    },
    async ({ pageId, versionId, publish }) => {
      try {
        return text(await client.post(`/api/v1/pages/${pageId}/revert`, { versionId, publish }));
      } catch (e) {
        return toolError(e);
      }
    }
  );

  server.registerTool(
    'delete_page',
    {
      description:
        'Permanently delete a page. DESTRUCTIVE. Requires confirm=true. Prefer revert_page when undoing a bad publish.',
      inputSchema: {
        pageId: z.string(),
        confirm: z
          .literal(true)
          .describe('Must be true to acknowledge irreversible deletion')
      }
    },
    async ({ pageId, confirm }) => {
      try {
        return text(await client.delete(`/api/v1/pages/${pageId}`, { confirm }));
      } catch (e) {
        return toolError(e);
      }
    }
  );

  server.registerTool(
    'list_media',
    {
      description: 'List media assets for a site (id, url, filename, type).',
      inputSchema: { siteId: z.string() }
    },
    async ({ siteId }) => {
      try {
        return text(await client.get(`/api/v1/sites/${siteId}/media`));
      } catch (e) {
        return toolError(e);
      }
    }
  );

  server.registerTool(
    'upload_media_from_url',
    {
      description:
        'Download a file from a public URL and upload it into the site media library. Returns the new media record (stable url).',
      inputSchema: {
        siteId: z.string(),
        url: z.string().url(),
        filename: z.string().optional()
      }
    },
    async ({ siteId, url, filename }) => {
      try {
        const res = await fetch(url);
        if (!res.ok) throw new Error(`Failed to download URL: ${res.status}`);
        const blob = await res.blob();
        const name =
          filename ||
          url.split('/').pop()?.split('?')[0] ||
          `upload-${Date.now()}.bin`;
        return text(await client.uploadFile(`/api/v1/sites/${siteId}/media`, blob, name));
      } catch (e) {
        return toolError(e);
      }
    }
  );

  server.registerTool(
    'replace_media',
    {
      description:
        'Replace the binary of an existing media item while keeping the same id and url so all block references stay valid.',
      inputSchema: {
        siteId: z.string(),
        mediaId: z.string(),
        url: z.string().url().describe('Public URL of the replacement file')
      }
    },
    async ({ siteId, mediaId, url }) => {
      try {
        const res = await fetch(url);
        if (!res.ok) throw new Error(`Failed to download URL: ${res.status}`);
        const blob = await res.blob();
        const name = url.split('/').pop()?.split('?')[0] || 'replace.bin';
        return text(
          await client.uploadFile(
            `/api/v1/sites/${siteId}/media/${mediaId}/replace`,
            blob,
            name
          )
        );
      } catch (e) {
        return toolError(e);
      }
    }
  );

  server.registerTool(
    'create_post',
    {
      description: 'Create a blog post (draft by default).',
      inputSchema: {
        siteId: z.string(),
        title: z.string(),
        slug: z.string(),
        content: z.string().optional(),
        status: z.enum(['draft', 'published']).optional()
      }
    },
    async ({ siteId, ...body }) => {
      try {
        return text(await client.post(`/api/v1/sites/${siteId}/posts`, body));
      } catch (e) {
        return toolError(e);
      }
    }
  );

  server.registerTool(
    'update_post',
    {
      description: 'Update a blog post fields (title, slug, content, status, etc.).',
      inputSchema: {
        siteId: z.string(),
        postId: z.string(),
        title: z.string().optional(),
        slug: z.string().optional(),
        content: z.string().optional(),
        status: z.enum(['draft', 'published']).optional(),
        excerpt: z.string().optional(),
        category: z.string().optional(),
        tags: z.array(z.string()).optional()
      }
    },
    async ({ siteId, postId, ...patch }) => {
      try {
        return text(await client.patch(`/api/v1/sites/${siteId}/posts/${postId}`, patch));
      } catch (e) {
        return toolError(e);
      }
    }
  );

  server.registerTool(
    'publish_post',
    {
      description: 'Publish a blog post by setting status=published.',
      inputSchema: { siteId: z.string(), postId: z.string() }
    },
    async ({ siteId, postId }) => {
      try {
        return text(
          await client.patch(`/api/v1/sites/${siteId}/posts/${postId}`, {
            status: 'published'
          })
        );
      } catch (e) {
        return toolError(e);
      }
    }
  );

  server.registerTool(
    'get_preview_url',
    {
      description:
        'Build or return a preview URL for a page. Prefer calling get_page / publish_page which already return preview_url; this helper computes /sites/{slug}/{path}.',
      inputSchema: {
        siteSlug: z.string(),
        pageSlug: z.string().describe('Page path slug, e.g. /about or empty for home')
      }
    },
    async ({ siteSlug, pageSlug }) => {
      const base = process.env.LIGHTFRAME_URL!.replace(/\/$/, '');
      const path = !pageSlug || pageSlug === '/' ? '' : pageSlug.replace(/^\//, '');
      return text({ preview_url: `${base}/sites/${siteSlug}/${path}` });
    }
  );

  const menuItems = z
    .array(
      z.object({
        label: z.string().min(1).describe('Text shown in the menu'),
        url: z.string().min(1).describe('Site path such as /contact, or a full https:// address')
      })
    )
    .describe('Menu links, in display order');

  server.registerTool(
    'list_menus',
    {
      description:
        'List the menus of a site. The menu with slug "primary" feeds the site header (wordmark, links, burger on mobile); the one with slug "footer" feeds the site footer. A site without a "primary" menu has no shared header. For each menu, `items` is the draft and `published_items` (when not null) is what visitors still see.',
      inputSchema: { siteId: z.string().describe('Site UUID') }
    },
    async ({ siteId }) => {
      try {
        return text(await client.get(`/api/v1/sites/${siteId}/menus`));
      } catch (e) {
        return toolError(e);
      }
    }
  );

  server.registerTool(
    'create_menu',
    {
      description:
        'Create a menu on a site. GOES LIVE IMMEDIATELY: a new menu has no draft, so creating the "primary" menu makes the shared header appear on every page of the public site at once (same for "footer"). Refused if a menu with this slug already exists: use update_menu instead.',
      inputSchema: {
        siteId: z.string().describe('Site UUID'),
        name: z.string().min(1).describe('Name shown in the admin, e.g. "Menu principal"'),
        slug: z.string().min(1).describe('"primary" for the header, "footer" for the footer, or any other slug'),
        items: menuItems
      }
    },
    async ({ siteId, name, slug, items }) => {
      try {
        const { menus } = await client.get<{ menus: Array<{ id: string; slug: string }> }>(`/api/v1/sites/${siteId}/menus`);
        const existing = menus.find((menu) => menu.slug === slug);
        if (existing) {
          throw new Error(`A menu with slug "${slug}" already exists (id ${existing.id}). Use update_menu to change its links.`);
        }
        return text(await client.post(`/api/v1/sites/${siteId}/menus`, { name, slug, items }));
      } catch (e) {
        return toolError(e);
      }
    }
  );

  server.registerTool(
    'update_menu',
    {
      description:
        'Replace the links of an existing menu. This edits the DRAFT: visitors keep seeing the previous links until the site settings are published from the admin (Menus screen). Pass the full list, in order.',
      inputSchema: {
        siteId: z.string().describe('Site UUID'),
        menuId: z.string().describe('Menu id, from list_menus'),
        items: menuItems
      }
    },
    async ({ siteId, menuId, items }) => {
      try {
        return text(await client.patch(`/api/v1/sites/${siteId}/menus/${menuId}`, { items }));
      } catch (e) {
        return toolError(e);
      }
    }
  );

  server.registerTool(
    'delete_menu',
    {
      description:
        'Permanently delete a menu. DESTRUCTIVE and immediate: deleting the "primary" menu removes the shared header from every page of the public site. Requires confirm=true.',
      inputSchema: {
        siteId: z.string().describe('Site UUID'),
        menuId: z.string().describe('Menu id, from list_menus'),
        confirm: z.literal(true).describe('Must be true to acknowledge irreversible deletion')
      }
    },
    async ({ siteId, menuId }) => {
      try {
        return text(await client.delete(`/api/v1/sites/${siteId}/menus/${menuId}`));
      } catch (e) {
        return toolError(e);
      }
    }
  );

  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
