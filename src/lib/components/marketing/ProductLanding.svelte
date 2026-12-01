<!--
  LIGHTFRAME - Landing Page
  Premium dark theme with GSAP animations - Fuchsia style
-->
<script lang="ts">
  import LightframeLogo from '#lib/components/brand/LightframeLogo.svelte';
  import BrandHead from '#lib/components/brand/BrandHead.svelte';
  import { onMount } from 'svelte';
  import { browser } from '$app/env';
  import {
    ArrowRight, Play, Zap, Code, Palette, Smartphone,
    GitBranch, Layers, Check, ChevronDown,
    Sparkles, MousePointerClick, Eye, Globe, Layout
  } from '#lib/components/icons.js';

  let container: HTMLElement;
  let pricingPeriod = $state<'monthly' | 'yearly'>('monthly');
  let openFaq = $state<number | null>(null);

  function toggleFaq(index: number) {
    openFaq = openFaq === index ? null : index;
  }

  const features = [
    { icon: Zap, title: 'Lightning Fast', desc: 'Generates optimized HTML/CSS that scores 100 on PageSpeed Insights. Your sites load instantly.' },
    { icon: Code, title: 'Clean Code Output', desc: 'No obfuscated divs. Export readable, semantic HTML and CSS that developers actually love.' },
    { icon: Palette, title: 'Visual Builder', desc: 'Drag-and-drop interface with real-time preview. Build entire pages without writing a single line of code.' },
    { icon: Smartphone, title: 'Fully Responsive', desc: 'Preview and customize for desktop, tablet, and mobile. Every site looks perfect on every device.' },
    { icon: GitBranch, title: 'Open Source', desc: 'Self-host on your own infrastructure or use our cloud. Full control, no vendor lock-in.' },
    { icon: Layers, title: '30+ Widgets', desc: 'Hero sections, pricing tables, testimonials, forms, galleries and more. Ready to use.' },
  ];

  const plans = [
    {
      name: 'Starter', price: { monthly: '0', yearly: '0' }, period: '/month',
      desc: 'Perfect for getting started with Lightframe',
      cta: 'Start for free', ctaStyle: 'secondary',
      features: ['1 published site', '5 pages per site', 'Lightframe subdomain', 'Community support', 'Basic widgets']
    },
    {
      name: 'Professional', price: { monthly: '19', yearly: '15' }, period: '/month',
      desc: 'For creators and freelancers who need more power',
      cta: 'Get started', ctaStyle: 'primary', highlighted: true,
      features: ['10 published sites', 'Unlimited pages', 'Custom domains', 'Priority support', 'All widgets + templates', 'Remove Lightframe badge']
    },
    {
      name: 'Agency', price: { monthly: '49', yearly: '39' }, period: '/month',
      desc: 'For teams and agencies building for clients',
      cta: 'Contact us', ctaStyle: 'secondary',
      features: ['Unlimited sites', 'Unlimited pages', 'White-label', 'Team collaboration', 'API access', 'Dedicated support']
    }
  ];

  const testimonials = [
    { quote: "Lightframe changed how I build websites. It's faster than Webflow and the code output is actually clean. I've moved all my client projects here.", name: 'Sarah Chen', role: 'Freelance Designer', avatar: 'S' },
    { quote: "Finally a page builder that doesn't make me cringe when I look at the source code. The Svelte-native approach is brilliant.", name: 'Marcus Weber', role: 'Frontend Developer', avatar: 'M' },
    { quote: "We switched from WordPress + Elementor. The performance difference is night and day. Our clients' sites went from 45 to 98 on PageSpeed.", name: 'Julie Moreau', role: 'Agency Owner', avatar: 'J' },
    { quote: "The self-hosted option was the dealbreaker for us. Full control over our data while still having a modern builder experience.", name: 'Alex Rivera', role: 'CTO, StartupHQ', avatar: 'A' },
  ];

  const faqs = [
    { q: 'What is Lightframe?', a: 'Lightframe is a modern page builder and CMS built 100% with SvelteKit. It lets you create beautiful, fast websites visually without writing code, while generating clean HTML/CSS output.' },
    { q: 'How is Lightframe different from Webflow or Wix?', a: 'Lightframe is Svelte-native, open source, and generates the cleanest code in the industry. You can self-host it or use our cloud. No vendor lock-in, ever.' },
    { q: 'Can I self-host Lightframe?', a: 'Yes! Lightframe is open source. You can deploy it on your own server with Docker, or use our managed cloud service. Same features, your infrastructure.' },
    { q: 'What kind of sites can I build?', a: 'Landing pages, portfolios, business sites, blogs, and more. With 30+ widgets and full responsive design, you can build virtually any type of website.' },
    { q: 'Is there a free plan?', a: 'Absolutely. The Starter plan is free forever with 1 site, 5 pages, and access to all core widgets. No credit card required.' },
  ];

  const logos = ['Vercel', 'Supabase', 'Stripe', 'Linear', 'Notion', 'Figma', 'Framer'];

  onMount(() => {
    let ctx: any;
    
    (async () => {
    const gsap = (await import('gsap')).default;
    const { ScrollTrigger } = await import('gsap/ScrollTrigger');
    gsap.registerPlugin(ScrollTrigger);

    ctx = gsap.context(() => {

      // -- HERO ANIMATIONS --
      const heroTl = gsap.timeline({ defaults: { ease: 'power3.out' } });
      heroTl
        .from('.hero-badge', { opacity: 0, y: 20, duration: 0.6 })
        .from('.hero-title', { opacity: 0, y: 40, duration: 0.8 }, '-=0.3')
        .from('.hero-subtitle', { opacity: 0, y: 30, duration: 0.7 }, '-=0.4')
        .from('.hero-actions', { opacity: 0, y: 20, duration: 0.6 }, '-=0.3')
        .from('.hero-social', { opacity: 0, y: 20, duration: 0.5 }, '-=0.2')
        .from('.hero-image', { opacity: 0, y: 60, scale: 0.95, duration: 1 }, '-=0.4');

      // -- LOGO MARQUEE --
      const marquee = document.querySelector('.marquee-track');
      if (marquee) {
        gsap.to(marquee, {
          xPercent: -50,
          duration: 25,
          ease: 'none',
          repeat: -1,
        });
      }

      // -- SCROLL REVEAL: sections --
      gsap.utils.toArray<HTMLElement>('.reveal').forEach((el) => {
        gsap.from(el, {
          scrollTrigger: { trigger: el, start: 'top 85%', toggleActions: 'play none none none' },
          opacity: 0, y: 50, duration: 0.7, ease: 'power2.out'
        });
      });

      // -- STAGGER: feature cards --
      ScrollTrigger.batch('.feature-card', {
        onEnter: (batch) => gsap.from(batch, {
          opacity: 0, y: 40, stagger: 0.1, duration: 0.6, ease: 'power2.out'
        }),
        start: 'top 85%',
      });

      // -- STAGGER: pricing cards --
      ScrollTrigger.batch('.pricing-card', {
        onEnter: (batch) => gsap.from(batch, {
          opacity: 0, y: 40, scale: 0.97, stagger: 0.12, duration: 0.6, ease: 'power2.out'
        }),
        start: 'top 85%',
      });

      // -- STAGGER: testimonial cards --
      ScrollTrigger.batch('.testimonial-card', {
        onEnter: (batch) => gsap.from(batch, {
          opacity: 0, y: 30, stagger: 0.1, duration: 0.5, ease: 'power2.out'
        }),
        start: 'top 88%',
      });

      // -- FAQ items --
      ScrollTrigger.batch('.faq-item', {
        onEnter: (batch) => gsap.from(batch, {
          opacity: 0, y: 20, stagger: 0.08, duration: 0.5, ease: 'power2.out'
        }),
        start: 'top 88%',
      });

      // -- CTA section --
      gsap.from('.cta-box', {
        scrollTrigger: { trigger: '.cta-box', start: 'top 85%' },
        opacity: 0, y: 40, scale: 0.97, duration: 0.8, ease: 'power2.out'
      });

    }, container);
    })();

    return () => ctx?.revert();
  });
</script>

<BrandHead />

<svelte:head>
  <title>Lightframe - The Modern Page Builder for Svelte</title>
  <meta name="description" content="Build beautiful, blazing-fast websites without code. The first page builder built 100% with SvelteKit. Open source, self-hostable." />
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin="anonymous" />
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap" rel="stylesheet" />
</svelte:head>

<div class="landing" bind:this={container}>
  <!-- ========== NAV ========== -->
  <nav class="nav">
    <div class="nav-inner">
      <a href="/" class="nav-logo"><LightframeLogo height={24} /></a>
      <div class="nav-links">
        <a href="#features">Features</a>
        <a href="#pricing">Pricing</a>
        <a href="/download">Download</a>
        <a href="/updates">Updates</a>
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

  <!-- ========== HERO ========== -->
  <section class="hero">
    <div class="hero-inner">
      <div class="hero-badge">
        <Sparkles size={14} />
        <span>Now in Public Beta</span>
      </div>

      <h1 class="hero-title">
        Build Stunning Websites<br />
        <span class="hero-gradient">Without Writing Code</span>
      </h1>

      <p class="hero-subtitle">
        The first page builder built 100% with SvelteKit. Drag, drop, publish.
        Clean code output, blazing-fast performance, open source.
      </p>

      <div class="hero-actions">
        <a href="/app" class="btn-hero-primary">
          Start Building Free
          <ArrowRight size={18} />
        </a>
        <a href="#how-it-works" class="btn-hero-secondary">
          <Play size={18} />
          See how it works
        </a>
      </div>

      <div class="hero-social">
        <div class="avatar-stack">
          <span class="avatar av1">S</span>
          <span class="avatar av2">M</span>
          <span class="avatar av3">J</span>
          <span class="avatar av4">A</span>
        </div>
        <span class="hero-social-text">Join <strong>2,500+</strong> creators already building</span>
      </div>

      <div class="hero-image">
        <div class="hero-browser">
          <div class="browser-dots">
            <span></span><span></span><span></span>
          </div>
          <div class="browser-content">
            <div class="mock-sidebar">
              <div class="mock-item active"></div>
              <div class="mock-item"></div>
              <div class="mock-item"></div>
              <div class="mock-item"></div>
            </div>
            <div class="mock-canvas">
              <div class="mock-block hero-mock"></div>
              <div class="mock-block text-mock"></div>
              <div class="mock-block cols-mock">
                <div></div><div></div><div></div>
              </div>
            </div>
            <div class="mock-panel">
              <div class="mock-field"></div>
              <div class="mock-field short"></div>
              <div class="mock-field"></div>
              <div class="mock-color">
                <span></span><span></span><span></span><span></span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  </section>

  <!-- ========== LOGOS ========== -->
  <section class="logos-section">
    <p class="logos-label">Powered by tools you already love</p>
    <div class="marquee-wrapper">
      <div class="marquee-track">
        {#each [...logos, ...logos, ...logos, ...logos] as logo}
          <span class="logo-item">{logo}</span>
        {/each}
      </div>
    </div>
  </section>

  <!-- ========== FEATURES ========== -->
  <section id="features" class="features-section">
    <div class="section-inner">
      <div class="section-label reveal">
        <span class="pill">Features</span>
      </div>
      <h2 class="section-title reveal">
        Everything you need to build<br />
        <span class="text-gradient">professional websites</span>
      </h2>
      <p class="section-desc reveal">
        From drag-and-drop editing to one-click publishing, Lightframe gives you
        the power of a developer without writing a single line of code.
      </p>

      <div class="features-grid">
        {#each features as feature}
          <div class="feature-card">
            <div class="feature-icon">
              <feature.icon size={24} />
            </div>
            <h3>{feature.title}</h3>
            <p>{feature.desc}</p>
          </div>
        {/each}
      </div>
    </div>
  </section>

  <!-- ========== HOW IT WORKS ========== -->
  <section id="how-it-works" class="how-section">
    <div class="section-inner">
      <div class="section-label reveal">
        <span class="pill">How it works</span>
      </div>
      <h2 class="section-title reveal">
        From idea to live site<br />
        <span class="text-gradient">in minutes, not days</span>
      </h2>

      <div class="steps-grid">
        <div class="step-card reveal">
          <div class="step-number">01</div>
          <h3>Pick a template or start blank</h3>
          <p>Choose from our gallery of professionally designed templates or start with a blank canvas.</p>
        </div>
        <div class="step-card reveal">
          <div class="step-number">02</div>
          <h3>Drag, drop, customize</h3>
          <p>Add widgets, edit content, change styles. See every change in real-time on the canvas.</p>
        </div>
        <div class="step-card reveal">
          <div class="step-number">03</div>
          <h3>Publish in one click</h3>
          <p>Hit publish and your site is live instantly. Custom domains, SSL, and CDN included.</p>
        </div>
      </div>
    </div>
  </section>

  <!-- ========== PRICING ========== -->
  <section id="pricing" class="pricing-section">
    <div class="section-inner">
      <div class="section-label reveal">
        <span class="pill">Pricing</span>
      </div>
      <h2 class="section-title reveal">
        Plans that scale<br />
        <span class="text-gradient">with your ambition</span>
      </h2>
      <p class="section-desc reveal">
        Start free, upgrade when you need more. No surprises, no hidden fees.
      </p>

      <div class="pricing-toggle reveal">
        <button class:active={pricingPeriod === 'monthly'} onclick={() => pricingPeriod = 'monthly'}>Monthly</button>
        <button class:active={pricingPeriod === 'yearly'} onclick={() => pricingPeriod = 'yearly'}>
          Yearly
          <span class="save-badge">-20%</span>
        </button>
      </div>

      <div class="pricing-grid">
        {#each plans as plan}
          <div class="pricing-card" class:highlighted={plan.highlighted}>
            {#if plan.highlighted}
              <div class="popular-badge">Most Popular</div>
            {/if}
            <h3>{plan.name}</h3>
            <div class="price">
              <span class="price-currency">$</span>
              <span class="price-value">{plan.price[pricingPeriod]}</span>
              <span class="price-period">{plan.period}</span>
            </div>
            <p class="plan-desc">{plan.desc}</p>
            <a href="/app" class="plan-cta" class:primary={plan.ctaStyle === 'primary'}>
              {plan.cta}
            </a>
            <ul class="plan-features">
              {#each plan.features as feat}
                <li><Check size={16} /> {feat}</li>
              {/each}
            </ul>
          </div>
        {/each}
      </div>
    </div>
  </section>

  <!-- ========== TESTIMONIALS ========== -->
  <section class="testimonials-section">
    <div class="section-inner">
      <div class="section-label reveal">
        <span class="pill">Testimonials</span>
      </div>
      <h2 class="section-title reveal">
        Loved by creators<br />
        <span class="text-gradient">and developers alike</span>
      </h2>

      <div class="testimonials-grid">
        {#each testimonials as t}
          <div class="testimonial-card">
            <p class="testimonial-quote">"{t.quote}"</p>
            <div class="testimonial-author">
              <span class="testimonial-avatar">{t.avatar}</span>
              <div>
                <span class="testimonial-name">{t.name}</span>
                <span class="testimonial-role">{t.role}</span>
              </div>
            </div>
          </div>
        {/each}
      </div>
    </div>
  </section>

  <!-- ========== FAQ ========== -->
  <section id="faq" class="faq-section">
    <div class="section-inner narrow">
      <div class="section-label reveal">
        <span class="pill">FAQ</span>
      </div>
      <h2 class="section-title reveal">
        Frequently Asked<br />
        <span class="text-gradient">Questions</span>
      </h2>

      <div class="faq-list">
        {#each faqs as faq, i}
          <div class="faq-item">
            <button class="faq-trigger" class:open={openFaq === i} onclick={() => toggleFaq(i)}>
              <span>{faq.q}</span>
              <ChevronDown size={20} />
            </button>
            {#if openFaq === i}
              <div class="faq-answer">
                <p>{faq.a}</p>
              </div>
            {/if}
          </div>
        {/each}
      </div>
    </div>
  </section>

  <!-- ========== CTA ========== -->
  <section class="cta-section">
    <div class="section-inner">
      <div class="cta-box">
        <div class="cta-glow"></div>
        <h2>Ready to build something amazing?</h2>
        <p>Start for free. No credit card required. Deploy in minutes.</p>
        <div class="cta-actions">
          <a href="/app" class="btn-hero-primary">
            Get Started Now
            <ArrowRight size={18} />
          </a>
        </div>
      </div>
    </div>
  </section>

  <!-- ========== FOOTER ========== -->
  <footer class="footer">
    <div class="footer-inner">
      <div class="footer-brand">
        <span class="nav-logo"><LightframeLogo height={22} /></span>
        <p>The modern page builder for Svelte.</p>
      </div>
      <div class="footer-cols">
        <div class="footer-col">
          <h4>Product</h4>
          <a href="#features">Features</a>
          <a href="#pricing">Pricing</a>
          <a href="#how-it-works">How it works</a>
        </div>
        <div class="footer-col">
          <h4>Resources</h4>
          <a href="#faq">FAQ</a>
          <a href="/download">Download</a>
          <a href="/updates">Changelog</a>
        </div>
        <div class="footer-col">
          <h4>Company</h4>
          <a href="https://soflution.com">Soflution</a>
          <a href="mailto:contact@soflution.com">Contact</a>
        </div>
      </div>
      <div class="footer-bottom">
        <span>&copy; {new Date().getFullYear()} Lightframe. All rights reserved.</span>
      </div>
    </div>
  </footer>
</div>

<style>
  /* ============================================
     LANDING PAGE - DARK PREMIUM THEME
     ============================================ */

  :global(body) {
    --lp-bg: #050012;
    --lp-bg-secondary: #0a0620;
    --lp-bg-card: rgba(255, 255, 255, 0.03);
    --lp-bg-card-hover: rgba(255, 255, 255, 0.06);
    --lp-border: rgba(255, 255, 255, 0.06);
    --lp-border-hover: rgba(255, 255, 255, 0.12);
    --lp-text: #ffffff;
    --lp-text-secondary: rgba(255, 255, 255, 0.6);
    --lp-text-muted: rgba(255, 255, 255, 0.35);
    --lp-primary: #8b5cf6;
    --lp-primary-light: #a78bfa;
    --lp-primary-glow: rgba(139, 92, 246, 0.3);
    --lp-accent: #ec4899;
    --lp-radius: 12px;
  }

  .landing {
    background: var(--lp-bg);
    color: var(--lp-text);
    font-family: 'Inter', -apple-system, sans-serif;
    overflow-x: hidden;
  }

  /* ============================================
     SHARED
     ============================================ */
  .section-inner {
    max-width: 1200px;
    margin: 0 auto;
    padding: 0 32px;
  }

  .section-inner.narrow {
    max-width: 800px;
  }

  .section-label {
    text-align: center;
    margin-bottom: 16px;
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
  }

  .section-title {
    text-align: center;
    font-size: clamp(2rem, 4vw, 3rem);
    font-weight: 700;
    line-height: 1.15;
    letter-spacing: -0.03em;
    margin: 0 0 20px;
    color: var(--lp-text);
  }

  .section-desc {
    text-align: center;
    font-size: 1.1rem;
    line-height: 1.7;
    color: var(--lp-text-secondary);
    max-width: 600px;
    margin: 0 auto 48px;
  }

  .text-gradient {
    background: linear-gradient(135deg, var(--lp-primary) 0%, var(--lp-accent) 100%);
    -webkit-background-clip: text;
    -webkit-text-fill-color: transparent;
    background-clip: text;
  }

  /* ============================================
     NAV
     ============================================ */
  .nav {
    position: fixed;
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
    transition: color 0.2s;
  }

  .nav-links a:hover { color: var(--lp-text); }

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
    transition: color 0.2s;
  }

  .nav-login:hover { color: var(--lp-text); }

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
    box-shadow: inset 0 1px 0 rgba(255,255,255,0.2), 0 2px 8px var(--lp-primary-glow);
    transition: all 0.2s;
  }

  .nav-cta:hover {
    transform: translateY(-1px);
    box-shadow: inset 0 1px 0 rgba(255,255,255,0.2), 0 4px 16px var(--lp-primary-glow);
  }

  /* ============================================
     HERO
     ============================================ */
  .hero {
    padding: 140px 0 80px;
    position: relative;
    overflow: hidden;
  }

  .hero::before {
    content: '';
    position: absolute;
    top: -200px;
    left: 50%;
    transform: translateX(-50%);
    width: 800px;
    height: 800px;
    background: radial-gradient(circle, rgba(139, 92, 246, 0.12) 0%, transparent 70%);
    pointer-events: none;
  }

  .hero-inner {
    max-width: 1200px;
    margin: 0 auto;
    padding: 0 32px;
    text-align: center;
    position: relative;
    z-index: 1;
  }

  .hero-badge {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    padding: 8px 18px;
    background: rgba(139, 92, 246, 0.08);
    border: 1px solid rgba(139, 92, 246, 0.2);
    border-radius: 100px;
    font-size: 13px;
    font-weight: 500;
    color: var(--lp-primary-light);
    margin-bottom: 32px;
  }

  .hero-title {
    font-size: clamp(2.5rem, 6vw, 4.5rem);
    font-weight: 800;
    line-height: 1.08;
    letter-spacing: -0.04em;
    margin: 0 0 24px;
  }

  .hero-gradient {
    background: linear-gradient(135deg, var(--lp-primary) 0%, var(--lp-accent) 100%);
    -webkit-background-clip: text;
    -webkit-text-fill-color: transparent;
    background-clip: text;
  }

  .hero-subtitle {
    font-size: 1.2rem;
    line-height: 1.7;
    color: var(--lp-text-secondary);
    max-width: 600px;
    margin: 0 auto 40px;
  }

  .hero-actions {
    display: flex;
    justify-content: center;
    gap: 16px;
    flex-wrap: wrap;
    margin-bottom: 40px;
  }

  .btn-hero-primary {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    padding: 14px 28px;
    background: var(--lp-primary);
    color: white;
    font-size: 16px;
    font-weight: 600;
    border-radius: 12px;
    text-decoration: none;
    box-shadow:
      inset 0 1px 0 rgba(255,255,255,0.2),
      0 4px 16px var(--lp-primary-glow);
    transition: all 0.25s;
  }

  .btn-hero-primary:hover {
    transform: translateY(-2px);
    box-shadow:
      inset 0 1px 0 rgba(255,255,255,0.25),
      0 8px 30px var(--lp-primary-glow);
  }

  .btn-hero-secondary {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    padding: 14px 28px;
    background: rgba(255, 255, 255, 0.04);
    border: 1px solid var(--lp-border);
    color: var(--lp-text);
    font-size: 16px;
    font-weight: 500;
    border-radius: 12px;
    text-decoration: none;
    transition: all 0.25s;
  }

  .btn-hero-secondary:hover {
    background: rgba(255, 255, 255, 0.08);
    border-color: var(--lp-border-hover);
    transform: translateY(-1px);
  }

  /* Social proof */
  .hero-social {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 12px;
    margin-bottom: 60px;
  }

  .avatar-stack {
    display: flex;
  }

  .avatar {
    width: 32px;
    height: 32px;
    border-radius: 50%;
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 12px;
    font-weight: 600;
    color: white;
    margin-left: -8px;
    border: 2px solid var(--lp-bg);
  }

  .avatar:first-child { margin-left: 0; }
  .av1 { background: #8b5cf6; }
  .av2 { background: #ec4899; }
  .av3 { background: #3b82f6; }
  .av4 { background: #10b981; }

  .hero-social-text {
    font-size: 14px;
    color: var(--lp-text-secondary);
  }

  .hero-social-text strong {
    color: var(--lp-text);
  }

  /* Browser mockup */
  .hero-image {
    max-width: 1000px;
    margin: 0 auto;
  }

  .hero-browser {
    background: #0f0a24;
    border: 1px solid var(--lp-border);
    border-radius: 16px;
    overflow: hidden;
    box-shadow:
      0 0 0 1px rgba(255,255,255,0.03),
      0 30px 80px rgba(0, 0, 0, 0.5),
      0 0 120px var(--lp-primary-glow);
  }

  .browser-dots {
    display: flex;
    gap: 8px;
    padding: 14px 18px;
    border-bottom: 1px solid var(--lp-border);
  }

  .browser-dots span {
    width: 12px;
    height: 12px;
    border-radius: 50%;
    background: rgba(255, 255, 255, 0.08);
  }

  .browser-dots span:first-child { background: #ef4444; }
  .browser-dots span:nth-child(2) { background: #f59e0b; }
  .browser-dots span:nth-child(3) { background: #22c55e; }

  .browser-content {
    display: grid;
    grid-template-columns: 56px 1fr 180px;
    min-height: 340px;
  }

  .mock-sidebar {
    background: rgba(255,255,255,0.02);
    border-right: 1px solid var(--lp-border);
    padding: 16px 10px;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .mock-item {
    height: 32px;
    border-radius: 8px;
    background: rgba(255,255,255,0.04);
  }

  .mock-item.active {
    background: rgba(139, 92, 246, 0.2);
    border: 1px solid rgba(139, 92, 246, 0.3);
  }

  .mock-canvas {
    padding: 24px;
    display: flex;
    flex-direction: column;
    gap: 16px;
    background: rgba(255,255,255,0.01);
  }

  .mock-block {
    border-radius: 10px;
    border: 1px solid var(--lp-border);
  }

  .hero-mock {
    height: 100px;
    background: linear-gradient(135deg, rgba(139,92,246,0.15), rgba(236,72,153,0.1));
  }

  .text-mock {
    height: 40px;
    background: rgba(255,255,255,0.03);
  }

  .cols-mock {
    display: grid;
    grid-template-columns: 1fr 1fr 1fr;
    gap: 12px;
    height: 80px;
  }

  .cols-mock div {
    border-radius: 10px;
    border: 1px solid var(--lp-border);
    background: rgba(255,255,255,0.02);
  }

  .mock-panel {
    background: rgba(255,255,255,0.02);
    border-left: 1px solid var(--lp-border);
    padding: 20px 14px;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .mock-field {
    height: 32px;
    border-radius: 8px;
    background: rgba(255,255,255,0.04);
  }

  .mock-field.short { width: 60%; }

  .mock-color {
    display: flex;
    gap: 8px;
  }

  .mock-color span {
    width: 24px;
    height: 24px;
    border-radius: 6px;
  }

  .mock-color span:nth-child(1) { background: #8b5cf6; }
  .mock-color span:nth-child(2) { background: #ec4899; }
  .mock-color span:nth-child(3) { background: #3b82f6; }
  .mock-color span:nth-child(4) { background: #10b981; }

  /* ============================================
     LOGOS MARQUEE
     ============================================ */
  .logos-section {
    padding: 60px 0;
    border-top: 1px solid var(--lp-border);
    border-bottom: 1px solid var(--lp-border);
    overflow: hidden;
  }

  .logos-label {
    text-align: center;
    font-size: 13px;
    font-weight: 500;
    color: var(--lp-text-muted);
    text-transform: uppercase;
    letter-spacing: 0.1em;
    margin: 0 0 28px;
  }

  .marquee-wrapper {
    overflow: hidden;
    mask-image: linear-gradient(to right, transparent, black 10%, black 90%, transparent);
    -webkit-mask-image: linear-gradient(to right, transparent, black 10%, black 90%, transparent);
  }

  .marquee-track {
    display: flex;
    gap: 60px;
    width: max-content;
    will-change: transform;
  }

  .logo-item {
    font-size: 18px;
    font-weight: 600;
    color: var(--lp-text-muted);
    white-space: nowrap;
    letter-spacing: -0.01em;
    transition: color 0.3s;
  }

  .logo-item:hover { color: var(--lp-text-secondary); }

  /* ============================================
     FEATURES
     ============================================ */
  .features-section {
    padding: 120px 0;
  }

  .features-grid {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 20px;
  }

  .feature-card {
    padding: 32px;
    background: var(--lp-bg-card);
    border: 1px solid var(--lp-border);
    border-radius: var(--lp-radius);
    transition: all 0.3s ease;
  }

  .feature-card:hover {
    background: var(--lp-bg-card-hover);
    border-color: var(--lp-border-hover);
    transform: translateY(-4px);
    box-shadow: 0 20px 40px rgba(0,0,0,0.2), 0 0 60px rgba(139, 92, 246, 0.08);
  }

  .feature-icon {
    width: 48px;
    height: 48px;
    display: flex;
    align-items: center;
    justify-content: center;
    background: rgba(139, 92, 246, 0.1);
    border: 1px solid rgba(139, 92, 246, 0.15);
    border-radius: 12px;
    color: var(--lp-primary-light);
    margin-bottom: 20px;
  }

  .feature-card h3 {
    font-size: 1.1rem;
    font-weight: 600;
    margin: 0 0 10px;
    color: var(--lp-text);
  }

  .feature-card p {
    font-size: 0.95rem;
    line-height: 1.6;
    color: var(--lp-text-secondary);
    margin: 0;
  }

  /* ============================================
     HOW IT WORKS
     ============================================ */
  .how-section {
    padding: 120px 0;
    background: var(--lp-bg-secondary);
    border-top: 1px solid var(--lp-border);
    border-bottom: 1px solid var(--lp-border);
  }

  .steps-grid {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 24px;
    margin-top: 48px;
  }

  .step-card {
    padding: 32px;
    background: var(--lp-bg-card);
    border: 1px solid var(--lp-border);
    border-radius: var(--lp-radius);
    transition: all 0.3s;
  }

  .step-card:hover {
    border-color: var(--lp-border-hover);
  }

  .step-number {
    font-size: 3rem;
    font-weight: 800;
    background: linear-gradient(135deg, var(--lp-primary), var(--lp-accent));
    -webkit-background-clip: text;
    -webkit-text-fill-color: transparent;
    background-clip: text;
    line-height: 1;
    margin-bottom: 20px;
  }

  .step-card h3 {
    font-size: 1.1rem;
    font-weight: 600;
    margin: 0 0 10px;
  }

  .step-card p {
    font-size: 0.95rem;
    line-height: 1.6;
    color: var(--lp-text-secondary);
    margin: 0;
  }

  /* ============================================
     PRICING
     ============================================ */
  .pricing-section {
    padding: 120px 0;
  }

  .pricing-toggle {
    display: flex;
    justify-content: center;
    gap: 4px;
    margin-bottom: 48px;
    background: var(--lp-bg-card);
    border: 1px solid var(--lp-border);
    border-radius: 12px;
    padding: 4px;
    width: fit-content;
    margin-left: auto;
    margin-right: auto;
  }

  .pricing-toggle button {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 10px 24px;
    background: transparent;
    border: none;
    border-radius: 10px;
    color: var(--lp-text-secondary);
    font-size: 14px;
    font-weight: 500;
    cursor: pointer;
    transition: all 0.2s;
  }

  .pricing-toggle button.active {
    background: var(--lp-primary);
    color: white;
    box-shadow: 0 2px 8px var(--lp-primary-glow);
  }

  .save-badge {
    padding: 2px 8px;
    background: rgba(16, 185, 129, 0.15);
    color: #34d399;
    font-size: 11px;
    font-weight: 600;
    border-radius: 100px;
  }

  .pricing-grid {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 20px;
    align-items: start;
  }

  .pricing-card {
    padding: 36px 32px;
    background: var(--lp-bg-card);
    border: 1px solid var(--lp-border);
    border-radius: 16px;
    position: relative;
    transition: all 0.3s;
  }

  .pricing-card:hover {
    border-color: var(--lp-border-hover);
    transform: translateY(-4px);
  }

  .pricing-card.highlighted {
    border-color: var(--lp-primary);
    background: rgba(139, 92, 246, 0.05);
    box-shadow: 0 0 80px rgba(139, 92, 246, 0.12);
  }

  .popular-badge {
    position: absolute;
    top: -12px;
    left: 50%;
    transform: translateX(-50%);
    padding: 4px 16px;
    background: var(--lp-primary);
    color: white;
    font-size: 12px;
    font-weight: 600;
    border-radius: 100px;
    box-shadow: 0 2px 8px var(--lp-primary-glow);
  }

  .pricing-card h3 {
    font-size: 1.1rem;
    font-weight: 600;
    margin: 0 0 16px;
    color: var(--lp-text);
  }

  .price {
    display: flex;
    align-items: baseline;
    gap: 2px;
    margin-bottom: 12px;
  }

  .price-currency {
    font-size: 1.2rem;
    font-weight: 600;
    color: var(--lp-text-secondary);
  }

  .price-value {
    font-size: 3rem;
    font-weight: 800;
    letter-spacing: -0.03em;
    color: var(--lp-text);
  }

  .price-period {
    font-size: 0.9rem;
    color: var(--lp-text-muted);
    margin-left: 4px;
  }

  .plan-desc {
    font-size: 0.9rem;
    color: var(--lp-text-secondary);
    margin: 0 0 24px;
    line-height: 1.5;
  }

  .plan-cta {
    display: block;
    width: 100%;
    padding: 12px;
    text-align: center;
    border-radius: 10px;
    font-size: 14px;
    font-weight: 600;
    text-decoration: none;
    transition: all 0.2s;
    background: rgba(255,255,255,0.05);
    border: 1px solid var(--lp-border);
    color: var(--lp-text);
    margin-bottom: 28px;
  }

  .plan-cta:hover {
    background: rgba(255,255,255,0.1);
  }

  .plan-cta.primary {
    background: var(--lp-primary);
    border-color: var(--lp-primary);
    color: white;
    box-shadow: 0 2px 8px var(--lp-primary-glow);
  }

  .plan-cta.primary:hover {
    box-shadow: 0 4px 16px var(--lp-primary-glow);
    transform: translateY(-1px);
  }

  .plan-features {
    list-style: none;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .plan-features li {
    display: flex;
    align-items: center;
    gap: 10px;
    font-size: 0.9rem;
    color: var(--lp-text-secondary);
  }

  .plan-features li :global(svg) {
    color: var(--lp-primary-light);
    flex-shrink: 0;
  }

  /* ============================================
     TESTIMONIALS
     ============================================ */
  .testimonials-section {
    padding: 120px 0;
    background: var(--lp-bg-secondary);
    border-top: 1px solid var(--lp-border);
    border-bottom: 1px solid var(--lp-border);
  }

  .testimonials-grid {
    display: grid;
    grid-template-columns: repeat(2, 1fr);
    gap: 20px;
  }

  .testimonial-card {
    padding: 28px;
    background: var(--lp-bg-card);
    border: 1px solid var(--lp-border);
    border-radius: var(--lp-radius);
    transition: all 0.3s;
  }

  .testimonial-card:hover {
    border-color: var(--lp-border-hover);
  }

  .testimonial-quote {
    font-size: 0.95rem;
    line-height: 1.7;
    color: var(--lp-text-secondary);
    margin: 0 0 20px;
    font-style: italic;
  }

  .testimonial-author {
    display: flex;
    align-items: center;
    gap: 12px;
  }

  .testimonial-avatar {
    width: 40px;
    height: 40px;
    border-radius: 50%;
    background: linear-gradient(135deg, var(--lp-primary), var(--lp-accent));
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 14px;
    font-weight: 600;
    color: white;
    flex-shrink: 0;
  }

  .testimonial-name {
    display: block;
    font-size: 14px;
    font-weight: 600;
    color: var(--lp-text);
  }

  .testimonial-role {
    display: block;
    font-size: 13px;
    color: var(--lp-text-muted);
  }

  /* ============================================
     FAQ
     ============================================ */
  .faq-section {
    padding: 120px 0;
  }

  .faq-list {
    display: flex;
    flex-direction: column;
    gap: 8px;
    margin-top: 48px;
  }

  .faq-item {
    background: var(--lp-bg-card);
    border: 1px solid var(--lp-border);
    border-radius: var(--lp-radius);
    overflow: hidden;
    transition: border-color 0.2s;
  }

  .faq-item:has(.open) {
    border-color: var(--lp-border-hover);
  }

  .faq-trigger {
    width: 100%;
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 20px 24px;
    background: none;
    border: none;
    color: var(--lp-text);
    font-size: 1rem;
    font-weight: 500;
    cursor: pointer;
    text-align: left;
    transition: color 0.2s;
  }

  .faq-trigger:hover { color: var(--lp-primary-light); }

  .faq-trigger :global(svg) {
    color: var(--lp-text-muted);
    transition: transform 0.3s;
    flex-shrink: 0;
  }

  .faq-trigger.open :global(svg) {
    transform: rotate(180deg);
    color: var(--lp-primary);
  }

  .faq-answer {
    padding: 0 24px 20px;
    animation: fadeSlideDown 0.3s ease;
  }

  .faq-answer p {
    font-size: 0.95rem;
    line-height: 1.7;
    color: var(--lp-text-secondary);
    margin: 0;
  }

  @keyframes fadeSlideDown {
    from { opacity: 0; transform: translateY(-8px); }
    to { opacity: 1; transform: translateY(0); }
  }

  /* ============================================
     CTA
     ============================================ */
  .cta-section {
    padding: 80px 0 120px;
  }

  .cta-box {
    position: relative;
    text-align: center;
    padding: 80px 60px;
    background: var(--lp-bg-card);
    border: 1px solid var(--lp-border);
    border-radius: 24px;
    overflow: hidden;
  }

  .cta-glow {
    position: absolute;
    top: 50%;
    left: 50%;
    transform: translate(-50%, -50%);
    width: 500px;
    height: 300px;
    background: radial-gradient(circle, rgba(139, 92, 246, 0.15) 0%, transparent 70%);
    pointer-events: none;
  }

  .cta-box h2 {
    font-size: 2.2rem;
    font-weight: 700;
    margin: 0 0 16px;
    position: relative;
    letter-spacing: -0.02em;
  }

  .cta-box p {
    font-size: 1.1rem;
    color: var(--lp-text-secondary);
    margin: 0 0 36px;
    position: relative;
  }

  .cta-actions {
    position: relative;
  }

  /* ============================================
     FOOTER
     ============================================ */
  .footer {
    border-top: 1px solid var(--lp-border);
    padding: 60px 0 40px;
  }

  .footer-inner {
    max-width: 1200px;
    margin: 0 auto;
    padding: 0 32px;
  }

  .footer-brand p {
    font-size: 14px;
    color: var(--lp-text-muted);
    margin: 10px 0 0;
  }

  .footer-cols {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 40px;
    margin: 40px 0;
  }

  .footer-col h4 {
    font-size: 13px;
    font-weight: 600;
    color: var(--lp-text);
    margin: 0 0 16px;
    text-transform: uppercase;
    letter-spacing: 0.05em;
  }

  .footer-col a {
    display: block;
    font-size: 14px;
    color: var(--lp-text-muted);
    text-decoration: none;
    padding: 4px 0;
    transition: color 0.2s;
  }

  .footer-col a:hover { color: var(--lp-text-secondary); }

  .footer-bottom {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding-top: 32px;
    border-top: 1px solid var(--lp-border);
    font-size: 14px;
    color: var(--lp-text-muted);
  }

  /* ============================================
     RESPONSIVE
     ============================================ */
  @media (max-width: 900px) {
    .features-grid,
    .steps-grid,
    .pricing-grid {
      grid-template-columns: 1fr;
      max-width: 500px;
      margin-left: auto;
      margin-right: auto;
    }

    .testimonials-grid {
      grid-template-columns: 1fr;
    }

    .browser-content {
      grid-template-columns: 1fr;
    }

    .mock-sidebar,
    .mock-panel {
      display: none;
    }

    .nav-links {
      display: none;
    }

    .footer-cols {
      grid-template-columns: 1fr;
      gap: 24px;
    }
  }

  @media (max-width: 600px) {
    .hero-title {
      font-size: 2.2rem;
    }

    .hero-actions {
      flex-direction: column;
      align-items: center;
    }

    .btn-hero-primary,
    .btn-hero-secondary {
      width: 100%;
      justify-content: center;
    }

    .cta-box {
      padding: 48px 24px;
    }

    .nav-inner {
      padding: 0 20px;
    }
  }
</style>
