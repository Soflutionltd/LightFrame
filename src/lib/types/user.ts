/**
 * LIGHTFRAME - User Type Definitions
 */

/** User plan types */
export type UserPlan = 'free' | 'pro' | 'business';

/** User profile */
export interface Profile {
  id: string;
  email: string;
  full_name?: string;
  avatar_url?: string;
  plan: UserPlan;
  stripe_customer_id?: string;
  created_at: string;
  updated_at: string;
}

/** Media item */
export interface MediaItem {
  id: string;
  site_id: string;
  filename: string;
  original_name: string;
  url: string;
  type: string;
  size: number;
  dimensions?: {
    width: number;
    height: number;
  };
  alt_text?: string;
  created_at: string;
}

/** Template */
export interface Template {
  id: string;
  name: string;
  slug: string;
  description?: string;
  category: string;
  thumbnail_url?: string;
  content: {
    blocks: import('./widget').Block[];
  };
  is_premium: boolean;
  created_at: string;
}
