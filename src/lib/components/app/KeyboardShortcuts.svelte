<!--
  LIGHTFRAME - Keyboard Shortcuts
  Gmail-style "g then <key>" navigation + a discoverable help overlay ("?").
  Mounted inside the per-site admin layout (needs siteId).
-->
<script lang="ts">
  import { goto } from '$app/navigation';
  import { ui } from '#lib/stores/ui.svelte.js';
  import { X } from '#lib/components/icons.js';
  import type { ExtensionId } from '#lib/extensions/index.js';
  import { extensionAdmin } from '#lib/extensions/admin.js';
  import { m } from '#lib/paraglide/messages.js';

  let { siteId = '', extensions = [] }: { siteId?: string; extensions?: ExtensionId[] } = $props();

  let base = $derived(siteId ? `/app/sites/${siteId}` : '/app');
  let pendingG = $state(false);
  let gTimer: ReturnType<typeof setTimeout> | null = null;

  const coreShortcuts = [
    { key: 'd', label: m.nav_dashboard(), path: '' },
    { key: 'p', label: m.nav_posts(), path: '/blog' },
    { key: 'a', label: m.nav_pages(), path: '/pages' },
    { key: 'm', label: m.kbd_media_library(), path: '/media' },
    { key: 'u', label: m.nav_users(), path: '/users' },
    { key: 's', label: m.nav_settings(), path: '/settings' }
  ];

  let shortcuts = $derived([...coreShortcuts, ...extensionAdmin(extensions).shortcuts]);

  let routes = $derived(
    Object.fromEntries(shortcuts.map((shortcut) => [shortcut.key, shortcut.path])) as Record<string, string>
  );

  let helpItems = $derived([
    { keys: '⌘ K', label: m.kbd_palette() },
    ...shortcuts.map((shortcut) => ({ keys: `g ${shortcut.key}`, label: shortcut.label })),
    { keys: '?', label: m.kbd_this_help() }
  ]);

  function isEditable(el: EventTarget | null): boolean {
    if (!(el instanceof HTMLElement)) return false;
    const tag = el.tagName.toLowerCase();
    return tag === 'input' || tag === 'textarea' || tag === 'select' || el.isContentEditable;
  }

  function clearPending() {
    pendingG = false;
    if (gTimer) {
      clearTimeout(gTimer);
      gTimer = null;
    }
  }

  $effect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (isEditable(e.target)) return;

      if (e.key === 'Escape' && ui.shortcutsOpen) {
        ui.closeShortcuts();
        return;
      }
      if (e.key === '?') {
        e.preventDefault();
        ui.toggleShortcuts();
        return;
      }

      if (pendingG) {
        const dest = routes[e.key.toLowerCase()];
        if (dest !== undefined) {
          e.preventDefault();
          clearPending();
          void goto(`${base}${dest}`);
        } else {
          clearPending();
        }
        return;
      }

      if (e.key.toLowerCase() === 'g') {
        pendingG = true;
        gTimer = setTimeout(clearPending, 1200);
      }
    }

    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      if (gTimer) clearTimeout(gTimer);
    };
  });
</script>

{#if pendingG}
  <div class="g-hint" aria-hidden="true">
    <kbd>g</kbd> {m.kbd_then_key()}
  </div>
{/if}

{#if ui.shortcutsOpen}
  <div
    class="sc-backdrop"
    role="presentation"
    onclick={(e) => {
      if (e.target === e.currentTarget) ui.closeShortcuts();
    }}
    onkeydown={(e) => e.key === 'Escape' && ui.closeShortcuts()}
  >
    <div class="sc-panel" role="dialog" tabindex="-1" aria-modal="true" aria-label={m.kbd_title()}>
      <div class="sc-head">
        <h2>{m.kbd_title()}</h2>
        <button type="button" class="sc-close" aria-label={m.common_close()} onclick={() => ui.closeShortcuts()}>
          <X size={18} />
        </button>
      </div>
      <ul class="sc-list">
        {#each helpItems as item (item.label)}
          <li>
            <span class="sc-label">{item.label}</span>
            <span class="sc-keys">
              {#each item.keys.split(' ') as k, index (index)}
                <kbd>{k}</kbd>
              {/each}
            </span>
          </li>
        {/each}
      </ul>
      <p class="sc-foot">{m.kbd_tip_before()} <kbd>⌘</kbd><kbd>K</kbd> {m.kbd_tip_after()}</p>
    </div>
  </div>
{/if}

<style>
  .g-hint {
    position: fixed;
    bottom: 24px;
    left: 50%;
    transform: translateX(-50%);
    z-index: var(--z-toast);
    padding: 8px 14px;
    background: var(--glass-bg-active);
    border: 1px solid var(--glass-border);
    border-radius: var(--radius-full);
    box-shadow: var(--shadow-lg), inset 0 1px 0 var(--glass-highlight);
    font-size: 13px;
    color: var(--color-text-secondary);
    animation: fadeIn 100ms ease;
    -webkit-backdrop-filter: blur(40px) saturate(190%);
    backdrop-filter: blur(40px) saturate(190%);
  }

  .g-hint kbd {
    font-family: var(--font-sans);
    font-weight: 600;
    background: var(--color-bg-tertiary);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-sm);
    padding: 1px 6px;
    color: var(--color-text-primary);
  }

  .sc-backdrop {
    position: fixed;
    inset: 0;
    z-index: var(--z-modal);
    background: rgba(10, 12, 16, 0.32);
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 24px;
    animation: fadeIn 120ms ease;
  }

  .sc-panel {
    width: 100%;
    max-width: 440px;
    background: var(--glass-bg-active);
    border: 1px solid var(--glass-border);
    border-radius: var(--radius-2xl);
    box-shadow: var(--shadow-xl), inset 0 1px 0 var(--glass-highlight);
    overflow: hidden;
    -webkit-backdrop-filter: blur(40px) saturate(190%);
    backdrop-filter: blur(40px) saturate(190%);
  }

  .sc-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 18px 20px;
    border-bottom: 1px solid var(--color-border);
  }

  .sc-head h2 {
    margin: 0;
    font-size: 16px;
    font-weight: 600;
  }

  .sc-close {
    width: 32px;
    height: 32px;
    display: flex;
    align-items: center;
    justify-content: center;
    border: none;
    background: transparent;
    border-radius: var(--radius-md);
    color: var(--color-text-muted);
    cursor: pointer;
  }

  .sc-close:hover {
    background: var(--color-bg-tertiary);
    color: var(--color-text-primary);
  }

  .sc-list {
    list-style: none;
    margin: 0;
    padding: 12px 20px;
  }

  .sc-list li {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 9px 0;
    border-bottom: 1px solid var(--color-border);
  }

  .sc-list li:last-child {
    border-bottom: none;
  }

  .sc-label {
    font-size: 14px;
    color: var(--color-text-primary);
  }

  .sc-keys {
    display: inline-flex;
    gap: 4px;
  }

  .sc-keys kbd,
  .sc-foot kbd {
    font-family: var(--font-sans);
    font-size: 12px;
    font-weight: 600;
    color: var(--color-text-secondary);
    background: var(--color-bg-tertiary);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-sm);
    padding: 2px 7px;
    min-width: 22px;
    text-align: center;
  }

  .sc-foot {
    margin: 0;
    padding: 14px 20px;
    border-top: 1px solid var(--color-border);
    font-size: 13px;
    color: var(--color-text-muted);
  }

  @keyframes fadeIn {
    from {
      opacity: 0;
    }
    to {
      opacity: 1;
    }
  }
</style>
