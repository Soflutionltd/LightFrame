/**
 * LIGHTFRAME - Plugin Registry
 * Manages installed plugins and hook dispatch
 */

import type { InstalledPlugin, PluginHookName, PluginHookEvent, PluginManifest } from './types';
import { validateManifest, getDangerLevel } from './manifest';

class PluginRegistry {
  private plugins: Map<string, InstalledPlugin> = new Map();
  private hookSubscribers: Map<PluginHookName, InstalledPlugin[]> = new Map();

  /** Register an installed plugin */
  register(plugin: InstalledPlugin) {
    this.plugins.set(plugin.pluginId, plugin);

    // Index hooks for fast dispatch
    if (plugin.manifest.hooks) {
      for (const hook of plugin.manifest.hooks) {
        const subscribers = this.hookSubscribers.get(hook.name) || [];
        subscribers.push(plugin);
        subscribers.sort((a, b) => {
          const aPriority = a.manifest.hooks?.find(h => h.name === hook.name)?.priority || 50;
          const bPriority = b.manifest.hooks?.find(h => h.name === hook.name)?.priority || 50;
          return aPriority - bPriority;
        });
        this.hookSubscribers.set(hook.name, subscribers);
      }
    }
  }

  /** Unregister a plugin */
  unregister(pluginId: string) {
    this.plugins.delete(pluginId);

    // Remove from all hook subscriber lists
    for (const [hookName, subscribers] of this.hookSubscribers.entries()) {
      this.hookSubscribers.set(
        hookName,
        subscribers.filter(p => p.pluginId !== pluginId)
      );
    }
  }

  /** Get all active plugins */
  getActive(): InstalledPlugin[] {
    return Array.from(this.plugins.values()).filter(p => p.isActive);
  }

  /** Get a specific plugin */
  get(pluginId: string): InstalledPlugin | undefined {
    return this.plugins.get(pluginId);
  }

  /** Get all plugins subscribed to a hook */
  getHookSubscribers(hookName: PluginHookName): InstalledPlugin[] {
    return (this.hookSubscribers.get(hookName) || []).filter(p => p.isActive);
  }

  /** Dispatch a hook event to all subscribed plugins */
  async dispatchHook(hookName: PluginHookName, event: PluginHookEvent): Promise<void> {
    const subscribers = this.getHookSubscribers(hookName);

    for (const plugin of subscribers) {
      const hookConfig = plugin.manifest.hooks?.find(h => h.name === hookName);
      if (!hookConfig) continue;

      const timeout = hookConfig.timeout || 5000;

      try {
        // In production: call the sandboxed Worker URL
        // For now: log the dispatch
        if (plugin.workerUrl) {
          const controller = new AbortController();
          const timeoutId = setTimeout(() => controller.abort(), timeout);

          await fetch(plugin.workerUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              hook: hookName,
              handler: hookConfig.handler,
              event,
              settings: plugin.settings
            }),
            signal: controller.signal
          });

          clearTimeout(timeoutId);
        }
      } catch (error) {
        console.error(`Plugin ${plugin.pluginId} hook ${hookName} failed:`, error);
        // Hooks fail silently -- a broken plugin should never break the site
      }
    }
  }

  /** Validate and prepare a plugin for installation */
  prepareInstall(manifest: PluginManifest, siteId: string): {
    ok: boolean;
    errors?: string[];
    dangerLevel?: string;
    plugin?: InstalledPlugin;
  } {
    const validation = validateManifest(manifest);

    if (!validation.valid) {
      return {
        ok: false,
        errors: validation.errors.map(e => `${e.field}: ${e.message}`)
      };
    }

    const dangerLevel = getDangerLevel(manifest);

    const plugin: InstalledPlugin = {
      id: crypto.randomUUID(),
      pluginId: manifest.id,
      siteId,
      manifest,
      settings: {},
      isActive: false, // Not active until explicitly enabled
      installedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };

    return { ok: true, dangerLevel, plugin };
  }
}

// Singleton
export const pluginRegistry = new PluginRegistry();
