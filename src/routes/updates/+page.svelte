<!--
  LIGHTFRAME - Public changelog / updates (standalone marketing layout)
-->
<script lang="ts">
  import LightframeLogo from '#lib/components/brand/LightframeLogo.svelte';
  import BrandHead from '#lib/components/brand/BrandHead.svelte';
  import { changelog, categoryConfig, type UpdateCategory } from '#lib/utils/changelog.js';
  import { ArrowRight, Sparkles, Github, Twitter } from '#lib/components/icons.js';

  type FilterTab = 'all' | UpdateCategory;

  const filterTabs: { id: FilterTab; label: string }[] = [
    { id: 'all', label: 'All' },
    { id: 'feature', label: 'Features' },
    { id: 'enhancement', label: 'Enhancements' },
    { id: 'fix', label: 'Fixes' },
  ];

  let activeFilter = $state<FilterTab>('all');

  let filteredChangelog = $derived.by(() => {
    const base =
      activeFilter === 'all'
        ? [...changelog]
        : changelog.filter((e) => e.category === activeFilter);
    return base.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  });

  function formatDate(dateStr: string) {
    return new Date(dateStr).toLocaleDateString('en-US', {
      month: 'long',
      day: 'numeric',
      year: 'numeric',
    });
  }

  const githubHref = 'https://github.com/Soflutionltd/lightframe-cms';
  const twitterShareHref = `https://twitter.com/intent/tweet?text=${encodeURIComponent('Lightframe — page builder for Svelte')}&url=${encodeURIComponent(githubHref)}`;
</script>

<BrandHead />

<svelte:head>
  <title>Updates — Lightframe</title>
  <meta
    name="description"
    content="Follow Lightframe releases: new features, enhancements, and fixes."
  />
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin="anonymous" />
  <link
    href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap"
    rel="stylesheet"
  />
</svelte:head>

<div class="updates-page">
  <nav class="nav">
    <div class="nav-inner">
      <a href="/" class="nav-logo"><LightframeLogo height={24} /></a>
      <div class="nav-links">
        <a href="/#features">Features</a>
        <a href="/#pricing">Pricing</a>
        <a href="/download">Download</a>
        <a href="/updates" class="active" aria-current="page">Updates</a>
      </div>
      <div class="nav-actions">
        <a href="/app" class="nav-login">Log in</a>
        <a href="/app" class="nav-cta">
          Get Started
          <ArrowRight size={15} />
        </a>
      </div>
    </div>
  </nav>

  <main class="main">
    <section class="hero">
      <div class="hero-inner">
        <div class="hero-badge">
          <Sparkles size={14} />
          <span>Changelog</span>
        </div>
        <h1 class="hero-title">What's new at Lightframe</h1>
        <p class="hero-subtitle">
          Follow our latest updates, feature releases, and improvements
        </p>
      </div>
    </section>

    <section class="filters-section">
      <div class="section-inner">
        <div class="filter-tabs" role="tablist" aria-label="Filter updates">
          {#each filterTabs as tab (tab.id)}
            <button
              type="button"
              role="tab"
              class="filter-tab"
              class:active={activeFilter === tab.id}
              aria-selected={activeFilter === tab.id}
              onclick={() => (activeFilter = tab.id)}
            >
              {tab.label}
            </button>
          {/each}
        </div>
      </div>
    </section>

    <section class="grid-section">
      <div class="section-inner">
        <div class="cards-grid">
          {#each filteredChangelog as entry (entry.id)}
            <article class="update-card" id={entry.id}>
              <div
                class="card-thumb"
                style:height="180px"
                style:background={entry.gradient}
                aria-hidden="true"
              ></div>
              <div class="card-body">
                <div class="card-badges">
                  <span
                    class="badge badge-category"
                    style:--cat-color={categoryConfig[entry.category].color}
                  >
                    {categoryConfig[entry.category].label}
                  </span>
                  <span class="badge badge-product">{entry.product}</span>
                </div>
                <h3 class="card-title">{entry.title}</h3>
                <time class="card-date" datetime={entry.date}>{formatDate(entry.date)}</time>
                <p class="card-desc">{entry.description}</p>
                <a
                  class="card-link"
                  href="{githubHref}/releases"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Learn more
                  <span class="card-link-arrow" aria-hidden="true">
                    <ArrowRight size={16} />
                  </span>
                </a>
              </div>
            </article>
          {/each}
        </div>
      </div>
    </section>
  </main>

  <footer class="footer">
    <div class="footer-inner">
      <a href="/" class="nav-logo footer-logo"><LightframeLogo height={22} /></a>
      <div class="footer-bottom">
        <span>&copy; {new Date().getFullYear()} Lightframe. All rights reserved.</span>
        <div class="footer-socials">
          <a href={githubHref} target="_blank" rel="noopener noreferrer" aria-label="GitHub">
            <Github size={18} />
          </a>
          <a href={twitterShareHref} target="_blank" rel="noopener noreferrer" aria-label="Share on X">
            <Twitter size={18} />
          </a>
        </div>
      </div>
    </div>
  </footer>
</div>

<style>
  :global(body) {
    --lp-bg: #050012;
    --lp-bg-card: rgba(255, 255, 255, 0.03);
    --lp-border: rgba(255, 255, 255, 0.06);
    --lp-text: #ffffff;
    --lp-text-secondary: rgba(255, 255, 255, 0.6);
    --lp-text-muted: rgba(255, 255, 255, 0.35);
    --lp-primary: #8b5cf6;
    --lp-primary-light: #a78bfa;
    --lp-primary-glow: rgba(139, 92, 246, 0.3);
    --lp-accent: #ec4899;
    --lp-radius: 12px;
  }

  .updates-page {
    min-height: 100vh;
    display: flex;
    flex-direction: column;
    background: var(--lp-bg);
    color: var(--lp-text);
    font-family: 'Inter', -apple-system, sans-serif;
    overflow-x: hidden;
  }

  .section-inner {
    max-width: 1200px;
    margin: 0 auto;
    padding: 0 32px;
    width: 100%;
  }

  .nav {
    position: sticky;
    top: 0;
    left: 0;
    right: 0;
    z-index: 100;
    background: rgba(5, 0, 18, 0.7);
    backdrop-filter: blur(20px);
    -webkit-backdrop-filter: blur(20px);
    border-bottom: 1px solid var(--lp-border);
  }

  .nav-inner {
    max-width: 1200px;
    margin: 0 auto;
    padding: 0 32px;
    height: 64px;
    display: flex;
    align-items: center;
    justify-content: space-between;
  }

  .nav-logo {
    display: inline-flex;
    align-items: center;
    color: var(--lp-text);
    text-decoration: none;
    --lf-mark-core: #fff3d6;
    --lf-mark-mid: #ffc75f;
  }

  .nav-links {
    display: flex;
    gap: 36px;
  }

  .nav-links a {
    font-size: 14px;
    font-weight: 500;
    color: var(--lp-text-secondary);
    text-decoration: none;
    transition: color 0.2s ease;
  }

  .nav-links a:hover {
    color: var(--lp-text);
  }

  .nav-links a.active {
    color: var(--lp-primary-light);
  }

  .nav-actions {
    display: flex;
    align-items: center;
    gap: 16px;
  }

  .nav-login {
    font-size: 14px;
    font-weight: 500;
    color: var(--lp-text-secondary);
    text-decoration: none;
    transition: color 0.2s ease;
  }

  .nav-login:hover {
    color: var(--lp-text);
  }

  .nav-cta {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 9px 20px;
    background: var(--lp-primary);
    color: white;
    font-size: 14px;
    font-weight: 600;
    border-radius: 10px;
    text-decoration: none;
    box-shadow:
      inset 0 1px 0 rgba(255, 255, 255, 0.2),
      0 2px 8px var(--lp-primary-glow);
    transition: all 0.2s ease;
  }

  .nav-cta:hover {
    transform: translateY(-1px);
    box-shadow:
      inset 0 1px 0 rgba(255, 255, 255, 0.2),
      0 4px 16px var(--lp-primary-glow);
  }

  .main {
    flex: 1;
  }

  .hero {
    padding: 120px 0 48px;
    text-align: center;
  }

  .hero-inner {
    max-width: 720px;
    margin: 0 auto;
    padding: 0 32px;
  }

  .hero-badge {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    padding: 6px 16px;
    background: rgba(139, 92, 246, 0.1);
    border: 1px solid rgba(139, 92, 246, 0.2);
    border-radius: 100px;
    font-size: 13px;
    font-weight: 500;
    color: var(--lp-primary-light);
    margin-bottom: 24px;
  }

  .hero-title {
    font-size: clamp(2rem, 4.5vw, 3.25rem);
    font-weight: 800;
    line-height: 1.12;
    letter-spacing: -0.03em;
    margin: 0 0 16px;
    color: var(--lp-text);
  }

  .hero-subtitle {
    font-size: 1.125rem;
    line-height: 1.65;
    color: var(--lp-text-secondary);
    margin: 0;
    max-width: 36rem;
    margin-left: auto;
    margin-right: auto;
  }

  .filters-section {
    padding-bottom: 32px;
  }

  .filter-tabs {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
    justify-content: center;
  }

  .filter-tab {
    padding: 10px 20px;
    border-radius: 100px;
    font-size: 14px;
    font-weight: 600;
    cursor: pointer;
    border: 1px solid var(--lp-border);
    background: var(--lp-bg-card);
    color: var(--lp-text-secondary);
    transition: all 0.25s ease;
  }

  .filter-tab:hover {
    color: var(--lp-text);
    border-color: rgba(255, 255, 255, 0.12);
  }

  .filter-tab.active {
    background: var(--lp-primary);
    color: white;
    border-color: var(--lp-primary);
    box-shadow: 0 4px 20px var(--lp-primary-glow);
  }

  .grid-section {
    padding-bottom: 96px;
  }

  .cards-grid {
    display: grid;
    grid-template-columns: 1fr;
    gap: 28px;
  }

  @media (min-width: 900px) {
    .cards-grid {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }

  .update-card {
    min-width: 0;
    background: var(--lp-bg-card);
    border: 1px solid var(--lp-border);
    border-radius: 16px;
    overflow: hidden;
    transition:
      transform 0.3s ease,
      box-shadow 0.3s ease,
      border-color 0.3s ease;
    box-shadow:
      0 1px 2px rgba(0, 0, 0, 0.05),
      0 4px 12px rgba(0, 0, 0, 0.08),
      0 12px 40px rgba(0, 0, 0, 0.06);
  }

  .update-card:hover {
    transform: translateY(-6px);
    border-color: rgba(255, 255, 255, 0.1);
    box-shadow:
      0 4px 12px rgba(0, 0, 0, 0.12),
      0 16px 48px rgba(0, 0, 0, 0.14),
      0 0 0 1px rgba(139, 92, 246, 0.15);
  }

  .card-thumb {
    width: 100%;
    min-height: 180px;
  }

  .card-body {
    padding: 24px 28px 28px;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .card-badges {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }

  .badge {
    display: inline-flex;
    align-items: center;
    padding: 4px 10px;
    border-radius: 8px;
    font-size: 12px;
    font-weight: 600;
    letter-spacing: 0.01em;
  }

  .badge-category {
    background: color-mix(in srgb, var(--cat-color) 18%, transparent);
    color: var(--cat-color);
    border: 1px solid color-mix(in srgb, var(--cat-color) 35%, transparent);
  }

  .badge-product {
    background: rgba(255, 255, 255, 0.06);
    color: var(--lp-text-muted);
    border: 1px solid var(--lp-border);
  }

  .card-title {
    font-size: 1.25rem;
    font-weight: 700;
    line-height: 1.25;
    letter-spacing: -0.02em;
    margin: 0;
    color: var(--lp-text);
  }

  .card-date {
    font-size: 13px;
    font-weight: 500;
    color: var(--lp-text-muted);
  }

  .card-desc {
    font-size: 15px;
    line-height: 1.65;
    color: var(--lp-text-secondary);
    margin: 0;
  }

  .card-link {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    margin-top: 4px;
    font-size: 14px;
    font-weight: 600;
    color: var(--lp-primary-light);
    text-decoration: none;
    transition: color 0.2s ease, gap 0.2s ease;
  }

  .card-link:hover {
    color: var(--lp-text);
    gap: 10px;
  }

  .card-link-arrow {
    display: inline-flex;
    flex-shrink: 0;
  }

  .footer {
    border-top: 1px solid var(--lp-border);
    padding: 48px 0 40px;
    margin-top: auto;
  }

  .footer-inner {
    max-width: 1200px;
    margin: 0 auto;
    padding: 0 32px;
    display: flex;
    flex-direction: column;
    gap: 28px;
    align-items: flex-start;
  }

  .footer-logo {
    text-decoration: none;
  }

  .footer-bottom {
    width: 100%;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    padding-top: 8px;
    border-top: 1px solid var(--lp-border);
    font-size: 14px;
    color: var(--lp-text-muted);
  }

  .footer-socials {
    display: flex;
    gap: 16px;
  }

  .footer-socials a {
    color: var(--lp-text-muted);
    transition: color 0.2s ease;
  }

  .footer-socials a:hover {
    color: var(--lp-text);
  }

  @media (max-width: 900px) {
    .nav-links {
      display: none;
    }
  }

  @media (max-width: 600px) {
    .nav-inner,
    .section-inner {
      padding-left: 20px;
      padding-right: 20px;
    }

    .hero-inner {
      padding-left: 20px;
      padding-right: 20px;
    }

    .card-body {
      padding: 20px 22px 24px;
    }
  }
</style>
