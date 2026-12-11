/**
 * LIGHTFRAME - Widget Type Definitions
 * Types for widget definitions and prop schemas
 */

/** Widget categories */
export type WidgetCategory = 'layout' | 'basic' | 'media' | 'forms' | 'content' | 'navigation';

/** Prop schema types */
export type PropType = 'text' | 'textarea' | 'number' | 'color' | 'select' | 'toggle' | 'image' | 'link' | 'array' | 'spacing' | 'font';

/** Prop schema option for select fields */
export interface PropOption {
  label: string;
  value: string;
}

/** Schema for a single prop */
export interface PropSchema {
  key: string;
  label: string;
  type: PropType;
  options?: PropOption[];
  default?: unknown;
  placeholder?: string;
  min?: number;
  max?: number;
  step?: number;
  group?: string;
  /** Champs typés pour chaque élément d'un prop de type `array`. */
  itemSchema?: PropSchema[];
  /** Clé utilisée comme titre d'aperçu d'un élément dans l'éditeur visuel de liste. */
  itemLabelKey?: string;
}

/** Widget definition */
export interface WidgetDefinition {
  id: string;
  name: string;
  icon: string;
  category: WidgetCategory;
  description?: string;
  defaultProps: Record<string, unknown>;
  defaultStyles: Record<string, string>;
  propsSchema: PropSchema[];
  stylesSchema?: PropSchema[];
  isContainer?: boolean;
}

/**
 * Liaison d'une prop à une donnée du contexte de rendu (œuvre courante, item de
 * collection…). Volontairement limité à un chemin de champ : pas d'expressions,
 * pas de calcul — le renderer reste prévisible et le format est celui prévu
 * par le schéma cible (`bindings` de LFBlock).
 *
 * Exemple : `{ title: { kind: 'field', path: 'item.title' } }`
 */
export interface BlockBinding {
  kind: 'field';
  path: string;
}

/** Visibilité d'un bloc par point de rupture (`false` = masqué sur cet appareil). */
export interface BlockVisibility {
  desktop?: boolean;
  tablet?: boolean;
  mobile?: boolean;
}

/** Animation d'apparition au scroll d'un bloc (CSS + IntersectionObserver léger). */
export type BlockAnimationType =
  | 'none'
  | 'fade-in'
  | 'slide-up'
  | 'slide-left'
  | 'slide-right'
  | 'scale-in';

export interface BlockAnimation {
  type: BlockAnimationType;
  durationMs?: number;
  delayMs?: number;
}

/** Block instance - what gets saved to the database */
export interface Block {
  id: string;
  component: string;
  props: Record<string, unknown>;
  /**
   * Props liées au contexte, résolues au rendu. Prioritaires sur `props`,
   * qui sert alors de valeur de repli (aperçu éditeur, contexte absent).
   */
  bindings?: Record<string, BlockBinding>;
  styles: Record<string, string>;
  /** Styles appliqués au survol (`:hover`) côté rendu public (CSS pur). */
  hoverStyles?: Record<string, string>;
  /** Visibilité par appareil (desktop / tablet / mobile). */
  visibility?: BlockVisibility;
  /** Animation d'apparition au scroll (respecte `prefers-reduced-motion`). */
  animation?: BlockAnimation;
  children?: Block[];
  responsive?: {
    tablet?: {
      props?: Record<string, unknown>;
      styles?: Record<string, string>;
    };
    mobile?: {
      props?: Record<string, unknown>;
      styles?: Record<string, string>;
    };
  };
}

/** Block with editing metadata */
export interface EditableBlock extends Block {
  isSelected?: boolean;
  isHovered?: boolean;
  isDragging?: boolean;
}
