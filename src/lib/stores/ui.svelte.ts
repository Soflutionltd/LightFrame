/**
 * LIGHTFRAME - UI Store
 * Global UI state using Svelte 5 runes
 */

import { untrack } from 'svelte';
import type { AdminUpdateSummary } from '#lib/utils/manual-update.js';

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

/** Options d'une demande de confirmation dans l'administration. */
export interface ConfirmOptions {
  title?: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  /** `danger` place le focus initial sur Annuler ; `default` place le focus sur Confirmer. */
  tone?: 'danger' | 'default';
}

export interface ConfirmRequest extends ConfirmOptions {
  tone: 'danger' | 'default';
}

class UIState {
  // Modal state
  activeModal = $state<ModalType>('none');
  modalData = $state<Record<string, unknown>>({});
  private whatsNewSeenVersions = new Set<string>();

  // Confirmation dialog state
  confirmRequest = $state<ConfirmRequest | null>(null);
  private confirmResolver: ((accepted: boolean) => void) | null = null;
  
  // Toast notifications
  toasts = $state<Toast[]>([]);
  
  // Command palette
  commandPaletteOpen = $state(false);

  // Keyboard shortcuts help overlay
  shortcutsOpen = $state(false);

  // Fenêtre « Nouveautés » des mises à jour
  whatsNewOpen = $state(false);

  // Fenêtre de mise à jour manuelle (ouverte depuis la barre du haut ou Extensions)
  manualUpdateOpen = $state(false);

  // Résumé courant des mises à jour de l'instance (partagé entre topbar, sidebar et modale)
  adminUpdateSummary = $state<AdminUpdateSummary | null>(null);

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

  /**
   * Ouvre une boîte de confirmation avec focus clavier sécurisé (Annuler par défaut pour une
   * action destructrice, Confirmer pour une action réversible).
   */
  confirm(options: ConfirmOptions): Promise<boolean> {
    if (this.confirmResolver) {
      this.confirmResolver(false);
      this.confirmResolver = null;
    }
    this.confirmRequest = { ...options, tone: options.tone ?? 'danger' };
    return new Promise<boolean>((resolve) => {
      this.confirmResolver = resolve;
    });
  }

  resolveConfirm(accepted: boolean) {
    const resolver = this.confirmResolver;
    this.confirmResolver = null;
    this.confirmRequest = null;
    resolver?.(accepted);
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

  /** Vrai si cette version a déjà été vue ou fermée dans cette session ou ce navigateur. */
  isWhatsNewSeen(version: string): boolean {
    if (!version) return false;
    if (this.whatsNewSeenVersions.has(version)) return true;
    if (typeof window === 'undefined') return false;
    try {
      return window.localStorage.getItem('lf:whats-new-seen') === version;
    } catch {
      return false;
    }
  }

  /** Mémorise immédiatement côté client que les nouveautés de cette version ont été vues/fermées. */
  markWhatsNewSeen(version: string) {
    if (!version) return;
    this.whatsNewSeenVersions.add(version);
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.setItem('lf:whats-new-seen', version);
    } catch {
      // Navigation privée / quota : le Set en mémoire protège quand même toute la session.
    }
  }

  openManualUpdate() {
    this.manualUpdateOpen = true;
  }

  closeManualUpdate() {
    this.manualUpdateOpen = false;
  }

  setAdminUpdateSummary(summary: AdminUpdateSummary | null) {
    this.adminUpdateSummary = summary;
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
