/**
 * LIGHTFRAME - Type Definitions Index
 * Central export for all types
 */

// Widget types
export type {
  WidgetCategory,
  PropType,
  PropOption,
  PropSchema,
  WidgetDefinition,
  BlockBinding,
  Block,
  EditableBlock
} from './widget';

// Inquiry types (demandes d'intérêt du site public)
export type {
  InquirySubjectType,
  InquiryStatus,
  Inquiry,
  CreateInquiryPayload
} from './inquiry';

// Page types
export type {
  PageStatus,
  PageContent,
  PageSEO,
  Page,
  CreatePagePayload,
  UpdatePagePayload
} from './page';

// Site types
export type {
  GlobalStyles,
  InstalledFont,
  InstalledFontFile,
  SEODefaults,
  Site,
  SiteSettings,
  CreateSitePayload,
  UpdateSitePayload
} from './site';

// User types
export type {
  UserPlan,
  Profile,
  MediaItem,
  Template
} from './user';

/** Device breakpoints for responsive preview */
export type Device = 'desktop' | 'tablet' | 'mobile';

/** Device width configurations */
export const DEVICE_WIDTHS: Record<Device, number> = {
  desktop: 1280,
  tablet: 768,
  mobile: 375
};
