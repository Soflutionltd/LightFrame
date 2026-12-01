/**
 * LIGHTFRAME - Plugin Manifest Validation
 * Validates plugin manifests before installation
 */

import { ALL_CAPABILITIES, type PluginManifest, type PluginCapability } from './types';

/** Validation error */
export interface ManifestError {
  field: string;
  message: string;
}

/** Validate a plugin manifest */
export function validateManifest(manifest: unknown): { valid: boolean; errors: ManifestError[] } {
  const errors: ManifestError[] = [];

  if (!manifest || typeof manifest !== 'object') {
    return { valid: false, errors: [{ field: 'root', message: 'Manifest must be an object' }] };
  }

  const m = manifest as Record<string, unknown>;

  // Required fields
  if (!m.id || typeof m.id !== 'string') {
    errors.push({ field: 'id', message: 'Plugin ID is required and must be a string' });
  } else if (!/^[a-z0-9-]+$/.test(m.id)) {
    errors.push({ field: 'id', message: 'Plugin ID must contain only lowercase letters, numbers, and hyphens' });
  }

  if (!m.name || typeof m.name !== 'string') {
    errors.push({ field: 'name', message: 'Plugin name is required' });
  }

  if (!m.version || typeof m.version !== 'string') {
    errors.push({ field: 'version', message: 'Version is required (semver format)' });
  } else if (!/^\d+\.\d+\.\d+/.test(m.version as string)) {
    errors.push({ field: 'version', message: 'Version must be in semver format (e.g., 1.0.0)' });
  }

  if (!m.description || typeof m.description !== 'string') {
    errors.push({ field: 'description', message: 'Description is required' });
  }

  if (!m.author || typeof m.author !== 'string') {
    errors.push({ field: 'author', message: 'Author is required' });
  }

  // Capabilities validation
  if (!Array.isArray(m.capabilities)) {
    errors.push({ field: 'capabilities', message: 'Capabilities must be an array' });
  } else {
    for (const cap of m.capabilities) {
      if (!ALL_CAPABILITIES.includes(cap as PluginCapability)) {
        errors.push({ field: 'capabilities', message: `Unknown capability: ${cap}` });
      }
    }
  }

  // Hooks validation
  if (m.hooks && Array.isArray(m.hooks)) {
    for (const hook of m.hooks as any[]) {
      if (!hook.name || typeof hook.name !== 'string') {
        errors.push({ field: 'hooks', message: 'Each hook must have a name' });
      }
      if (!hook.handler || typeof hook.handler !== 'string') {
        errors.push({ field: 'hooks', message: 'Each hook must have a handler function name' });
      }
      if (hook.priority !== undefined && (typeof hook.priority !== 'number' || hook.priority < 1 || hook.priority > 100)) {
        errors.push({ field: 'hooks', message: 'Hook priority must be between 1 and 100' });
      }
      if (hook.timeout !== undefined && (typeof hook.timeout !== 'number' || hook.timeout < 100 || hook.timeout > 30000)) {
        errors.push({ field: 'hooks', message: 'Hook timeout must be between 100ms and 30000ms' });
      }
    }
  }

  return { valid: errors.length === 0, errors };
}

/** Check if a manifest requests a dangerous capability combination */
export function getDangerLevel(manifest: PluginManifest): 'safe' | 'moderate' | 'dangerous' {
  const caps = new Set(manifest.capabilities);

  // Dangerous: can read content AND make network requests (data exfiltration)
  if (caps.has('read:content') && caps.has('network:fetch') && caps.has('read:users')) {
    return 'dangerous';
  }

  // Moderate: can write content OR inject into pages
  if (caps.has('write:content') || caps.has('page:inject')) {
    return 'moderate';
  }

  // Safe: read-only operations
  return 'safe';
}

/** Generate a human-readable summary of what a plugin can do */
export function describeCapabilities(capabilities: PluginCapability[]): string[] {
  const descriptions: Record<PluginCapability, string> = {
    'read:content': 'Read your pages, posts, and collections',
    'write:content': 'Create, edit, and delete your content',
    'read:media': 'Access your uploaded files',
    'write:media': 'Upload and delete files',
    'read:users': 'Read user profile information',
    'email:send': 'Send emails on your behalf',
    'network:fetch': 'Make requests to external services',
    'storage:kv': 'Store plugin data on your site',
    'page:inject': 'Add code to your published pages',
    'admin:page': 'Add pages to your admin panel',
    'widget:register': 'Add widgets to the page builder',
    'hook:register': 'Run code when content changes'
  };

  return capabilities.map(cap => descriptions[cap] || cap);
}
