/**
 * LIGHTFRAME - Changelog / Updates Data
 * Static data for the /updates page and What's New popup
 */

export type UpdateCategory = 'feature' | 'enhancement' | 'fix' | 'update';
export type UpdateProduct = 'Builder' | 'CMS' | 'Security' | 'Design' | 'Performance' | 'Plugins' | 'AI' | 'Platform';

export interface ChangelogEntry {
  id: string;
  title: string;
  description: string;
  category: UpdateCategory;
  product: UpdateProduct;
  date: string;
  gradient: string;
}

export const changelog: ChangelogEntry[] = [
  {
    id: 'visual-page-builder',
    title: 'Visual Page Builder is live',
    description: 'Drag and drop widgets, edit properties in real-time, preview on any device. Build entire pages without writing a single line of code. Includes 15+ widgets, auto-save, undo/redo, and responsive preview.',
    category: 'feature',
    product: 'Builder',
    date: '2026-04-05',
    gradient: 'linear-gradient(135deg, #6366f1 0%, #8b5cf6 50%, #ec4899 100%)'
  },
  {
    id: 'wordpress-admin',
    title: 'WordPress-style admin panel',
    description: 'A complete admin interface inspired by WordPress with collapsible sidebar, dropdown menus, and 15+ management pages: Dashboard, Posts, Pages, Media, Comments, Collections, Users, Settings, Tools, and more.',
    category: 'feature',
    product: 'CMS',
    date: '2026-04-06',
    gradient: 'linear-gradient(135deg, #3b82f6 0%, #06b6d4 100%)'
  },
  {
    id: 'better-auth',
    title: 'Better Auth with Cloudflare D1',
    description: 'Migrated from Supabase Auth to Better Auth with Cloudflare D1 for edge-based authentication. Sessions are stored at the edge for ~5ms global response times. Supports email/password with passkeys coming soon.',
    category: 'enhancement',
    product: 'Security',
    date: '2026-04-07',
    gradient: 'linear-gradient(135deg, #10b981 0%, #059669 100%)'
  },
  {
    id: 'gsap-animations',
    title: 'GSAP scroll animations on landing page',
    description: 'Premium dark-themed landing page with GSAP ScrollTrigger animations. Hero stagger effects, infinite logo marquee, feature cards fade-in, pricing toggle, FAQ accordion, and smooth scroll transitions.',
    category: 'enhancement',
    product: 'Design',
    date: '2026-04-04',
    gradient: 'linear-gradient(135deg, #f59e0b 0%, #ef4444 100%)'
  },
  {
    id: 'd1-edge-database',
    title: 'Cloudflare D1 edge database',
    description: 'Database adapter pattern supporting Supabase, D1, and PostgreSQL. Published sites can be served from D1 at the edge for ~5ms global latency. Same code works for SaaS, self-hosted, and edge deployments.',
    category: 'enhancement',
    product: 'Performance',
    date: '2026-04-06',
    gradient: 'linear-gradient(135deg, #8b5cf6 0%, #6366f1 100%)'
  },
  {
    id: 'plugin-system',
    title: 'Plugin system with sandboxed capabilities',
    description: 'Secure plugin architecture with 12 capability types, 15 lifecycle hooks, and manifest validation. Plugins run in isolated Cloudflare Workers -- a broken plugin can never compromise your site.',
    category: 'feature',
    product: 'Plugins',
    date: '2026-04-06',
    gradient: 'linear-gradient(135deg, #ec4899 0%, #f43f5e 100%)'
  },
  {
    id: 'security-headers',
    title: 'Enterprise-grade security headers',
    description: 'All responses now include CSP, HSTS, X-Frame-Options, Permissions-Policy, and XSS protection. Published sites get a stricter CSP than the admin panel for maximum security.',
    category: 'fix',
    product: 'Security',
    date: '2026-04-06',
    gradient: 'linear-gradient(135deg, #14b8a6 0%, #0d9488 100%)'
  },
  {
    id: 'self-hosted',
    title: 'Self-hosted deployment options',
    description: 'Deploy Lightframe on your own infrastructure with one click. Support for Cloudflare Pages, Vercel, and Railway. Full Docker support coming soon. Same features as the SaaS, zero vendor lock-in.',
    category: 'feature',
    product: 'Platform',
    date: '2026-04-06',
    gradient: 'linear-gradient(135deg, #6366f1 0%, #3b82f6 100%)'
  }
];

/** Get the N most recent updates */
export function getLatestUpdates(count = 3): ChangelogEntry[] {
  return [...changelog]
    .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
    .slice(0, count);
}

/** Get updates by category */
export function getUpdatesByCategory(category: UpdateCategory): ChangelogEntry[] {
  return changelog.filter(e => e.category === category);
}

/** Get all unique products */
export function getProducts(): UpdateProduct[] {
  return [...new Set(changelog.map(e => e.product))];
}

/** Category labels and colors */
export const categoryConfig: Record<UpdateCategory, { label: string; color: string }> = {
  feature: { label: 'Feature', color: '#8b5cf6' },
  enhancement: { label: 'Enhancement', color: '#3b82f6' },
  fix: { label: 'Fix', color: '#10b981' },
  update: { label: 'Update', color: '#f59e0b' }
};
