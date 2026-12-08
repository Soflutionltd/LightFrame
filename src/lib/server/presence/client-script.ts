/**
 * LIGHTFRAME — Micro-client autonome de présence pour les pages publiques (membres connectés
 * uniquement) et les écrans reliés servis par un Worker compagnon sur le même nom d'hôte.
 *
 * Servi sur `GET /api/presence/client.js`. Sans dépendance :
 *  - vérifie la session membre via `GET /api/linked/session` (s'arrête silencieusement sinon) ;
 *  - rejoint la salle du site `site:<id>` en temps réel (WebSocket) ou en différé (polling 30 s) ;
 *  - suit la navigation SPA (`pushState`, `replaceState`, `popstate`, changement de `<title>`) ;
 *  - s'endort après 30 s d'onglet caché ou 5 min sans interaction, puis se réveille au retour ;
 *  - quand la balise `<script>` porte `data-dock` (écrans reliés), affiche un bouton flottant
 *    isolé dans un Shadow DOM avec les initiales des collègues connectés et un panneau pour les
 *    rejoindre. Sans `data-dock` (pages publiques), reste totalement invisible.
 */
import { PEER_PALETTE, PING, PONG } from '#lib/collab/protocol.js';
import { FALLBACK_POLL_MS, MAX_LABEL } from '#lib/collab/site-protocol.js';
import { HIDDEN_SLEEP_MS, IDLE_SLEEP_MS } from '#lib/collab/dormancy.js';

export function presenceClientScript(): string {
	const paletteJson = JSON.stringify(PEER_PALETTE);
	return `(() => {
  'use strict';
  if (typeof window === 'undefined' || window.__lfSitePresence) return;
  if (document.documentElement.hasAttribute('data-lf-admin')) return;
  window.__lfSitePresence = true;

  const currentScript = document.currentScript;
  const initialShowDock = Boolean(currentScript && currentScript.hasAttribute('data-dock'));
  function shouldShowDock() {
    const p = window.location.pathname || '/';
    const inLinkedAdmin = p === '/admin' || p.startsWith('/admin/');
    if (!inLinkedAdmin) return false;
    return initialShowDock || Boolean(document.querySelector('[data-lf-presence-dock], script[src*="/api/presence/client.js"][data-dock]'));
  }
  const PALETTE = ${paletteJson};
  const PING = ${JSON.stringify(PING)};
  const PONG = ${JSON.stringify(PONG)};
  const PING_MS = 30000;
  const POLL_MS = ${FALLBACK_POLL_MS};
  const HIDDEN_SLEEP_MS = ${HIDDEN_SLEEP_MS};
  const IDLE_SLEEP_MS = ${IDLE_SLEEP_MS};
  const MAX_LABEL = ${MAX_LABEL};
  const FINAL_CLOSE = new Set([4401, 4403, 4404]);
  const SHARED_PARAMS = new Set(['page', 'onglet', 'lang', 'status', 'days', 'dim', 'all', 'a', 'b', 'path', 'target']);

  function sharedPath() {
    const url = new URL(window.location.href);
    const params = new URLSearchParams();
    for (const [k, v] of url.searchParams) {
      if (SHARED_PARAMS.has(k)) params.append(k, v);
    }
    const q = params.toString();
    return q ? url.pathname + '?' + q : url.pathname;
  }

  function screenLabel() {
    const raw = (document.title || '').replace(/\\s+\\|[^|]*$/, '').replace(/\\s+[\\u2014\\u2013-]\\s+[^\\u2014\\u2013-]+$/, '').trim();
    return (raw || window.location.pathname || '/').slice(0, MAX_LABEL);
  }

  function initials(name) {
    const words = String(name || '').trim().split(/\\s+/).filter(Boolean);
    if (words.length >= 2) return (words[0][0] + words[words.length - 1][0]).toUpperCase();
    return String(name || '?').trim().slice(0, 2).toUpperCase() || '?';
  }

  function peerHex(person) {
    const idx = Number.isInteger(person && person.color) ? Math.abs(person.color) % PALETTE.length : 0;
    return PALETTE[idx] || PALETTE[0];
  }

  function newClientId() {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
    return 'lf-' + Math.random().toString(36).slice(2) + Date.now().toString(36);
  }

  let siteId = '';
  let apiUrl = '';
  let you = '';
  let clientId = newClientId();
  let mode = 'loading';
  let socket = null;
  let pingTimer = null;
  let pollTimer = null;
  let reconnectTimer = null;
  let retryMs = 1000;
  let everOpened = false;
  let failedAttempts = 0;
  let asleep = false;
  let idle = document.visibilityState === 'hidden';
  let lastInput = Date.now();
  let hiddenTimer = null;
  let idleTimer = null;
  let people = [];
  let dockOpen = false;
  let dockRoot = null;

  function othersList() {
    const byUser = new Map();
    for (const p of people) {
      if (!p || p.userId === you) continue;
      const list = byUser.get(p.userId) || [];
      list.push(p);
      byUser.set(p.userId, list);
    }
    const out = [];
    for (const tabs of byUser.values()) {
      const active = tabs.find((t) => !t.idle) || tabs[0];
      out.push({ ...active, idle: tabs.every((t) => t.idle) });
    }
    return out;
  }

  function ensureDock() {
    if (!shouldShowDock() || dockRoot || !document.body) return;
    const host = document.createElement('div');
    host.id = 'lf-linked-presence';
    document.body.appendChild(host);
    const shadow = host.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = [
      ':host{position:fixed;right:20px;bottom:20px;z-index:9999;font-family:system-ui,-apple-system,sans-serif;}',
      '.wrap{display:flex;flex-direction:column;align-items:flex-end;gap:10px;}',
      '.toggle{display:inline-flex;align-items:center;gap:6px;min-height:44px;padding:6px 12px;border-radius:999px;border:1px solid rgba(15,23,42,.12);background:rgba(255,255,255,.94);backdrop-filter:blur(12px);color:#0f172a;box-shadow:0 8px 24px rgba(15,23,42,.14);cursor:pointer;font-size:13px;font-weight:600;}',
      '.toggle:hover{box-shadow:0 10px 28px rgba(15,23,42,.18);}',
      '.stack{display:inline-flex;align-items:center;}',
      '.av{display:inline-flex;align-items:center;justify-content:center;width:28px;height:28px;border-radius:999px;color:#fff;font-size:11px;font-weight:700;letter-spacing:.02em;border:2px solid #fff;box-sizing:border-box;}',
      '.stack .av+.av{margin-left:-8px;}',
      '.av.faded{opacity:.55;}',
      '.av.more{background:#475569;}',
      '.dot{width:8px;height:8px;border-radius:999px;background:#22c55e;flex:none;}',
      '.panel{width:min(300px,calc(100vw - 32px));border-radius:16px;border:1px solid rgba(15,23,42,.12);background:rgba(255,255,255,.97);backdrop-filter:blur(16px);color:#0f172a;box-shadow:0 16px 40px rgba(15,23,42,.2);overflow:hidden;}',
      '.head{display:flex;align-items:center;justify-content:space-between;padding:12px 14px;border-bottom:1px solid rgba(15,23,42,.08);}',
      '.head h2{margin:0;font-size:14px;font-weight:700;}',
      '.close{border:none;background:transparent;color:#64748b;cursor:pointer;font-size:18px;line-height:1;padding:2px 6px;border-radius:6px;}',
      '.close:hover{background:rgba(15,23,42,.06);color:#0f172a;}',
      '.body{padding:10px 14px 14px;}',
      '.empty{margin:4px 0 0;font-size:13px;color:#64748b;}',
      '.rows{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:10px;}',
      '.row{display:flex;align-items:center;gap:10px;}',
      '.who{display:flex;flex-direction:column;min-width:0;flex:1;}',
      '.name{font-size:13px;font-weight:600;color:#0f172a;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}',
      '.where{font-size:12px;color:#64748b;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}',
      '.join{border:1px solid rgba(15,23,42,.14);background:#fff;color:#0f172a;border-radius:8px;padding:4px 9px;font-size:12px;font-weight:600;cursor:pointer;flex:none;}',
      '.join:hover{background:#f8fafc;}'
    ].join('');
    shadow.appendChild(style);
    const wrap = document.createElement('div');
    wrap.className = 'wrap';
    shadow.appendChild(wrap);
    dockRoot = wrap;
  }

  function renderDock() {
    if (!shouldShowDock()) {
      if (dockRoot) {
        while (dockRoot.firstChild) dockRoot.removeChild(dockRoot.firstChild);
      }
      dockOpen = false;
      return;
    }
    ensureDock();
    if (!dockRoot) return;
    while (dockRoot.firstChild) dockRoot.removeChild(dockRoot.firstChild);
    if (mode === 'off') return;

    const others = othersList();
    if (dockOpen) {
      const panel = document.createElement('section');
      panel.className = 'panel';
      const head = document.createElement('div');
      head.className = 'head';
      const h2 = document.createElement('h2');
      h2.textContent = 'En ligne';
      const closeBtn = document.createElement('button');
      closeBtn.type = 'button';
      closeBtn.className = 'close';
      closeBtn.setAttribute('aria-label', 'Fermer');
      closeBtn.textContent = '\\u00d7';
      closeBtn.addEventListener('click', () => {
        dockOpen = false;
        renderDock();
      });
      head.appendChild(h2);
      head.appendChild(closeBtn);
      panel.appendChild(head);

      const body = document.createElement('div');
      body.className = 'body';
      if (others.length === 0) {
        const empty = document.createElement('p');
        empty.className = 'empty';
        empty.textContent = 'Vous \\u00eates seul en ligne pour le moment.';
        body.appendChild(empty);
      } else {
        const ul = document.createElement('ul');
        ul.className = 'rows';
        for (const person of others) {
          const li = document.createElement('li');
          li.className = 'row';
          const av = document.createElement('span');
          av.className = 'av' + (person.idle ? ' faded' : '');
          av.style.background = peerHex(person);
          av.textContent = initials(person.name);
          const who = document.createElement('span');
          who.className = 'who';
          const nameEl = document.createElement('span');
          nameEl.className = 'name';
          nameEl.textContent = person.name;
          const whereEl = document.createElement('span');
          whereEl.className = 'where';
          whereEl.textContent = (person.label || person.path || '/') + (person.idle ? ' \\u00b7 Inactif' : '');
          who.appendChild(nameEl);
          who.appendChild(whereEl);
          li.appendChild(av);
          li.appendChild(who);
          if (typeof person.path === 'string' && person.path.startsWith('/') && !person.path.startsWith('//')) {
            const joinBtn = document.createElement('button');
            joinBtn.type = 'button';
            joinBtn.className = 'join';
            joinBtn.textContent = 'Voir';
            joinBtn.addEventListener('click', () => {
              dockOpen = false;
              window.location.assign(person.path);
            });
            li.appendChild(joinBtn);
          }
          ul.appendChild(li);
        }
        body.appendChild(ul);
      }
      panel.appendChild(body);
      dockRoot.appendChild(panel);
    }

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'toggle';
    btn.setAttribute('aria-expanded', String(dockOpen));
    btn.addEventListener('click', () => {
      dockOpen = !dockOpen;
      renderDock();
    });
    if (others.length === 0) {
      const dot = document.createElement('span');
      dot.className = 'dot';
      const label = document.createElement('span');
      label.textContent = 'En ligne';
      btn.appendChild(dot);
      btn.appendChild(label);
    } else {
      const stack = document.createElement('span');
      stack.className = 'stack';
      for (const person of others.slice(0, 3)) {
        const av = document.createElement('span');
        av.className = 'av' + (person.idle ? ' faded' : '');
        av.style.background = peerHex(person);
        av.textContent = initials(person.name);
        stack.appendChild(av);
      }
      if (others.length > 3) {
        const more = document.createElement('span');
        more.className = 'av more';
        more.textContent = '+' + (others.length - 3);
        stack.appendChild(more);
      }
      btn.appendChild(stack);
    }
    dockRoot.appendChild(btn);
  }

  function report() {
    const path = sharedPath();
    const label = screenLabel();
    if (mode === 'live' && socket && socket.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify({ type: 'where', path, label, idle }));
    } else if (mode === 'delayed') {
      void signal(false);
    }
  }

  async function signal(leave) {
    try {
      const res = await fetch(apiUrl, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json' },
        keepalive: Boolean(leave),
        body: JSON.stringify({
          client: clientId,
          path: sharedPath(),
          label: screenLabel(),
          idle,
          ...(leave ? { leave: true } : {})
        })
      });
      if (leave || !res.ok) return;
      const snap = await res.json();
      if (Array.isArray(snap.people)) {
        people = snap.people;
        renderDock();
      }
    } catch {
      // Réseau indisponible : on réessaiera au prochain battement.
    }
  }

  function startPolling() {
    mode = 'delayed';
    void signal(false);
    if (pollTimer) clearInterval(pollTimer);
    pollTimer = setInterval(() => {
      if (!asleep && document.visibilityState === 'visible') void signal(false);
    }, POLL_MS);
    renderDock();
  }

  function clearLiveTimers() {
    if (pingTimer) clearInterval(pingTimer);
    pingTimer = null;
    if (reconnectTimer) clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }

  function connect() {
    if (socket || asleep) return;
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(protocol + '//' + window.location.host + apiUrl + '/live?client=' + encodeURIComponent(clientId));
    socket = ws;
    ws.addEventListener('open', () => {
      everOpened = true;
      mode = 'live';
      retryMs = 1000;
      report();
      renderDock();
      pingTimer = setInterval(() => {
        if (ws.readyState === WebSocket.OPEN) ws.send(PING);
      }, PING_MS);
    });
    ws.addEventListener('message', (event) => {
      if (typeof event.data !== 'string' || event.data === PONG) return;
      try {
        const msg = JSON.parse(event.data);
        if ((msg.type === 'init' || msg.type === 'people') && Array.isArray(msg.people)) {
          people = msg.people;
          renderDock();
        }
      } catch {
        // Message ignoré.
      }
    });
    ws.addEventListener('close', (event) => {
      clearLiveTimers();
      if (socket === ws) socket = null;
      if (FINAL_CLOSE.has(event.code)) {
        mode = 'off';
        renderDock();
        return;
      }
      if (asleep) return;
      if (!everOpened && ++failedAttempts >= 2) {
        startPolling();
        return;
      }
      const wait = retryMs;
      retryMs = Math.min(30000, retryMs * 2);
      reconnectTimer = setTimeout(connect, wait);
    });
  }

  function sleep() {
    if (asleep) return;
    asleep = true;
    if (mode === 'delayed') {
      void signal(true);
      return;
    }
    if (socket) {
      socket.close(1000, 'asleep');
      socket = null;
    }
  }

  function wake() {
    if (!asleep) return;
    asleep = false;
    idle = document.visibilityState === 'hidden';
    if (mode === 'live' && !socket) connect();
    else if (mode === 'delayed') void signal(false);
  }

  function touch() {
    lastInput = Date.now();
    if (asleep && document.visibilityState === 'visible') wake();
    if (idle && document.visibilityState === 'visible') {
      idle = false;
      report();
    }
  }

  function watchNavigation() {
    const notify = () => {
      setTimeout(() => {
        renderDock();
        report();
      }, 60);
    };
    const origPush = history.pushState;
    const origReplace = history.replaceState;
    history.pushState = function (...args) {
      const out = origPush.apply(this, args);
      notify();
      return out;
    };
    history.replaceState = function (...args) {
      const out = origReplace.apply(this, args);
      notify();
      return out;
    };
    window.addEventListener('popstate', notify);
    const titleEl = document.querySelector('title');
    if (titleEl && typeof MutationObserver !== 'undefined') {
      new MutationObserver(notify).observe(titleEl, { childList: true, characterData: true, subtree: true });
    }
  }

  function watchActivity() {
    for (const evt of ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart']) {
      window.addEventListener(evt, touch, { passive: true });
    }
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') {
        idle = true;
        report();
        if (!hiddenTimer) {
          hiddenTimer = setTimeout(() => {
            hiddenTimer = null;
            if (document.visibilityState === 'hidden') sleep();
          }, HIDDEN_SLEEP_MS);
        }
      } else {
        if (hiddenTimer) {
          clearTimeout(hiddenTimer);
          hiddenTimer = null;
        }
        touch();
      }
    });
    idleTimer = setInterval(() => {
      if (!asleep && Date.now() - lastInput >= IDLE_SLEEP_MS) sleep();
    }, 30000);
    window.addEventListener('pagehide', () => {
      clearLiveTimers();
      if (pollTimer) clearInterval(pollTimer);
      if (idleTimer) clearInterval(idleTimer);
      if (mode === 'delayed') void signal(true);
      if (socket) socket.close(1000, 'closed');
    });
  }

  async function boot() {
    try {
      const sessionRes = await fetch('/api/linked/session', { credentials: 'same-origin' });
      if (!sessionRes.ok) return;
      const session = await sessionRes.json();
      if (!session || !session.site || !session.site.id) return;
      siteId = session.site.id;
      apiUrl = '/api/sites/' + encodeURIComponent(siteId) + '/presence';
      const infoRes = await fetch(apiUrl, { credentials: 'same-origin' });
      if (!infoRes.ok) return;
      const info = await infoRes.json();
      you = info.you || (session.user && session.user.id) || '';
      watchNavigation();
      watchActivity();
      if (info.live) connect();
      else startPolling();
    } catch {
      // Silencieux en cas de panne réseau ou d'instance hors ligne.
    }
  }

  void boot();
})();
`;
}
