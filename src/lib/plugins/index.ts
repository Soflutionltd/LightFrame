/**
 * LIGHTFRAME - Plugins Index
 */

export type {
  PluginCapability,
  PluginHookName,
  PluginHook,
  PluginManifest,
  PluginSettingField,
  PluginAdminPage,
  PluginWidget,
  PluginContext,
  ContentHookEvent,
  MediaHookEvent,
  UserHookEvent,
  PluginHookEvent,
  InstalledPlugin
} from './types';

export { ALL_CAPABILITIES } from './types';
export { validateManifest, getDangerLevel, describeCapabilities } from './manifest';
export { pluginRegistry } from './registry';
