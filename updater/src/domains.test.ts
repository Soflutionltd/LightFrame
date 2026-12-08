import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cnameNames, connect, disconnect, importRecords, mailRecords, normalizeHostname, refresh, switchToSite, targetHostnames, zoneCandidates, type DnsRecord, type DomainEnv } from './domains';
import { HttpError } from './http';

type Zone = { id: string; name: string; status: string; name_servers: string[] };
type WorkerDomain = { id: string; hostname: string; service: string; zone_id: string };
type Custom = { id: string; hostname: string; status: string; ssl: { status: string } };
type Route = { id: string; pattern: string; script: string };

class MemoryKv {
  readonly store = new Map<string, string>();
  async get(key: string) {
    return this.store.get(key) ?? null;
  }
  async put(key: string, value: string) {
    this.store.set(key, value);
  }
  async delete(key: string) {
    this.store.delete(key);
  }
}

/** Compte Cloudflare simulé : zones, enregistrements DNS et domaines des Workers. */
function fakeCloudflare() {
  /** Comportement réel non documenté : l'attache d'un nom déjà relié à un autre Worker le déplace-t-elle ? */
  const options = { attachMoves: false, missingWorkers: new Set<string>() };
  const zones: Zone[] = [];
  const records = new Map<string, DnsRecord[]>();
  const domains: WorkerDomain[] = [];
  const customs: Custom[] = [];
  const routes: Route[] = [];
  const calls: string[] = [];
  const imports: string[] = [];
  let nextId = 1;

  const ok = (result: unknown) => Response.json({ success: true, errors: [], result });

  const handler = async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = new URL(String(input));
    const path = url.pathname.replace('/client/v4', '');
    const methodName = init.method ?? 'GET';
    calls.push(`${methodName} ${path}`);
    const body = typeof init.body === 'string' ? JSON.parse(init.body) : null;

    if (path === '/zones' && methodName === 'GET') {
      return ok(zones.filter((zone) => zone.name === url.searchParams.get('name')));
    }
    if (path === '/zones' && methodName === 'POST') {
      const zone = { id: `z${nextId++}`, name: body.name, status: 'pending', name_servers: ['ada.ns.cloudflare.com', 'bob.ns.cloudflare.com'] };
      zones.push(zone);
      return ok(zone);
    }
    if (/\/dns_records\/scan$/.test(path)) return ok({ recs_added: 0 });
    if (/\/dns_records\/import$/.test(path) && init.body instanceof FormData) {
      imports.push(await (init.body.get('file') as File).text());
      return ok({ recs_added: 1, total_records_parsed: 1 });
    }
    const recordsMatch = /^\/zones\/([^/]+)\/dns_records(?:\/([^/]+))?$/.exec(path);
    if (recordsMatch) {
      const list = records.get(recordsMatch[1]) ?? [];
      if (methodName === 'GET') {
        const name = url.searchParams.get('name');
        const type = url.searchParams.get('type');
        return ok(list.filter((record) => (!name || record.name === name) && (!type || record.type === type)));
      }
      if (methodName === 'DELETE') {
        records.set(recordsMatch[1], list.filter((record) => record.id !== recordsMatch[2]));
        return ok({ id: recordsMatch[2] });
      }
      if (methodName === 'POST') {
        const record = { id: `r${nextId++}`, ...body };
        records.set(recordsMatch[1], [...list, record]);
        return ok(record);
      }
      if (methodName === 'PATCH') {
        const updated = list.map((record) => (record.id === recordsMatch[2] ? { ...record, ...body } : record));
        records.set(recordsMatch[1], updated);
        return ok(updated.find((record) => record.id === recordsMatch[2]));
      }
    }
    if (/\/workers\/domains$/.test(path) && methodName === 'GET') {
      return ok(domains.filter((domain) => domain.zone_id === url.searchParams.get('zone_id')));
    }
    if (/\/workers\/domains$/.test(path) && methodName === 'PUT') {
      if (options.missingWorkers.has(body.service)) {
        return Response.json({ success: false, errors: [{ code: 10007, message: 'Worker introuvable' }] }, { status: 404 });
      }
      const taken = domains.find((domain) => domain.hostname === body.hostname);
      if (taken && options.attachMoves) {
        taken.service = body.service;
        return ok(taken);
      }
      if (taken) return Response.json({ success: false, errors: [{ code: 100117, message: 'hostname déjà utilisé' }] }, { status: 409 });
      const domain = { id: `d${nextId++}`, hostname: body.hostname, service: body.service, zone_id: body.zone_id };
      domains.push(domain);
      return ok(domain);
    }
    const domainMatch = /\/workers\/domains\/([^/]+)$/.exec(path);
    if (domainMatch && methodName === 'DELETE') {
      domains.splice(domains.findIndex((domain) => domain.id === domainMatch[1]), 1);
      // Comme l'API réelle : 200 sans corps.
      return new Response('', { status: 200 });
    }
    const zoneMatch = /^\/zones\/([^/]+)$/.exec(path);
    if (zoneMatch && methodName === 'DELETE') {
      zones.splice(zones.findIndex((zone) => zone.id === zoneMatch[1]), 1);
      return ok({ id: zoneMatch[1] });
    }
    const customMatch = /^\/zones\/[^/]+\/custom_hostnames(?:\/([^/]+))?$/.exec(path);
    if (customMatch) {
      if (methodName === 'GET') return ok(customs.filter((custom) => custom.hostname === url.searchParams.get('hostname')));
      if (methodName === 'POST') {
        const custom = { id: `c${nextId++}`, hostname: body.hostname, status: 'pending', ssl: { status: 'pending_validation' } };
        customs.push(custom);
        return ok(custom);
      }
      if (methodName === 'DELETE') {
        customs.splice(customs.findIndex((custom) => custom.id === customMatch[1]), 1);
        return ok({ id: customMatch[1] });
      }
    }
    const routeMatch = /^\/zones\/[^/]+\/workers\/routes(?:\/([^/]+))?$/.exec(path);
    if (routeMatch) {
      if (methodName === 'GET') return ok(routes);
      if (methodName === 'POST') {
        const route = { id: `w${nextId++}`, pattern: body.pattern, script: body.script };
        routes.push(route);
        return ok(route);
      }
      if (methodName === 'DELETE') {
        routes.splice(routes.findIndex((route) => route.id === routeMatch[1]), 1);
        return ok({ id: routeMatch[1] });
      }
      if (methodName === 'PUT') {
        const route = routes.find((item) => item.id === routeMatch[1]);
        if (!route) return Response.json({ success: false, errors: [{ code: 0, message: 'route inconnue' }] }, { status: 404 });
        Object.assign(route, { pattern: body.pattern, script: body.script });
        return ok(route);
      }
    }
    return Response.json({ success: false, errors: [{ code: 0, message: `route non simulée ${methodName} ${path}` }] }, { status: 404 });
  };

  return { zones, records, domains, customs, routes, calls, imports, options, handler };
}

let cf: ReturnType<typeof fakeCloudflare>;
let kv: MemoryKv;
let env: DomainEnv;
/** Sites découpés en trois Workers dans le test en cours. */
let splitSites: Set<string>;
const fleet = async (site: string) => ({ domains: site === 'galerie-exemple' ? ['galerie-exemple.fr'] : [], split: splitSites.has(site) });

beforeEach(() => {
  splitSites = new Set();
  cf = fakeCloudflare();
  kv = new MemoryKv();
  env = { CF_DOMAINS_TOKEN: 'test', CF_ACCOUNT_ID: 'acc', DOMAIN_CLAIMS: kv as unknown as KVNamespace };
  vi.stubGlobal('fetch', vi.fn(cf.handler));
});

afterEach(() => vi.unstubAllGlobals());

function activeZone(name: string, zoneRecords: DnsRecord[] = []): Zone {
  const zone = { id: `zone-${name}`, name, status: 'active', name_servers: ['ada.ns.cloudflare.com'] };
  cf.zones.push(zone);
  cf.records.set(zone.id, zoneRecords);
  return zone;
}

describe('normalizeHostname', () => {
  it('retire le protocole, le chemin et le point final, convertit les accents', () => {
    expect(normalizeHostname(' https://WWW.Exemple.fr/contact ')).toBe('www.exemple.fr');
    expect(normalizeHostname('exemple.fr.')).toBe('exemple.fr');
    expect(normalizeHostname('café.fr')).toBe('xn--caf-dma.fr');
  });

  it('refuse les adresses provisoires et les saisies invalides', () => {
    expect(() => normalizeHostname('site.workers.dev')).toThrow(HttpError);
    expect(() => normalizeHostname('pas un domaine')).toThrow(HttpError);
    expect(() => normalizeHostname('localhost')).toThrow(HttpError);
  });
});

describe('zoneCandidates et targetHostnames', () => {
  it('cherche la zone du plus précis au plus large', () => {
    expect(zoneCandidates('nouveau.galerie-exemple.fr')).toEqual(['nouveau.galerie-exemple.fr', 'galerie-exemple.fr']);
  });

  it('relie la racine et le www ensemble, un autre sous-domaine seul', () => {
    expect(targetHostnames('exemple.fr', 'exemple.fr')).toEqual(['exemple.fr', 'www.exemple.fr']);
    expect(targetHostnames('www.exemple.fr', 'exemple.fr')).toEqual(['www.exemple.fr', 'exemple.fr']);
    expect(targetHostnames('blog.exemple.fr', 'exemple.fr')).toEqual(['blog.exemple.fr']);
  });
});

describe('attribution des domaines', () => {
  it('refuse une zone du compte qui n’est pas attribuée au site', async () => {
    activeZone('soflution.com');
    await expect(connect(env, 'galerie-exemple', { hostname: 'soflution.com', method: 'nameservers' }, fleet)).rejects.toMatchObject({ status: 403 });
    expect(cf.calls.some((call) => call.startsWith('PUT') || call.startsWith('DELETE'))).toBe(false);
  });

  it('relie un sous-domaine libre d’une zone attribuée, sans rien retirer', async () => {
    activeZone('galerie-exemple.fr', [{ id: 'mx', type: 'MX', name: 'galerie-exemple.fr', content: 'mx.ovh.net', priority: 1 }]);
    const state = await connect(env, 'galerie-exemple', { hostname: 'nouveau.galerie-exemple.fr', method: 'nameservers' }, fleet);
    expect(state.phase).toBe('live');
    expect(cf.domains).toEqual([expect.objectContaining({ hostname: 'nouveau.galerie-exemple.fr', service: 'galerie-exemple' })]);
    expect(cf.calls.some((call) => call.startsWith('DELETE'))).toBe(false);
  });

  it('crée la zone d’un nouveau domaine et l’attribue au site', async () => {
    const state = await connect(env, 'client', { hostname: 'www.client.fr', method: 'nameservers' }, fleet);
    expect(state.phase).toBe('awaiting_nameservers');
    expect(state.zone?.nameServers).toEqual(['ada.ns.cloudflare.com', 'bob.ns.cloudflare.com']);
    expect(kv.store.get('zone:client.fr')).toBe('client');
    expect(cf.calls).toContain('POST /zones/z1/dns_records/scan');
  });

  it('refuse un second domaine en attente pour le même site', async () => {
    await connect(env, 'client', { hostname: 'client.fr', method: 'nameservers' }, fleet);
    await expect(connect(env, 'client', { hostname: 'autre.fr', method: 'nameservers' }, fleet)).rejects.toMatchObject({ status: 409 });
  });

  it('refuse un nom déjà relié à un autre site de la flotte', async () => {
    const zone = activeZone('galerie-exemple.fr');
    cf.domains.push({ id: 'd0', hostname: 'nouveau.galerie-exemple.fr', service: 'lightframe', zone_id: zone.id });
    await expect(connect(env, 'galerie-exemple', { hostname: 'nouveau.galerie-exemple.fr', method: 'nameservers' }, fleet)).rejects.toMatchObject({ status: 409 });
  });
});

describe('bascule et déconnexion', () => {
  const oldSite: DnsRecord[] = [
    { id: 'a-root', type: 'A', name: 'galerie-exemple.fr', content: '213.186.33.5', proxied: true, ttl: 1 },
    { id: 'cname-www', type: 'CNAME', name: 'www.galerie-exemple.fr', content: 'galerie-exemple.fr', proxied: true, ttl: 1 },
    { id: 'mx', type: 'MX', name: 'galerie-exemple.fr', content: 'mx1.mail.ovh.net', priority: 1 },
    { id: 'spf', type: 'TXT', name: 'galerie-exemple.fr', content: 'v=spf1 include:mx.ovh.com ~all' },
    { id: 'autodiscover', type: 'CNAME', name: 'autodiscover.galerie-exemple.fr', content: 'mailconfig.ovh.net' }
  ];

  it('attend la bascule tant que l’ancien site occupe le domaine', async () => {
    activeZone('galerie-exemple.fr', oldSite);
    const state = await refresh(env, 'galerie-exemple', { hostname: 'galerie-exemple.fr', method: 'nameservers' }, fleet);
    expect(state.phase).toBe('ready_to_switch');
    expect(state.targets.map((target) => target.conflicts.map((record) => record.id))).toEqual([['a-root'], ['cname-www']]);
    expect(cf.domains).toHaveLength(0);
  });

  it('n’attache pas le www seul quand l’ancien site occupe encore la racine', async () => {
    activeZone('galerie-exemple.fr', oldSite.filter((record) => record.id !== 'cname-www'));
    const state = await connect(env, 'galerie-exemple', { hostname: 'galerie-exemple.fr', method: 'nameservers' }, fleet);
    expect(state.phase).toBe('ready_to_switch');
    expect(cf.domains).toHaveLength(0);
  });

  it('ne retire que les enregistrements web des noms basculés, jamais l’e-mail', async () => {
    const zone = activeZone('galerie-exemple.fr', oldSite);
    const state = await switchToSite(env, 'galerie-exemple', { hostname: 'galerie-exemple.fr' }, fleet);
    expect(state.phase).toBe('live');
    expect(state.replaced.map((record) => record.id)).toEqual(['a-root', 'cname-www']);
    expect(cf.records.get(zone.id)?.map((record) => record.id)).toEqual(['mx', 'spf', 'autodiscover']);
  });

  it('rend les anciens enregistrements à la déconnexion et garde une zone active', async () => {
    const zone = activeZone('galerie-exemple.fr', oldSite);
    const { replaced } = await switchToSite(env, 'galerie-exemple', { hostname: 'galerie-exemple.fr' }, fleet);
    const result = await disconnect(env, 'galerie-exemple', { hostname: 'galerie-exemple.fr', method: 'nameservers', restore: replaced }, fleet);
    expect(result.removed.sort()).toEqual(['galerie-exemple.fr', 'www.galerie-exemple.fr']);
    expect(cf.domains).toHaveLength(0);
    expect(cf.records.get(zone.id)?.filter((record) => record.type === 'A' || record.name === 'www.galerie-exemple.fr')).toHaveLength(2);
    expect(cf.zones).toHaveLength(1);
  });

  it('ne rend pas un enregistrement étranger aux noms du site', async () => {
    const zone = activeZone('galerie-exemple.fr');
    await disconnect(
      env,
      'galerie-exemple',
      { hostname: 'galerie-exemple.fr', method: 'nameservers', restore: [{ type: 'MX', name: 'galerie-exemple.fr', content: 'pirate.example' }] },
      fleet
    );
    expect(cf.records.get(zone.id)).toEqual([]);
  });

  it('importe un fichier de zone tant que le domaine attend, jamais une fois actif', async () => {
    await connect(env, 'client', { hostname: 'client.fr', method: 'nameservers' }, fleet);
    const bind = 'selector1._domainkey.client.fr. 3600 IN TXT "v=DKIM1; k=rsa; p=MIIB"';
    await importRecords(env, 'client', { hostname: 'client.fr', bind }, fleet);
    expect(cf.imports).toEqual([bind]);

    activeZone('galerie-exemple.fr');
    await expect(importRecords(env, 'galerie-exemple', { hostname: 'galerie-exemple.fr', bind }, fleet)).rejects.toMatchObject({ status: 409 });
  });

  it('supprime une zone créée pour le site et jamais activée', async () => {
    await connect(env, 'client', { hostname: 'client.fr', method: 'nameservers' }, fleet);
    await disconnect(env, 'client', { hostname: 'client.fr', method: 'nameservers' }, fleet);
    expect(cf.zones).toHaveLength(0);
    expect(kv.store.size).toBe(0);
  });
});

describe('connexion en gardant ses DNS (CNAME)', () => {
  const saasEnv = () => ({ ...env, SAAS_ZONE_ID: 'saas', SAAS_CNAME_TARGET: 'sites.lightframe.test' });

  it('sert la racine et son www sur www, un autre sous-domaine seul', () => {
    expect(cnameNames('exemple.fr', 'exemple.fr')).toEqual({ primary: 'www.exemple.fr', root: 'exemple.fr' });
    expect(cnameNames('www.exemple.fr', 'exemple.fr')).toEqual({ primary: 'www.exemple.fr', root: 'exemple.fr' });
    expect(cnameNames('boutique.exemple.fr', 'exemple.fr')).toEqual({ primary: 'boutique.exemple.fr', root: null });
    expect(cnameNames('www.exemple.fr', null)).toEqual({ primary: 'www.exemple.fr', root: null });
  });

  it('relie seulement www quand le prestataire redirige la racine', async () => {
    const state = await connect(saasEnv(), 'client', { hostname: 'client.fr', method: 'cname', apex: 'client.fr', root: 'redirect' }, fleet);
    expect(state).toMatchObject({ hostname: 'www.client.fr', phase: 'awaiting_cname', cname: { root: { hostname: 'client.fr', mode: 'redirect', status: null } } });
    expect(cf.customs.map((custom) => custom.hostname)).toEqual(['www.client.fr']);
    expect(cf.routes.map((route) => route.pattern)).toEqual(['www.client.fr/*']);
    expect(kv.store.get('host:client.fr')).toBeUndefined();
  });

  it('relie aussi la racine quand le prestataire sait faire un ALIAS, et la retire à la déconnexion', async () => {
    const state = await connect(saasEnv(), 'client', { hostname: 'www.client.fr', method: 'cname', apex: 'client.fr', root: 'alias' }, fleet);
    expect(state.targets.map((target) => target.hostname)).toEqual(['www.client.fr', 'client.fr']);
    expect(cf.customs.map((custom) => custom.hostname)).toEqual(['www.client.fr', 'client.fr']);
    const { removed } = await disconnect(saasEnv(), 'client', { hostname: 'www.client.fr', method: 'cname', apex: 'client.fr' }, fleet);
    expect(removed).toEqual(['www.client.fr', 'client.fr']);
    expect(cf.customs).toHaveLength(0);
    expect(cf.routes).toHaveLength(0);
    expect(kv.store.size).toBe(0);
  });

  it('ajoute la racine au contrôle suivant quand le prestataire change', async () => {
    await connect(saasEnv(), 'client', { hostname: 'client.fr', method: 'cname', apex: 'client.fr', root: 'redirect' }, fleet);
    await refresh(saasEnv(), 'client', { hostname: 'www.client.fr', method: 'cname', apex: 'client.fr', root: 'alias' }, fleet);
    expect(cf.customs.map((custom) => custom.hostname)).toEqual(['www.client.fr', 'client.fr']);
    expect(kv.store.get('host:client.fr')).toBe('client');
  });

  it('continue de vérifier www quand la racine appartient à un autre site', async () => {
    await connect(saasEnv(), 'client', { hostname: 'client.fr', method: 'cname', apex: 'client.fr', root: 'redirect' }, fleet);
    await kv.put('host:client.fr', 'autre-site');
    const state = await refresh(saasEnv(), 'client', { hostname: 'www.client.fr', method: 'cname', apex: 'client.fr', root: 'alias' }, fleet);
    expect(state).toMatchObject({ hostname: 'www.client.fr', cname: { root: { hostname: 'client.fr', status: null } } });
    expect(kv.store.get('host:client.fr')).toBe('autre-site');
    expect(cf.customs.map((custom) => custom.hostname)).toEqual(['www.client.fr']);
  });

  it('ne réserve rien si l’un des noms appartient déjà à un autre site', async () => {
    await kv.put('host:client.fr', 'autre-site');
    await expect(
      connect(saasEnv(), 'client', { hostname: 'client.fr', method: 'cname', apex: 'client.fr', root: 'alias' }, fleet)
    ).rejects.toMatchObject({ status: 409 });
    expect(kv.store.get('host:www.client.fr')).toBeUndefined();
    expect(cf.customs).toHaveLength(0);
  });

  it('ignore une racine qui ne contient pas le nom saisi', async () => {
    const state = await connect(saasEnv(), 'client', { hostname: 'www.client.fr', method: 'cname', apex: 'autre.fr', root: 'alias' }, fleet);
    expect(state.cname?.root).toBeNull();
    expect(cf.customs.map((custom) => custom.hostname)).toEqual(['www.client.fr']);
  });
});

describe('site découpé en trois Workers', () => {
  async function liveOnApp() {
    const zone = { id: 'z1', name: 'client.fr', status: 'active', name_servers: [] };
    cf.zones.push(zone);
    await kv.put('zone:client.fr', 'client');
    cf.domains.push(
      { id: 'd1', hostname: 'client.fr', service: 'client', zone_id: 'z1' },
      { id: 'd2', hostname: 'www.client.fr', service: 'client', zone_id: 'z1' }
    );
  }

  it('relie un nouveau domaine à l’aiguillage', async () => {
    splitSites.add('client');
    cf.zones.push({ id: 'z1', name: 'client.fr', status: 'active', name_servers: [] });
    await kv.put('zone:client.fr', 'client');
    const state = await connect(env, 'client', { hostname: 'client.fr', method: 'nameservers' }, fleet);
    expect(state.phase).toBe('live');
    expect(cf.domains.map((domain) => domain.service)).toEqual(['client-web', 'client-web']);
  });

  for (const attachMoves of [true, false]) {
    it(`repointe vers l’aiguillage les noms encore reliés à l’application (attache qui ${attachMoves ? 'déplace' : 'refuse'})`, async () => {
      await liveOnApp();
      cf.options.attachMoves = attachMoves;
      expect((await refresh(env, 'client', { hostname: 'client.fr', method: 'nameservers' }, fleet)).phase).toBe('live');
      splitSites.add('client');
      const state = await refresh(env, 'client', { hostname: 'client.fr', method: 'nameservers' }, fleet);
      expect(state.phase).toBe('live');
      expect(cf.domains.map((domain) => [domain.hostname, domain.service]).sort()).toEqual([
        ['client.fr', 'client-web'],
        ['www.client.fr', 'client-web']
      ]);
      expect(cf.calls.some((call) => call.startsWith('DELETE /zones/z1/dns_records'))).toBe(false);
    });
  }

  it('rend le nom à l’application si l’aiguillage n’existe pas encore', async () => {
    await liveOnApp();
    splitSites.add('client');
    cf.options.missingWorkers.add('client-web');
    await expect(refresh(env, 'client', { hostname: 'client.fr', method: 'nameservers' }, fleet)).rejects.toMatchObject({ status: 502 });
    expect(cf.domains.map((domain) => [domain.hostname, domain.service]).sort()).toEqual([
      ['client.fr', 'client'],
      ['www.client.fr', 'client']
    ]);
  });

  it('ne crée pas de route à la vérification d’un nom relié par CNAME', async () => {
    const saasEnv = { ...env, SAAS_ZONE_ID: 'saas', SAAS_CNAME_TARGET: 'sites.exemple-fournisseur.fr' };
    await connect(saasEnv, 'client', { hostname: 'www.client.fr', method: 'cname', apex: 'client.fr', root: 'redirect' }, fleet);
    cf.routes.splice(0);
    await refresh(saasEnv, 'client', { hostname: 'www.client.fr', method: 'cname', apex: 'client.fr', root: 'redirect' }, fleet);
    expect(cf.routes).toEqual([]);
  });

  it('retire les noms du site, quel que soit le Worker qui les porte', async () => {
    await liveOnApp();
    cf.domains[1].service = 'client-web';
    const { removed } = await disconnect(env, 'client', { hostname: 'client.fr', method: 'nameservers' }, fleet);
    expect(removed.sort()).toEqual(['client.fr', 'www.client.fr']);
    expect(cf.domains).toEqual([]);
  });

  it('ne prend jamais le nom de l’aiguillage d’un autre site', async () => {
    await liveOnApp();
    cf.domains[0].service = 'autre-web';
    splitSites.add('client');
    await expect(refresh(env, 'client', { hostname: 'client.fr', method: 'nameservers' }, fleet)).rejects.toMatchObject({ status: 409 });
    expect(cf.domains[0].service).toBe('autre-web');
  });

  it('repointe la route d’un nom relié par CNAME', async () => {
    const saasEnv = { ...env, SAAS_ZONE_ID: 'saas', SAAS_CNAME_TARGET: 'sites.exemple-fournisseur.fr' };
    await connect(saasEnv, 'client', { hostname: 'www.client.fr', method: 'cname', apex: 'client.fr', root: 'redirect' }, fleet);
    expect(cf.routes).toEqual([expect.objectContaining({ pattern: 'www.client.fr/*', script: 'client' })]);
    splitSites.add('client');
    await refresh(saasEnv, 'client', { hostname: 'www.client.fr', method: 'cname', apex: 'client.fr', root: 'redirect' }, fleet);
    expect(cf.routes).toEqual([expect.objectContaining({ pattern: 'www.client.fr/*', script: 'client-web' })]);
  });
});

describe('DNS d’envoi des e-mails (Resend)', () => {
  const dkim = `p=${'A'.repeat(200)}`;
  const resendRecords = [
    { name: 'send.galerie-exemple.fr', type: 'MX', value: 'feedback-smtp.eu-west-1.amazonses.com', priority: 10 },
    { name: 'send.galerie-exemple.fr', type: 'TXT', value: '"v=spf1 include:amazonses.com ~all"' },
    { name: 'resend._domainkey.galerie-exemple.fr', type: 'TXT', value: dkim }
  ];

  it('écrit le chemin de retour et la clé DKIM, sans doublon au second passage', async () => {
    activeZone('galerie-exemple.fr', [{ id: 'mx1', type: 'MX', name: 'galerie-exemple.fr', content: 'mx.fournisseur.fr', priority: 10 }]);
    expect(await mailRecords(env, 'galerie-exemple', { hostname: 'galerie-exemple.fr', records: resendRecords }, fleet)).toEqual({ written: 3 });
    expect(await mailRecords(env, 'galerie-exemple', { hostname: 'galerie-exemple.fr', records: resendRecords }, fleet)).toEqual({ written: 0 });
    const zone = cf.records.get('zone-galerie-exemple.fr') ?? [];
    expect(zone.map((record) => `${record.type} ${record.name} ${record.content}`).sort()).toEqual([
      'MX galerie-exemple.fr mx.fournisseur.fr',
      'MX send.galerie-exemple.fr feedback-smtp.eu-west-1.amazonses.com',
      `TXT resend._domainkey.galerie-exemple.fr ${dkim}`,
      'TXT send.galerie-exemple.fr v=spf1 include:amazonses.com ~all'
    ]);
  });

  it('remplace une ancienne clé DKIM au lieu d’en ajouter une seconde', async () => {
    activeZone('galerie-exemple.fr', [{ id: 'old', type: 'TXT', name: 'resend._domainkey.galerie-exemple.fr', content: `p=${'B'.repeat(200)}` }]);
    await mailRecords(env, 'galerie-exemple', { hostname: 'galerie-exemple.fr', records: [resendRecords[2]] }, fleet);
    const keys = (cf.records.get('zone-galerie-exemple.fr') ?? []).filter((record) => record.name.startsWith('resend._domainkey'));
    expect(keys).toHaveLength(1);
    expect(keys[0].content).toBe(dkim);
  });

  it('refuse tout autre nom ou valeur, et la zone d’un autre site', async () => {
    activeZone('galerie-exemple.fr');
    const refused = [
      { name: 'galerie-exemple.fr', type: 'MX', value: 'mx.pirate.example', priority: 1 },
      { name: 'send.galerie-exemple.fr', type: 'TXT', value: 'v=spf1 include:pirate.example ~all' },
      { name: 'www.galerie-exemple.fr', type: 'TXT', value: dkim },
      { name: 'send.galerie-exemple.fr', type: 'CNAME', value: 'pirate.example' }
    ];
    for (const record of refused) {
      await expect(mailRecords(env, 'galerie-exemple', { hostname: 'galerie-exemple.fr', records: [record] }, fleet)).rejects.toBeInstanceOf(HttpError);
    }
    activeZone('autre-site.fr');
    await expect(mailRecords(env, 'galerie-exemple', { hostname: 'autre-site.fr', records: [resendRecords[0]] }, fleet)).rejects.toThrow('n’est pas attribué');
    expect(cf.records.get('zone-galerie-exemple.fr') ?? []).toHaveLength(0);
  });
});
