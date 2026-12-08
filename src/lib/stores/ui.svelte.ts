/**
 * LIGHTFRAME - UI Store
 * Global UI state using Svelte 5 runes
 */

import { untrack } from 'svelte';

/** Modal types */
export type ModalType = 
  | 'none'
  | 'settings'
  | 'seo'
  | 'publish'
  | 'export'
  | 'media'
  | 'template'
  | 'confirm'
  | 'shortcut';

/** Toast types */
export type ToastType = 'success' | 'error' | 'warning' | 'info';

/** Toast item */
export interface Toast {
  id: string;
  type: ToastType;
  message: string;
  duration?: number;
}

class UIState {
  // Modal state
  activeModal = $state<ModalType>('none');
  modalData = $state<Record<string, unknown>>({});
  
  // Toast notifications
  toasts = $state<Toast[]>([]);
  
  // Command palette
  commandPaletteOpen = $state(false);

  // Keyboard shortcuts help overlay
  shortcutsOpen = $state(false);

  // Fenêtre « Nouveautés » des mises à jour
  whatsNewOpen = $state(false);

  // Annonce « nouvelle version installée » fermée : elle se rouvre par la cloche de la barre du haut.
  updatePromptDismissed = $state(false);
  
  // Loading states
  isLoading = $state(false);
  loadingMessage = $state('');
  
  // Sidebar
  sidebarCollapsed = $state(false);
  
  // Theme
  theme = $state<'light' | 'dark'>('dark');
  
  // Derived
  get hasModal(): boolean {
    return this.activeModal !== 'none';
  }
  
  // ============================================
  // MODALS
  // ============================================
  
  openModal(type: ModalType, data: Record<string, unknown> = {}) {
    this.activeModal = type;
    this.modalData = data;
  }
  
  closeModal() {
    this.activeModal = 'none';
    this.modalData = {};
  }
  
  // ============================================
  // TOASTS
  // ============================================
  
  showToast(type: ToastType, message: string, duration = 4000) {
    const id = crypto.randomUUID();
    const toast: Toast = { id, type, message, duration };
    
    // Lecture hors suivi : un `$effect` qui affiche un message ne doit pas dépendre de la liste
    // qu'il modifie, sinon il se relance sans fin.
    this.toasts = [...untrack(() => this.toasts), toast];
    
    // Auto remove
    if (duration > 0) {
      setTimeout(() => {
        this.removeToast(id);
      }, duration);
    }
    
    return id;
  }
  
  removeToast(id: string) {
    this.toasts = this.toasts.filter(t => t.id !== id);
  }
  
  clearToasts() {
    this.toasts = [];
  }
  
  // Convenience methods
  success(message: string, duration?: number) {
    return this.showToast('success', message, duration);
  }
  
  error(message: string, duration?: number) {
    return this.showToast('error', message, duration);
  }
  
  warning(message: string, duration?: number) {
    return this.showToast('warning', message, duration);
  }
  
  info(message: string, duration?: number) {
    return this.showToast('info', message, duration);
  }
  
  // ============================================
  // COMMAND PALETTE
  // ============================================
  
  toggleCommandPalette() {
    this.commandPaletteOpen = !this.commandPaletteOpen;
  }
  
  openCommandPalette() {
    this.commandPaletteOpen = true;
  }
  
  closeCommandPalette() {
    this.commandPaletteOpen = false;
  }

  openShortcuts() {
    this.shortcutsOpen = true;
  }

  closeShortcuts() {
    this.shortcutsOpen = false;
  }

  toggleShortcuts() {
    this.shortcutsOpen = !this.shortcutsOpen;
  }

  openWhatsNew() {
    this.whatsNewOpen = true;
  }

  closeWhatsNew() {
    this.whatsNewOpen = false;
  }

  dismissUpdatePrompt() {
    this.updatePromptDismissed = true;
  }

  showUpdatePrompt() {
    this.updatePromptDismissed = false;
  }
  
  // ============================================
  // LOADING
  // ============================================
  
  startLoading(message = 'Loading...') {
    this.isLoading = true;
    this.loadingMessage = message;
  }
  
  stopLoading() {
    this.isLoading = false;
    this.loadingMessage = '';
  }
  
  // ============================================
  // SIDEBAR
  // ============================================
  
  toggleSidebar() {
    this.sidebarCollapsed = !this.sidebarCollapsed;
  }
  
  // ============================================
  // THEME
  // ============================================
  
  toggleTheme() {
    this.theme = this.theme === 'dark' ? 'light' : 'dark';
  }
  
  setTheme(theme: 'light' | 'dark') {
    this.theme = theme;
  }
}

// Singleton export
export const ui = new UIState();
