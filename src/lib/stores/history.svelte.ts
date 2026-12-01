/**
 * LIGHTFRAME - History Store
 * Undo/Redo functionality using Svelte 5 runes
 */

import { editor } from './editor.svelte';
import type { PageContent } from '#lib/types/index.js';

class HistoryState {
  // State
  past = $state<PageContent[]>([]);
  future = $state<PageContent[]>([]);
  maxSize = 50;
  
  // Debounce for continuous actions
  private debounceTimeout: ReturnType<typeof setTimeout> | null = null;
  private lastActionTime = 0;
  private debounceDelay = 300;
  
  // Derived
  get canUndo(): boolean {
    return this.past.length > 0;
  }
  
  get canRedo(): boolean {
    return this.future.length > 0;
  }
  
  get undoCount(): number {
    return this.past.length;
  }
  
  get redoCount(): number {
    return this.future.length;
  }
  
  // ============================================
  // RECORD STATE
  // ============================================
  
  /**
   * Save current state to history.
   * Call this BEFORE making changes.
   */
  save() {
    if (!editor.page) return;
    
    // Deep clone current state
    const currentState = JSON.parse(JSON.stringify(editor.page.content));
    
    // Add to past, limit size
    this.past = [...this.past.slice(-this.maxSize + 1), currentState];
    
    // Clear future (new action invalidates redo stack)
    this.future = [];
  }
  
  /**
   * Save with debounce - for continuous actions like dragging
   */
  saveDebounced() {
    const now = Date.now();
    
    // If this is the first action in a while, save immediately
    if (now - this.lastActionTime > this.debounceDelay) {
      this.save();
    }
    
    this.lastActionTime = now;
    
    // Clear existing timeout
    if (this.debounceTimeout) {
      clearTimeout(this.debounceTimeout);
    }
    
    // Set new timeout for saving after actions stop
    this.debounceTimeout = setTimeout(() => {
      this.save();
    }, this.debounceDelay);
  }
  
  // ============================================
  // UNDO / REDO
  // ============================================
  
  undo() {
    if (!this.canUndo || !editor.page) return;
    
    // Get previous state
    const previous = this.past[this.past.length - 1];
    
    // Save current to future
    const current = JSON.parse(JSON.stringify(editor.page.content));
    this.future = [current, ...this.future];
    
    // Remove from past
    this.past = this.past.slice(0, -1);
    
    // Apply previous state
    editor.page = {
      ...editor.page,
      content: previous
    };
  }
  
  redo() {
    if (!this.canRedo || !editor.page) return;
    
    // Get next state
    const next = this.future[0];
    
    // Save current to past
    const current = JSON.parse(JSON.stringify(editor.page.content));
    this.past = [...this.past, current];
    
    // Remove from future
    this.future = this.future.slice(1);
    
    // Apply next state
    editor.page = {
      ...editor.page,
      content: next
    };
  }
  
  /**
   * Reporte dans chaque état gardé une modification venue d'une autre personne :
   * Annuler et Rétablir ne défont alors que nos propres changements.
   */
  transform(change: (content: PageContent) => PageContent) {
    this.past = this.past.map(change);
    this.future = this.future.map(change);
  }

  // ============================================
  // BATCH OPERATIONS
  // ============================================
  
  /**
   * Start a batch operation - saves state once at the beginning
   */
  beginBatch() {
    this.save();
  }
  
  /**
   * End batch - no-op but for semantic clarity
   */
  endBatch() {
    // Nothing needed, state was saved at beginBatch
  }
  
  // ============================================
  // CLEAR
  // ============================================
  
  clear() {
    this.past = [];
    this.future = [];
    if (this.debounceTimeout) {
      clearTimeout(this.debounceTimeout);
      this.debounceTimeout = null;
    }
  }
  
  /**
   * Initialize history with current state
   */
  initialize() {
    this.clear();
    // Save initial state
    if (editor.page) {
      const initialState = JSON.parse(JSON.stringify(editor.page.content));
      this.past = [initialState];
    }
  }
}

// Singleton export
export const history = new HistoryState();
