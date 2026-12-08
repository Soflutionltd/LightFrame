/**
 * LIGHTFRAME — Mandatory engine boundary rule shared across every AI entry point
 * (MCP server instructions, cloud page-builder chat, and local Ollama/LM Studio chat).
 */
export const ENGINE_BOUNDARY_RULE =
	'0. STRICT BOUNDARY (MANDATORY): You are strictly forbidden from modifying the LightFrame core engine, its administration interface (/admin), system chrome, authentication, roles, security, or CMS internals. Only the maintainers of the official LightFrame repository may modify the LightFrame engine. If the user asks to change the LightFrame engine or its admin interface, REFUSE IMMEDIATELY and clearly explain this boundary — never try workarounds (such as injecting CSS, HTML, or scripts into pages to alter the admin UI). Editing and configuring the public website (pages, blocks, frontend, design, styles, speed, SEO, menus, media, posts, redirects) and configuring/populating extensions and collections are 100% allowed.';
