<!--
  LIGHTFRAME - Download / Get Started Page
  Cloud géré, ou archive de la dernière version à installer sur son propre compte Cloudflare.
  Le bouton mène à /download/latest, qui redirige vers le fichier de la version publiée : le même
  que sur GitHub.
-->
<script lang="ts">
  import LightframeLogo from '#lib/components/brand/LightframeLogo.svelte';
  import BrandHead from '#lib/components/brand/BrandHead.svelte';
  import { onMount } from 'svelte';
  import {
    ArrowRight, Cloud, Globe, Github, Download,
    Check, ChevronDown, Zap, Shield, Code,
    Sparkles, Play, Layers
  } from '#lib/components/icons.js';

  let { data } = $props();

  let openFaq = $state<number | null>(null);
  let sizeMb = $derived(data.release ? (data.release.size / 1024 / 1024).toFixed(1) : null);

  function toggleFaq(i: number) {
    openFaq = openFaq === i ? null : i;
  }

  const faqs = [
    { q: 'Is the self-hosted version really free?', a: 'Yes, 100% free under the PolyForm Shield license, for your own sites and the sites you build for clients. You only pay for your own hosting (Cloudflare free tier is enough for most sites).' },
    { q: 'What database do I need?', a: 'None to set up yourself: the installer creates a Cloudflare D1 database and an R2 bucket for media on your own Cloudflare account.' },
    { q: 'Can I migrate from self-hosted to Cloud later?', a: 'Yes. Export your JSON data and import it into Lightframe Cloud. The format is identical.' },
    { q: 'Do I get updates automatically?', a: 'On Lightframe Cloud, yes. Self-hosted: your admin shows each new version and installs it with one click, or by itself if you check automatic updates. This needs a Cloudflare API token of your account; without one, download the new release and run its installer.' },
    { q: 'What is the difference between Cloud and self-hosted?', a: 'Same features, same code. Cloud is managed by us (zero maintenance). Self-hosted is managed by you (full control).' },
  ];

  onMount(() => {
    // Fade-in animations
    const reveals = document.querySelectorAll('.reveal');
    const observer = new IntersectionObserver((entries) => {
      entries.forEach(entry => {
        if (entry.isIntersecting) {
          (entry.target as HTMLElement).style.opacity = '1';
          (entry.target as HTMLElement).style.transform = 'translateY(0)';
        }
      });
    }, { threshold: 0.1 });
    reveals.forEach(el => observer.observe(el));
    return () => observer.disconnect();
  });
</script>

<BrandHead />

<svelte:head>
  <title>Download Lightframe - Free & Open Source CMS + Page Builder</title>
  <meta name="description" content="Get Lightframe for free. Use our cloud service or install it on your own Cloudflare account. Source available, no vendor lock-in." />
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin="anonymous" />
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap" rel="stylesheet" />
</svelte:head>

<div class="page">
  <!-- Nav -->
  <nav class="nav">
    <div class="nav-inner">
      <a href="/" class="nav-logo"><LightframeLogo height={24} /></a>
      <div class="nav-links">
        <a href="/#features">Features</a>
        <a href="/#pricing">Pricing</a>
        <a href="/download" class="active">Download</a>
        <a href="/updates">Updates</a>
      </div>
      <a href="/app" class="nav-cta">
        Dashboard
        <ArrowRight size={15} />
      </a>
    </div>
  </nav>

  <!-- Hero -->
  <section class="hero">
    <div class="hero-inner">
      <div class="pill">
        <Download size={14} />
        Get Lightframe
      </div>
      <h1>Start building for free.<br /><span class="gradient">Choose your setup.</span></h1>
      <p class="hero-sub">Use our managed cloud or deploy on your own infrastructure. Same features, same code, your choice.</p>
    </div>
  </section>

  <!-- Options -->
  <section class="options">
    <div class="options-inner">
      <!-- Cloud -->
      <div class="option-card cloud reveal">
        <div class="option-badge recommended">Recommended</div>
        <div class="option-icon cloud-icon">
          <Cloud size={32} />
        </div>
        <h2>Lightframe Cloud</h2>
        <p class="option-desc">We handle hosting, database, updates, and backups. You focus on building your site.</p>

        <ul class="option-features">
          <li><Check size={16} /> Free plan available</li>
          <li><Check size={16} /> No setup required</li>
          <li><Check size={16} /> Automatic updates</li>
          <li><Check size={16} /> Global CDN included</li>
          <li><Check size={16} /> SSL certificate included</li>
          <li><Check size={16} /> Priority support (Pro)</li>
        </ul>

        <a href="/app" class="btn-primary-lg">
          Start Building Free
          <ArrowRight size={18} />
        </a>

        <span class="option-note">No credit card required</span>
      </div>

      <!-- Self-hosted -->
      <div class="option-card self reveal">
        <div class="option-badge oss">Open Source</div>
        <div class="option-icon self-icon">
          <Code size={32} />
        </div>
        <h2>Self-Hosted</h2>
        <p class="option-desc">Install Lightframe on your own Cloudflare account. Full control, no vendor lock-in, free under the PolyForm Shield license.</p>

        <ul class="option-features">
          <li><Check size={16} /> 100% free (PolyForm Shield license)</li>
          <li><Check size={16} /> Runs on your Cloudflare account</li>
          <li><Check size={16} /> Your data stays with you</li>
          <li><Check size={16} /> One-click or automatic updates</li>
          <li><Check size={16} /> Signed releases</li>
          <li><Check size={16} /> Community support</li>
        </ul>

        {#if data.release}
          <div class="deploy-buttons">
            <a href="/download/latest" class="deploy-btn cf" data-sveltekit-reload>
              <Download size={18} />
              Download Lightframe {data.release.version}
            </a>
          </div>
          <p class="option-note">ZIP, {sizeMb} MB. SHA-256: <code class="fingerprint">{data.release.sha256}</code></p>

          <a href={data.release.releasesUrl} target="_blank" rel="noopener" class="github-link">
            <Github size={18} />
            Same file on GitHub
          </a>
        {:else}
          <p class="option-note">The public release is not available right now. Please come back in a moment.</p>
        {/if}
      </div>
    </div>
  </section>

  <!-- Setup Guide -->
  <section class="setup reveal">
    <div class="setup-inner">
      <div class="pill">
        <Sparkles size={14} />
        Quick Setup
      </div>
      <h2>Self-hosted in 3 steps</h2>
      <p class="setup-sub">Everything you need to get Lightframe running on your own Cloudflare account.</p>

      <div class="steps">
        <div class="step">
          <div class="step-num">1</div>
          <div class="step-content">
            <h3>Download and unzip</h3>
            <p>The release is already built: nothing to compile. You only need a Cloudflare account and Node.js 20 or newer.</p>
            <code class="code-block">unzip lightframe-v*.zip -d lightframe<br/>cd lightframe</code>
          </div>
        </div>

        <div class="step">
          <div class="step-num">2</div>
          <div class="step-content">
            <h3>Run the installer</h3>
            <p>It signs you in to Cloudflare in your browser, then creates the database, the media bucket and the site on your account:</p>
            <code class="code-block">node install.mjs --name my-site</code>
          </div>
        </div>

        <div class="step">
          <div class="step-num">3</div>
          <div class="step-content">
            <h3>Create your site</h3>
            <p>Open the address printed by the installer, followed by <code>/setup</code>, to create your admin account and your first site.</p>
            <code class="code-block">https://my-site.your-subdomain.workers.dev/setup</code>
          </div>
        </div>
      </div>

      <div class="setup-done">
        <Zap size={20} />
        <span>That's it. Your CMS is live.</span>
      </div>
    </div>
  </section>

  <!-- Requirements -->
  <section class="requirements reveal">
    <div class="req-inner">
      <h2>Requirements</h2>
      <div class="req-grid">
        <div class="req-card">
          <h3>Hosting</h3>
          <p>A Cloudflare account. The free Workers plan is enough for most sites.</p>
          <div class="req-options">
            <span>Cloudflare Workers</span>
            <span>100,000 requests a day (free)</span>
          </div>
        </div>
        <div class="req-card">
          <h3>Database</h3>
          <p>Cloudflare D1, created by the installer.</p>
          <div class="req-options">
            <span>Cloudflare D1</span>
            <span>500 MB per database (free)</span>
          </div>
        </div>
        <div class="req-card">
          <h3>Storage</h3>
          <p>Cloudflare R2 for media, created by the installer.</p>
          <div class="req-options">
            <span>Cloudflare R2</span>
            <span>10 GB (free)</span>
          </div>
        </div>
      </div>
    </div>
  </section>

  <!-- FAQ -->
  <section class="faq reveal">
    <div class="faq-inner">
      <h2>Frequently Asked Questions</h2>
      <div class="faq-list">
        {#each faqs as faq, i}
          <div class="faq-item">
            <button class="faq-trigger" class:open={openFaq === i} onclick={() => toggleFaq(i)}>
              <span>{faq.q}</span>
              <ChevronDown size={20} />
            </button>
            {#if openFaq === i}
              <div class="faq-answer"><p>{faq.a}</p></div>
            {/if}
          </div>
        {/each}
      </div>
    </div>
  </section>

  <!-- Footer CTA -->
  <section class="footer-cta">
    <div class="fcta-inner">
      <h2>Ready to build?</h2>
      <p>Start with Lightframe Cloud for the easiest experience, or self-host for full control.</p>
      <div class="fcta-actions">
        <a href="/app" class="btn-primary-lg">
          Start Free on Cloud
          <ArrowRight size={18} />
        </a>
        <a href="https://github.com/Soflutionltd/lightframe-cms" target="_blank" rel="noopener" class="btn-secondary-lg">
          <Github size={18} />
          View Source
        </a>
      </div>
    </div>
  </section>

  <!-- Footer -->
  <footer class="footer">
    <div class="footer-inner">
      <span class="nav-logo"><LightframeLogo height={22} /></span>
      <span class="footer-copy">&copy; 2026 Soflution Ltd. PolyForm Shield license.</span>
      <div class="footer-links">
        <a href="/">Home</a>
        <a href="/#features">Features</a>
        <a href="/#pricing">Pricing</a>
        <a href="https://github.com/Soflutionltd/lightframe-cms" target="_blank" rel="noopener">GitHub</a>
      </div>
    </div>
  </footer>
</div>

<style>
  :global(body) {
    --lp-bg: #050012;
    --lp-bg-secondary: #0a0620;
    --lp-bg-card: rgba(255, 255, 255, 0.03);
    --lp-border: rgba(255, 255, 255, 0.06);
    --lp-border-hover: rgba(255, 255, 255, 0.12);
    --lp-text: #ffffff;
    --lp-text-secondary: rgba(255, 255, 255, 0.6);
    --lp-text-muted: rgba(255, 255, 255, 0.35);
    --lp-primary: #8b5cf6;
    --lp-primary-light: #a78bfa;
    --lp-primary-glow: rgba(139, 92, 246, 0.3);
    --lp-accent: #ec4899;
  }

  .page {
    background: var(--lp-bg);
    color: var(--lp-text);
    font-family: 'Inter', -apple-system, sans-serif;
    min-height: 100vh;
  }

  .page :is(h1, h2, h3) { color: var(--lp-text); }

  .reveal {
    opacity: 0;
    transform: translateY(30px);
    transition: all 0.6s ease;
  }

  .gradient {
    background: linear-gradient(135deg, var(--lp-primary), var(--lp-accent));
    -webkit-background-clip: text;
    -webkit-text-fill-color: transparent;
    background-clip: text;
  }

  .pill {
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
    margin-bottom: 20px;
  }

  /* Nav */
  .nav { position: fixed; top: 0; left: 0; right: 0; z-index: 100; background: rgba(5,0,18,0.7); backdrop-filter: blur(20px); border-bottom: 1px solid var(--lp-border); }
  .nav-inner { max-width: 1200px; margin: 0 auto; padding: 0 32px; height: 64px; display: flex; align-items: center; justify-content: space-between; }
  .nav-logo {
    display: inline-flex;
    align-items: center;
    color: var(--lp-text);
    text-decoration: none;
    --lf-mark-core: #fff3d6;
    --lf-mark-mid: #ffc75f;
  }
  .nav-links { display: flex; gap: 36px; }
  .nav-links a { font-size: 14px; font-weight: 500; color: var(--lp-text-secondary); text-decoration: none; transition: color 0.2s; }
  .nav-links a:hover, .nav-links a.active { color: var(--lp-text); }
  .nav-cta { display: inline-flex; align-items: center; gap: 6px; padding: 9px 20px; background: var(--lp-primary); color: white; font-size: 14px; font-weight: 600; border-radius: 10px; text-decoration: none; box-shadow: inset 0 1px 0 rgba(255,255,255,0.2), 0 2px 8px var(--lp-primary-glow); transition: all 0.2s; }
  .nav-cta:hover { transform: translateY(-1px); box-shadow: inset 0 1px 0 rgba(255,255,255,0.2), 0 4px 16px var(--lp-primary-glow); }

  /* Hero */
  .hero { padding: 140px 0 60px; text-align: center; position: relative; }
  .hero::before { content: ''; position: absolute; top: -200px; left: 50%; transform: translateX(-50%); width: 800px; height: 800px; background: radial-gradient(circle, rgba(139,92,246,0.12) 0%, transparent 70%); pointer-events: none; }
  .hero-inner { max-width: 800px; margin: 0 auto; padding: 0 32px; position: relative; z-index: 1; }
  .hero h1 { font-size: clamp(2.2rem, 5vw, 3.5rem); font-weight: 800; line-height: 1.1; letter-spacing: -0.03em; margin: 0 0 20px; }
  .hero-sub { font-size: 1.15rem; color: var(--lp-text-secondary); line-height: 1.7; margin: 0; max-width: 550px; margin-left: auto; margin-right: auto; }

  /* Options */
  .options { padding: 60px 0 100px; }
  .options-inner { max-width: 1000px; margin: 0 auto; padding: 0 32px; display: grid; grid-template-columns: 1fr 1fr; gap: 24px; }

  .option-card { background: var(--lp-bg-card); border: 1px solid var(--lp-border); border-radius: 20px; padding: 40px 36px; position: relative; transition: all 0.3s; }
  .option-card:hover { border-color: var(--lp-border-hover); }
  .option-card.cloud { border-color: rgba(139,92,246,0.3); background: rgba(139,92,246,0.04); }

  .option-badge { position: absolute; top: -12px; left: 32px; padding: 4px 14px; font-size: 12px; font-weight: 600; border-radius: 100px; }
  .option-badge.recommended { background: var(--lp-primary); color: white; box-shadow: 0 2px 8px var(--lp-primary-glow); }
  .option-badge.oss { background: rgba(255,255,255,0.08); color: var(--lp-text-secondary); border: 1px solid var(--lp-border); }

  .option-icon { width: 64px; height: 64px; display: flex; align-items: center; justify-content: center; border-radius: 16px; margin-bottom: 24px; }
  .cloud-icon { background: rgba(139,92,246,0.1); color: var(--lp-primary-light); }
  .self-icon { background: rgba(255,255,255,0.05); color: var(--lp-text-secondary); }

  .option-card h2 { font-size: 1.5rem; font-weight: 700; margin: 0 0 12px; letter-spacing: -0.02em; }
  .option-desc { font-size: 0.95rem; color: var(--lp-text-secondary); line-height: 1.6; margin: 0 0 24px; }

  .option-features { list-style: none; display: flex; flex-direction: column; gap: 12px; margin-bottom: 32px; }
  .option-features li { display: flex; align-items: center; gap: 10px; font-size: 0.9rem; color: var(--lp-text-secondary); }
  .option-features li :global(svg) { color: var(--lp-primary-light); flex-shrink: 0; }

  .btn-primary-lg { display: flex; align-items: center; justify-content: center; gap: 8px; padding: 14px 28px; background: var(--lp-primary); color: white; font-size: 16px; font-weight: 600; border-radius: 12px; text-decoration: none; box-shadow: inset 0 1px 0 rgba(255,255,255,0.2), 0 4px 16px var(--lp-primary-glow); transition: all 0.25s; }
  .btn-primary-lg:hover { transform: translateY(-2px); box-shadow: inset 0 1px 0 rgba(255,255,255,0.25), 0 8px 30px var(--lp-primary-glow); }

  .btn-secondary-lg { display: flex; align-items: center; justify-content: center; gap: 8px; padding: 14px 28px; background: rgba(255,255,255,0.04); border: 1px solid var(--lp-border); color: var(--lp-text); font-size: 16px; font-weight: 500; border-radius: 12px; text-decoration: none; transition: all 0.25s; }
  .btn-secondary-lg:hover { background: rgba(255,255,255,0.08); border-color: var(--lp-border-hover); }

  .option-note { display: block; text-align: center; font-size: 13px; color: var(--lp-text-muted); margin-top: 12px; }

  /* Deploy buttons */
  .deploy-buttons { display: flex; flex-direction: column; gap: 10px; margin-bottom: 20px; }
  .deploy-btn { display: flex; align-items: center; justify-content: center; gap: 10px; padding: 13px 20px; border-radius: 12px; font-size: 14px; font-weight: 600; text-decoration: none; transition: all 0.2s; border: 1px solid var(--lp-border); }
  .deploy-btn.cf { background: rgba(245,158,11,0.08); color: #f59e0b; border-color: rgba(245,158,11,0.2); }
  .deploy-btn.cf:hover { background: rgba(245,158,11,0.15); transform: translateY(-1px); }

  .fingerprint { font-size: 11px; word-break: break-all; }
  .github-link { display: flex; align-items: center; justify-content: center; gap: 8px; font-size: 14px; color: var(--lp-text-muted); text-decoration: none; transition: color 0.2s; }
  .github-link:hover { color: var(--lp-text); }

  /* Setup */
  .setup { padding: 100px 0; border-top: 1px solid var(--lp-border); }
  .setup-inner { max-width: 700px; margin: 0 auto; padding: 0 32px; text-align: center; }
  .setup h2 { font-size: 2rem; font-weight: 700; margin: 0 0 12px; letter-spacing: -0.02em; }
  .setup-sub { font-size: 1rem; color: var(--lp-text-secondary); margin: 0 0 48px; }

  .steps { display: flex; flex-direction: column; gap: 32px; text-align: left; }
  .step { display: flex; gap: 20px; }
  .step-num { width: 40px; height: 40px; display: flex; align-items: center; justify-content: center; background: rgba(139,92,246,0.1); border: 1px solid rgba(139,92,246,0.2); border-radius: 12px; font-size: 16px; font-weight: 700; color: var(--lp-primary-light); flex-shrink: 0; }
  .step-content h3 { font-size: 1.1rem; font-weight: 600; margin: 0 0 8px; }
  .step-content p { font-size: 0.9rem; color: var(--lp-text-secondary); margin: 0 0 12px; line-height: 1.5; }

  .code-block { display: block; padding: 14px 18px; background: rgba(0,0,0,0.3); border: 1px solid var(--lp-border); border-radius: 10px; font-family: 'JetBrains Mono', monospace; font-size: 13px; color: var(--lp-text-secondary); line-height: 1.6; overflow-x: auto; }

  .setup-done { display: flex; align-items: center; justify-content: center; gap: 10px; margin-top: 40px; padding: 16px; background: rgba(16,185,129,0.08); border: 1px solid rgba(16,185,129,0.2); border-radius: 12px; color: #34d399; font-size: 15px; font-weight: 600; }

  /* Requirements */
  .requirements { padding: 80px 0; }
  .req-inner { max-width: 1000px; margin: 0 auto; padding: 0 32px; }
  .req-inner h2 { font-size: 1.5rem; font-weight: 700; margin: 0 0 32px; text-align: center; }
  .req-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 20px; }
  .req-card { background: var(--lp-bg-card); border: 1px solid var(--lp-border); border-radius: 16px; padding: 28px; }
  .req-card h3 { font-size: 1rem; font-weight: 600; margin: 0 0 8px; }
  .req-card p { font-size: 0.85rem; color: var(--lp-text-secondary); margin: 0 0 16px; line-height: 1.5; }
  .req-options { display: flex; flex-direction: column; gap: 6px; }
  .req-options span { font-size: 0.8rem; color: var(--lp-text-muted); padding: 6px 10px; background: rgba(255,255,255,0.03); border-radius: 8px; }

  /* FAQ */
  .faq { padding: 80px 0; border-top: 1px solid var(--lp-border); }
  .faq-inner { max-width: 700px; margin: 0 auto; padding: 0 32px; }
  .faq-inner h2 { font-size: 1.5rem; font-weight: 700; margin: 0 0 32px; text-align: center; }
  .faq-list { display: flex; flex-direction: column; gap: 8px; }
  .faq-item { background: var(--lp-bg-card); border: 1px solid var(--lp-border); border-radius: 12px; overflow: hidden; }
  .faq-trigger { width: 100%; display: flex; align-items: center; justify-content: space-between; padding: 18px 22px; background: none; border: none; color: var(--lp-text); font-size: 0.95rem; font-weight: 500; cursor: pointer; text-align: left; }
  .faq-trigger:hover { color: var(--lp-primary-light); }
  .faq-trigger :global(svg) { color: var(--lp-text-muted); transition: transform 0.3s; flex-shrink: 0; }
  .faq-trigger.open :global(svg) { transform: rotate(180deg); color: var(--lp-primary); }
  .faq-answer { padding: 0 22px 18px; }
  .faq-answer p { font-size: 0.9rem; color: var(--lp-text-secondary); line-height: 1.6; margin: 0; }

  /* Footer CTA */
  .footer-cta { padding: 80px 0; }
  .fcta-inner { max-width: 600px; margin: 0 auto; padding: 60px 40px; text-align: center; background: var(--lp-bg-card); border: 1px solid var(--lp-border); border-radius: 24px; position: relative; overflow: hidden; }
  .fcta-inner::before { content: ''; position: absolute; top: 50%; left: 50%; transform: translate(-50%,-50%); width: 400px; height: 250px; background: radial-gradient(circle, rgba(139,92,246,0.12), transparent 70%); pointer-events: none; }
  .fcta-inner h2 { font-size: 1.8rem; font-weight: 700; margin: 0 0 12px; position: relative; }
  .fcta-inner p { font-size: 1rem; color: var(--lp-text-secondary); margin: 0 0 32px; position: relative; }
  .fcta-actions { display: flex; gap: 16px; justify-content: center; position: relative; }

  /* Footer */
  .footer { padding: 32px 0; border-top: 1px solid var(--lp-border); }
  .footer-inner { max-width: 1200px; margin: 0 auto; padding: 0 32px; display: flex; align-items: center; justify-content: space-between; }
  .footer-copy { font-size: 13px; color: var(--lp-text-muted); }
  .footer-links { display: flex; gap: 24px; }
  .footer-links a { font-size: 13px; color: var(--lp-text-muted); text-decoration: none; transition: color 0.2s; }
  .footer-links a:hover { color: var(--lp-text-secondary); }

  @media (max-width: 768px) {
    .options-inner { grid-template-columns: 1fr; }
    .req-grid { grid-template-columns: 1fr; }
    .fcta-actions { flex-direction: column; }
    .nav-links { display: none; }
    .footer-inner { flex-direction: column; gap: 16px; text-align: center; }
  }
</style>
