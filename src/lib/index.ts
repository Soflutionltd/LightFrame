/**
 * LIGHTFRAME - Library Index
 * Re-export commonly used modules
 * NOTE: Supabase is NOT exported here to avoid SSR crashes when env vars are missing.
 *       Import from '#lib/supabase/index.js' directly when needed.
 */

// Types
export * from './types';

// Stores
export { editor, history, ui } from './stores';

// Utils
export { 
  components, 
  widgetDefinitions, 
  getWidgetDefinition, 
  getWidgetsByCategory,
  createBlockFromWidget 
} from './utils/widgets';
