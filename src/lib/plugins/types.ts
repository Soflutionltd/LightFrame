/**
 * LIGHTFRAME - Plugin System Types
 * Defines the plugin API, capabilities, and hooks
 * Plugins run in sandboxed Cloudflare Workers (no access to main app)
 */

// ============================================
// CAPABILITIES
// ============================================

/** What a plugin is allowed to do -- declared in manifest, enforced at runtime */
export type PluginCapability =
  | 'read:content'      // Read pages, posts, collections
  | 'write:content'     // Create/update/delete pages, posts
  | 'read:media'        // Read media files
  | 'write:media'       // Upload/delete media
  | 'read:users'        // Read user profiles
  | 'email:send'        // Send emails via the platform
  | 'network:fetch'     // Make external HTTP requests
  | 'storage:kv'        // Read/write plugin-specific KV storage
  | 'page:inject'       // Inject HTML/CSS/JS into published pages
  | 'admin:page'        // Register a page in the admin panel
  | 'widget:register'   // Register a custom widget for the builder
  | 'hook:register';    // Register lifecycle hooks

/** All available capabilities for validation */
export const ALL_CAPABILITIES: PluginCapability[] = [
  'read:content', 'write:content',
  'read:media', 'write:media',
  'read:users',
  'email:send',
  'network:fetch',
  'storage:kv',
  'page:inject',
  'admin:page',
  'widget:register',
  'hook:register'
];

// ============================================
// HOOKS
// ============================================

/** Lifecycle events that plugins can listen to */
export type PluginHookName =
  // Content lifecycle
  | 'content:beforeSave'
  | 'content:afterSave'
  | 'content:beforeDelete'
  | 'content:afterDelete'
  | 'content:beforePublish'
  | 'content:afterPublish'
  // Media lifecycle
  | 'media:beforeUpload'
  | 'media:afterUpload'
  | 'media:beforeDelete'
  // Site lifecycle
  | 'site:beforePublish'
  | 'site:afterPublish'
  // User lifecycle
  | 'user:afterSignup'
  | 'user:afterLogin'
  // Scheduled
  | 'cron';

/** Hook handler configuration */
export interface PluginHook {
  name: PluginHookName;
  handler: string;  // Function name in the Worker
  priority?: number; // 1-100, lower runs first (default 50)
  timeout?: number;  // Max execution time in ms (default 5000)
}

// ============================================
// PLUGIN DEFINITION
// ============================================

/** Plugin manifest -- declared by the plugin author */
export interface PluginManifest {
  id: string;
  name: string;
  version: string;
  description: string;
  author: string;
  homepage?: string;
  icon?: string;
  capabilities: PluginCapability[];
  hooks?: PluginHook[];
  settings?: PluginSettingField[];
  adminPages?: PluginAdminPage[];
  widgets?: PluginWidget[];
}

/** A setting field that appears in the plugin config UI */
export interface PluginSettingField {
  key: string;
  label: string;
  type: 'text' | 'number' | 'boolean' | 'select' | 'textarea' | 'secret';
  description?: string;
  default?: unknown;
  required?: boolean;
  options?: { label: string; value: string }[];
}

/** A custom admin page registered by the plugin */
export interface PluginAdminPage {
  slug: string;
  title: string;
  icon?: string;
}

/** A custom widget registered by the plugin for the builder */
export interface PluginWidget {
  id: string;
  name: string;
  icon: string;
  category: string;
  propsSchema: {
    key: string;
    label: string;
    type: string;
    default?: unknown;
  }[];
  renderUrl: string; // URL of the Worker that renders this widget
}

// ============================================
// PLUGIN CONTEXT
// ============================================

/** What the plugin receives when a hook fires -- scoped to its capabilities */
export interface PluginContext {
  /** Plugin KV storage (only if 'storage:kv' capability) */
  kv?: {
    get(key: string): Promise<string | null>;
    set(key: string, value: string, ttl?: number): Promise<void>;
    delete(key: string): Promise<void>;
  };

  /** Content API (only if 'read:content' or 'write:content') */
  content?: {
    getPage(id: string): Promise<any>;
    getPages(siteId: string): Promise<any[]>;
    getPosts(siteId: string): Promise<any[]>;
    // Write methods only available with 'write:content'
    updatePage?(id: string, data: any): Promise<void>;
    createPost?(data: any): Promise<any>;
  };

  /** Media API (only if 'read:media' or 'write:media') */
  media?: {
    list(siteId: string): Promise<any[]>;
    getUrl(filename: string): string;
    // Write methods only with 'write:media'
    upload?(siteId: string, file: File): Promise<any>;
    delete?(id: string): Promise<void>;
  };

  /** Email API (only if 'email:send') */
  email?: {
    send(options: { to: string; subject: string; html: string; from?: string }): Promise<void>;
  };

  /** HTTP fetch (only if 'network:fetch') */
  fetch?: typeof fetch;

  /** Plugin settings (read-only) */
  settings: Record<string, unknown>;

  /** Site info */
  site: {
    id: string;
    name: string;
    slug: string;
  };
}

// ============================================
// HOOK EVENT PAYLOADS
// ============================================

export interface ContentHookEvent {
  type: 'page' | 'post' | 'collection_item';
  id: string;
  siteId: string;
  data: Record<string, unknown>;
  previousData?: Record<string, unknown>;
}

export interface MediaHookEvent {
  id: string;
  siteId: string;
  filename: string;
  url: string;
  type: string;
  size: number;
}

export interface UserHookEvent {
  userId: string;
  email: string;
}

export type PluginHookEvent = ContentHookEvent | MediaHookEvent | UserHookEvent;

// ============================================
// INSTALLED PLUGIN RECORD
// ============================================

/** Stored in the database when a plugin is installed */
export interface InstalledPlugin {
  id: string;
  pluginId: string;
  siteId: string;
  manifest: PluginManifest;
  settings: Record<string, unknown>;
  isActive: boolean;
  installedAt: string;
  updatedAt: string;
  workerUrl?: string; // Cloudflare Worker URL for sandboxed execution
}
