/**
 * LIGHTFRAME — Vue MCP App hybride (`ui://lightframe/page-preview`) pour Claude et Cursor.
 *
 * Respecte la spécification MCP Apps (2026-01-26) sans dépendance externe :
 *  - échange JSON-RPC 2.0 avec l'hôte via `window.parent.postMessage` (`ui/initialize`,
 *    `ui/notifications/initialized`, `ui/notifications/tool-result`, `tools/call`, `ui/open-link`) ;
 *  - si l'hôte autorise `frameDomains` pour l'origine du site, charge directement le vrai
 *    `PreviewShell.svelte` en plein cadre (point vert En direct, Annuler/Rétablir, Ordinateur /
 *    Tablette / Mobile, commentaires, Mettre en ligne — zéro barre en doublon) ;
 *  - sinon (ex. connecteur personnalisé Claude sans `frameDomains`), affiche directement les
 *    captures HD (Ordinateur / Mobile) avec rafraîchissement en un clic et bouton principal
 *    « Ouvrir l'aperçu en direct » vers `PreviewShell.svelte`.
 */

export const PAGE_PREVIEW_RESOURCE_URI = 'ui://lightframe/page-preview';
export const MCP_APP_MIME_TYPE = 'text/html;profile=mcp-app';

/** Métadonnées MCP Apps d'un outil relié au panneau d'aperçu visuel. */
export const PAGE_PREVIEW_TOOL_META = {
	ui: {
		resourceUri: PAGE_PREVIEW_RESOURCE_URI
	}
} as const;

/** Métadonnées CSP déclarées par la ressource `ui://lightframe/page-preview`. */
export function pagePreviewResourceMeta(origin: string): Record<string, unknown> {
	const safeOrigin = /^https?:\/\/[^/\s]+$/i.test(origin) ? origin : '';
	return {
		ui: {
			csp: {
				...(safeOrigin ? { frameDomains: [safeOrigin] } : {})
			}
		}
	};
}

/** Page HTML/CSS/JS autonome servie comme ressource `text/html;profile=mcp-app`. */
export function pagePreviewAppHtml(origin: string): string {
	const originJson = JSON.stringify(origin);
	return `<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Aperçu LightFrame</title>
<style>
  [hidden] { display: none !important; }
  :root {
    --bg: #f8fafc;
    --card: #ffffff;
    --ink: #0f172a;
    --muted: #64748b;
    --border: rgba(15, 23, 42, 0.12);
    --accent: #2563eb;
    --accent-soft: rgba(37, 99, 235, 0.1);
  }
  @media (prefers-color-scheme: dark) {
    :root {
      --bg: #0f172a;
      --card: #1e293b;
      --ink: #f8fafc;
      --muted: #94a3b8;
      --border: rgba(248, 250, 252, 0.14);
      --accent: #60a5fa;
      --accent-soft: rgba(96, 165, 250, 0.16);
    }
  }
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; height: 100%; background: var(--bg); color: var(--ink); font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; }
  .shell { display: flex; flex-direction: column; min-height: 100vh; height: 100%; }
  .shell.live-full .bar,
  .shell.live-full .note { display: none !important; }
  .shell.live-full .stage { padding: 0; overflow: hidden; }
  .bar {
    display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px;
    padding: 10px 14px; background: var(--card); border-bottom: 1px solid var(--border);
    position: sticky; top: 0; z-index: 10;
  }
  .meta { display: flex; align-items: center; gap: 8px; min-width: 0; }
  .title { font-size: 14px; font-weight: 600; margin: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 240px; }
  .badge { font-size: 11px; font-weight: 600; padding: 2px 8px; border-radius: 999px; background: var(--accent-soft); color: var(--accent); white-space: nowrap; }
  .controls { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
  .seg { display: inline-flex; border: 1px solid var(--border); border-radius: 8px; overflow: hidden; }
  .seg button {
    border: 0; background: transparent; color: var(--muted); padding: 5px 10px; font-size: 12px; font-weight: 600; cursor: pointer;
  }
  .seg button.active { background: var(--accent-soft); color: var(--accent); }
  .btn {
    border: 1px solid var(--border); background: var(--card); color: var(--ink); border-radius: 8px;
    padding: 5px 10px; font-size: 12px; font-weight: 600; cursor: pointer;
  }
  .btn:hover { border-color: var(--accent); color: var(--accent); }
  .btn.primary { background: var(--accent); border-color: var(--accent); color: #fff; }
  .btn.primary:hover { filter: brightness(0.95); color: #fff; }
  .btn:disabled { opacity: 0.55; cursor: default; }
  .stage { flex: 1; display: flex; justify-content: center; align-items: flex-start; padding: 14px; overflow: auto; }
  .frame-wrap {
    width: 100%; max-width: 1280px; background: #fff; border: 1px solid var(--border);
    border-radius: 12px; overflow: hidden; box-shadow: 0 8px 24px rgba(15, 23, 42, 0.08);
    transition: max-width 0.18s ease;
  }
  .frame-wrap.tablet { max-width: 768px; }
  .frame-wrap.phone { max-width: 390px; }
  iframe.live-shell { width: 100%; height: 100vh; border: 0; display: block; background: #fff; }
  .shot { display: block; width: 100%; height: auto; }
  .empty { text-align: center; padding: 40px 20px; color: var(--muted); font-size: 13px; max-width: 440px; margin: 0 auto; }
  .empty strong { display: block; color: var(--ink); margin-bottom: 6px; font-size: 14px; }
  .note { padding: 8px 14px; font-size: 12px; color: var(--muted); border-top: 1px solid var(--border); background: var(--card); display: flex; justify-content: space-between; gap: 10px; flex-wrap: wrap; }
</style>
</head>
<body>
<div class="shell" id="lf-shell">
  <header class="bar">
    <div class="meta">
      <h1 class="title" id="lf-title">Aperçu LightFrame</h1>
      <span class="badge" id="lf-status">Chargement...</span>
    </div>
    <div class="controls">
      <div class="seg" role="group" aria-label="Format">
        <button type="button" id="btn-desktop" class="active">Ordinateur</button>
        <button type="button" id="btn-tablet">Tablette</button>
        <button type="button" id="btn-phone">Mobile</button>
      </div>
      <button type="button" class="btn" id="btn-refresh">Rafraîchir</button>
      <button type="button" class="btn primary" id="btn-open" hidden>Ouvrir l'aperçu en direct</button>
      <button type="button" class="btn" id="btn-editor" hidden>Éditeur</button>
    </div>
  </header>
  <main class="stage" id="lf-stage">
    <div class="empty"><strong>En attente de l'aperçu...</strong>Le rendu de la page va s'afficher ici dès que l'outil aura répondu.</div>
  </main>
  <footer class="note" id="lf-footer" hidden></footer>
</div>
<script>
(() => {
  'use strict';
  const SITE_ORIGIN = ${originJson};
  let nextId = 1;
  const pending = new Map();
  let state = {
    pageId: '',
    title: 'Aperçu LightFrame',
    status: '',
    revision: null,
    previewUrl: '',
    embedUrl: '',
    editorUrl: '',
    shots: {},
    viewport: 'desktop',
    mode: 'shots',
    iframeAllowed: false,
    busy: false,
    error: ''
  };

  const shellEl = document.getElementById('lf-shell');
  const titleEl = document.getElementById('lf-title');
  const statusEl = document.getElementById('lf-status');
  const stageEl = document.getElementById('lf-stage');
  const footerEl = document.getElementById('lf-footer');
  const btnDesktop = document.getElementById('btn-desktop');
  const btnTablet = document.getElementById('btn-tablet');
  const btnPhone = document.getElementById('btn-phone');
  const btnRefresh = document.getElementById('btn-refresh');
  const btnOpen = document.getElementById('btn-open');
  const btnEditor = document.getElementById('btn-editor');

  function sendRequest(method, params) {
    const id = nextId++;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      window.parent.postMessage({ jsonrpc: '2.0', id, method, params: params || {} }, '*');
    });
  }

  function sendNotification(method, params) {
    window.parent.postMessage({ jsonrpc: '2.0', method, params: params || {} }, '*');
  }

  function originAllowed(domains, targetOrigin) {
    if (!Array.isArray(domains) || !targetOrigin) return false;
    let host = '';
    try { host = new URL(targetOrigin).host.toLowerCase(); } catch { return false; }
    return domains.some((entry) => {
      if (typeof entry !== 'string') return false;
      const clean = entry.trim().toLowerCase();
      if (clean === targetOrigin.toLowerCase()) return true;
      if (clean.startsWith('https://*.')) {
        const suffix = clean.slice('https://*.'.length);
        return host.endsWith('.' + suffix);
      }
      return false;
    });
  }

  function applyResult(result) {
    if (!result || typeof result !== 'object') return;
    const structured = result.structuredContent && typeof result.structuredContent === 'object' ? result.structuredContent : null;
    let parsedText = null;
    if (Array.isArray(result.content)) {
      for (const item of result.content) {
        if (item && item.type === 'text' && typeof item.text === 'string') {
          try { parsedText = JSON.parse(item.text); } catch { /* ignore */ }
        }
      }
    }
    const data = structured || parsedText;
    if (data && typeof data === 'object') {
      if (typeof data.page_id === 'string') state.pageId = data.page_id;
      if (typeof data.title === 'string' && data.title) state.title = data.title;
      if (typeof data.status === 'string') state.status = data.status;
      if (typeof data.revision === 'number') state.revision = data.revision;
      if (typeof data.preview_url === 'string') state.previewUrl = data.preview_url;
      if (typeof data.embed_url === 'string') state.embedUrl = data.embed_url;
      if (typeof data.editor_url === 'string') state.editorUrl = data.editor_url;
      if (Array.isArray(data.screenshots)) {
        const nextShots = {};
        for (const shot of data.screenshots) {
          if (shot && typeof shot.screen === 'string' && typeof shot.data === 'string' && typeof shot.mimeType === 'string') {
            nextShots[shot.screen] = 'data:' + shot.mimeType + ';base64,' + shot.data;
          }
        }
        if (Object.keys(nextShots).length > 0) state.shots = nextShots;
      }
    }
    if (Object.keys(state.shots).length === 0 && Array.isArray(result.content)) {
      const imgs = result.content.filter((item) => item && item.type === 'image' && typeof item.data === 'string');
      if (imgs[0]) state.shots.desktop = 'data:' + (imgs[0].mimeType || 'image/png') + ';base64,' + imgs[0].data;
      if (imgs.length >= 3) {
        if (imgs[1]) state.shots.tablet = 'data:' + (imgs[1].mimeType || 'image/png') + ';base64,' + imgs[1].data;
        if (imgs[2]) state.shots.phone = 'data:' + (imgs[2].mimeType || 'image/png') + ';base64,' + imgs[2].data;
      } else if (imgs[1]) {
        state.shots.phone = 'data:' + (imgs[1].mimeType || 'image/png') + ';base64,' + imgs[1].data;
      }
    }
    state.mode = state.iframeAllowed && state.embedUrl ? 'live' : 'shots';
    state.error = '';
    render();
  }

  function render() {
    const liveFull = state.mode === 'live' && Boolean(state.embedUrl) && !state.error;
    shellEl.classList.toggle('live-full', liveFull);

    titleEl.textContent = state.title || 'Aperçu LightFrame';
    const statusLabel = state.status === 'published' ? 'En ligne' : state.status === 'draft' ? 'Brouillon' : 'Aperçu';
    statusEl.textContent = state.revision !== null ? statusLabel + ' · rev. ' + state.revision : statusLabel;
    btnDesktop.classList.toggle('active', state.viewport === 'desktop');
    btnTablet.classList.toggle('active', state.viewport === 'tablet');
    btnPhone.classList.toggle('active', state.viewport === 'phone');
    btnRefresh.disabled = state.busy || !state.pageId;
    btnOpen.hidden = !state.previewUrl;
    btnEditor.hidden = !state.editorUrl;

    stageEl.innerHTML = '';
    if (state.error) {
      const box = document.createElement('div');
      box.className = 'empty';
      box.textContent = state.error;
      stageEl.appendChild(box);
      return;
    }

    if (liveFull) {
      const iframe = document.createElement('iframe');
      iframe.className = 'live-shell';
      iframe.src = state.embedUrl;
      iframe.title = state.title || 'Aperçu en direct LightFrame';
      stageEl.appendChild(iframe);
      return;
    }

    const src = state.shots[state.viewport] || state.shots.desktop || state.shots.tablet || state.shots.phone;
    if (src) {
      const wrap = document.createElement('div');
      wrap.className = 'frame-wrap' + (state.viewport === 'tablet' ? ' tablet' : state.viewport === 'phone' ? ' phone' : '');
      const img = document.createElement('img');
      img.className = 'shot';
      img.src = src;
      img.alt = 'Aperçu ' + state.viewport + ' de ' + state.title;
      wrap.appendChild(img);
      stageEl.appendChild(wrap);
    } else {
      const empty = document.createElement('div');
      empty.className = 'empty';
      const strong = document.createElement('strong');
      strong.textContent = state.previewUrl ? 'Aperçu en direct prêt dans le navigateur' : 'En attente de la page...';
      const p = document.createElement('span');
      p.textContent = state.previewUrl
        ? "Cet hôte ne permet pas le cadre intégré : cliquez sur « Ouvrir l'aperçu en direct » pour retrouver la barre complète (Annuler/Rétablir, Tablette/Mobile, suivi live)."
        : 'Appelez page_preview pour afficher la page ici.';
      empty.appendChild(strong);
      empty.appendChild(p);
      stageEl.appendChild(empty);
    }

    if (state.previewUrl) {
      footerEl.hidden = false;
      footerEl.textContent = "Visionneuse de captures : cliquez sur « Ouvrir l'aperçu en direct » pour Annuler/Rétablir, Tablette/Mobile et le suivi live.";
    } else {
      footerEl.hidden = true;
    }
  }

  btnDesktop.addEventListener('click', () => { state.viewport = 'desktop'; render(); });
  btnTablet.addEventListener('click', () => { state.viewport = 'tablet'; render(); });
  btnPhone.addEventListener('click', () => { state.viewport = 'phone'; render(); });
  btnOpen.addEventListener('click', () => { if (state.previewUrl) void sendRequest('ui/open-link', { url: state.previewUrl }).catch(() => window.open(state.previewUrl, '_blank', 'noopener')); });
  btnEditor.addEventListener('click', () => { if (state.editorUrl) void sendRequest('ui/open-link', { url: state.editorUrl }).catch(() => window.open(state.editorUrl, '_blank', 'noopener')); });
  btnRefresh.addEventListener('click', async () => {
    if (!state.pageId || state.busy) return;
    state.busy = true;
    render();
    try {
      const res = await sendRequest('tools/call', { name: 'page_preview', arguments: { page_id: state.pageId, screens: 'all' } });
      applyResult(res);
    } catch {
      state.error = "Impossible de rafraîchir automatiquement : demandez à l'assistant de rappeler page_preview.";
    } finally {
      state.busy = false;
      render();
    }
  });

  window.addEventListener('message', (event) => {
    const msg = event.data;
    if (!msg || typeof msg !== 'object') return;
    if (msg.id !== undefined && pending.has(msg.id)) {
      const entry = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) entry.reject(msg.error);
      else entry.resolve(msg.result);
      return;
    }
    if (msg.method === 'ui/notifications/tool-result') {
      applyResult(msg.params);
    } else if (msg.method === 'ui/notifications/tool-input' && msg.params && msg.params.arguments) {
      if (typeof msg.params.arguments.page_id === 'string') state.pageId = msg.params.arguments.page_id;
    }
  });

  async function init() {
    try {
      const res = await sendRequest('ui/initialize', {
        appInfo: { name: 'lightframe-preview', version: '1.0.0' },
        appCapabilities: {},
        protocolVersion: '2026-01-26'
      });
      const frameDomains = res && res.hostCapabilities && res.hostCapabilities.sandbox && res.hostCapabilities.sandbox.csp
        ? res.hostCapabilities.sandbox.csp.frameDomains
        : null;
      state.iframeAllowed = originAllowed(frameDomains, SITE_ORIGIN);
      sendNotification('ui/notifications/initialized', {});
      render();
    } catch {
      render();
    }
  }

  void init();
})();
</script>
</body>
</html>`;
}
