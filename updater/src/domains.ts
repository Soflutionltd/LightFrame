/**
 * LIGHTFRAME — Domaines des sites de la flotte.
 *
 * Seul détenteur du jeton Cloudflare qui crée des zones et touche aux DNS. Un site n'agit que
 * sur les domaines qui lui sont attribués : déclarés pour lui dans fleet.json (zones déjà sur
 * le compte) ou créés par ce service à sa demande (attribution gardée dans DOMAIN_CLAIMS).
 * Sans cette règle, l'admin d'un site pourrait réclamer n'importe quel domaine du compte.
 *
 * Deux méthodes :
 *   - « nameservers » : le domaine passe sur Cloudflare (zone du compte), le site y est attaché
 *     comme domaine personnalisé du Worker, à la racine et en www ;
 *   - « cname » : le client garde ses DNS chez son prestataire et pointe www (ou un autre
 *     sous-domaine) vers la zone fournisseur (Cloudflare for SaaS) ; une route envoie ce nom vers
 *     le Worker du site. La racine suit selon le prestataire : reliée elle aussi s'il sait faire un
 *     ALIAS (ou CNAME aplati) à la racine, sinon redirigée vers www par le prestataire lui-même.
 *
 * Le Worker qui porte les domaines d'un site est son application (`<slug>`, instances/<slug>/wrangler.toml),
 * ou son aiguillage (`<slug>-web`) s'il est découpé en trois Workers (`"split": true` dans fleet.json,
 * voir scripts/fleet/split.mjs). Au découpage d'un site déjà en ligne, ses noms restent sur l'application
 * jusqu'à une demande explicite (connect, refresh ou switch : bouton « Vérifier » de l'onglet Domaine) :
 * c'est la bascule, faite après le premier déploiement des trois Workers. Elle ne touche pas aux DNS du
 * client, et un nom qui ne peut pas être repointé revient à l'application.
 */
import { HttpError } from './http';

export type DomainMethod = 'nameservers' | 'cname';
export type DomainPhase = 'awaiting_nameservers' | 'ready_to_switch' | 'live' | 'awaiting_cname';
/** Racine d'un domaine relié par CNAME : reliée par ALIAS, ou redirigée vers www chez le prestataire. */
export type RootMode = 'alias' | 'redirect';

export interface DnsRecord {
  id?: string;
  type: string;
  name: string;
  content: string;
  proxied?: boolean;
  ttl?: number;
  priority?: number;
}

export interface DomainTarget {
  hostname: string;
  attached: boolean;
  /** Enregistrements web (A, AAAA, CNAME) qui servent encore l'ancien site sur ce nom. */
  conflicts: DnsRecord[];
}

export interface DomainState {
  hostname: string;
  method: DomainMethod;
  phase: DomainPhase;
  zone: { id: string; name: string; status: string; nameServers: string[]; originalNameServers: string[] } | null;
  targets: DomainTarget[];
  /** Enregistrements de la zone, à relire tant que les serveurs de noms ne sont pas changés. */
  records: DnsRecord[];
  cname: {
    target: string;
    status: string;
    sslStatus: string;
    verification: Array<{ type: string; name: string; value: string }>;
    /** Racine du domaine quand le nom relié est son www ; null pour un autre sous-domaine. */
    root: { hostname: string; mode: RootMode; status: string | null; sslStatus: string | null } | null;
  } | null;
  /** Enregistrements retirés à la bascule, rendus si le domaine est déconnecté. */
  replaced: DnsRecord[];
}

export interface DomainEnv {
  CF_DOMAINS_TOKEN?: string;
  CF_ACCOUNT_ID?: string;
  DOMAIN_CLAIMS?: KVNamespace;
  SAAS_ZONE_ID?: string;
  SAAS_CNAME_TARGET?: string;
}

/** Ce que fleet.json dit d'un site. */
export interface FleetEntry {
  /** Domaines déjà sur le compte et attribués au site. */
  domains: string[];
  /** Site découpé en trois Workers : ses domaines vont à l'aiguillage `<slug>-web`. */
  split: boolean;
}

export type FleetLookup = (site: string) => Promise<FleetEntry>;

/** Worker qui doit porter les domaines du site. */
export function domainWorker(site: string, entry: FleetEntry): string {
  return entry.split ? `${site}-web` : site;
}

/** Workers du site qui peuvent porter l'un de ses noms : l'application, ou l'aiguillage d'un site découpé. */
function ownsService(site: string, service: string | undefined): boolean {
  return service === site || service === `${site}-web`;
}

interface Zone {
  id: string;
  name: string;
  status: string;
  name_servers?: string[];
  original_name_servers?: string[] | null;
}

interface WorkerDomain {
  id: string;
  hostname: string;
  service: string;
  zone_id: string;
}

interface CustomHostname {
  id: string;
  hostname: string;
  status: string;
  ssl?: { status?: string; validation_records?: Array<{ txt_name?: string; txt_value?: string }> };
  ownership_verification?: { type?: string; name?: string; value?: string };
}

interface WorkerRoute {
  id: string;
  pattern: string;
  script?: string;
}

const WEB_TYPES = new Set(['A', 'AAAA', 'CNAME']);
const HOSTNAME_RE = /^(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9-]{2,63}$/;
const PROBE_TIMEOUT_MS = 10_000;

/** Nom d'hôte saisi par un client (avec ou sans https://, chemin ou point final) mis au propre. */
export function normalizeHostname(input: unknown): string {
  if (typeof input !== 'string' || !input.trim()) throw new HttpError(400, 'Nom de domaine manquant.');
  const raw = input.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/[/?#].*$/, '').replace(/\.$/, '');
  let hostname: string;
  try {
    // L'URL convertit un domaine accentué en sa forme ASCII (punycode), seule comprise par les DNS.
    hostname = new URL(`https://${raw}`).hostname;
  } catch {
    throw new HttpError(400, `Nom de domaine invalide : ${input.trim()}.`);
  }
  if (!HOSTNAME_RE.test(hostname)) throw new HttpError(400, `Nom de domaine invalide : ${input.trim()}.`);
  if (/\.(workers|pages)\.dev$/.test(hostname)) {
    throw new HttpError(400, 'Une adresse workers.dev ou pages.dev n’est pas un domaine à relier.');
  }
  return hostname;
}

/** Zones candidates pour un nom, de la plus précise à la plus large (jamais le seul suffixe). */
export function zoneCandidates(hostname: string): string[] {
  const labels = hostname.split('.');
  const candidates: string[] = [];
  for (let start = 0; start <= labels.length - 2; start += 1) candidates.push(labels.slice(start).join('.'));
  return candidates;
}

/** Noms servis par le site : la racine et le www vont ensemble, un autre sous-domaine seul. */
export function targetHostnames(hostname: string, zoneName: string): string[] {
  if (hostname === zoneName) return [hostname, `www.${zoneName}`];
  if (hostname === `www.${zoneName}`) return [hostname, zoneName];
  return [hostname];
}

function summarize(record: DnsRecord): DnsRecord {
  return {
    id: record.id,
    type: record.type,
    name: record.name,
    content: record.content,
    proxied: record.proxied,
    ttl: record.ttl,
    ...(record.priority !== undefined ? { priority: record.priority } : {})
  };
}

class Cloudflare {
  constructor(
    private readonly token: string,
    readonly accountId: string
  ) {}

  async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const headers = new Headers(init.headers);
    headers.set('authorization', `Bearer ${this.token}`);
    if (typeof init.body === 'string') headers.set('content-type', 'application/json');
    const res = await fetch(`https://api.cloudflare.com/client/v4${path}`, { ...init, headers });
    const text = await res.text();
    // Certaines suppressions (domaine d'un Worker) répondent 200 sans corps.
    if (res.ok && !text.trim()) return undefined as T;
    type Envelope = { success?: boolean; errors?: Array<{ code: number; message: string }>; result?: T };
    let body: Envelope | null = null;
    try {
      body = JSON.parse(text) as Envelope;
    } catch {
      // Page d'erreur HTML d'un intermédiaire : le code HTTP suffit au message.
    }
    if (!res.ok || !body?.success) {
      const detail = body?.errors?.map((item) => `${item.message} (${item.code})`).join(', ') || `réponse ${res.status}`;
      throw new HttpError(res.status >= 500 ? 502 : 400, `Cloudflare a refusé l’opération (détail technique : ${detail}).`);
    }
    return body.result as T;
  }

  async findZone(hostname: string): Promise<Zone | null> {
    for (const name of zoneCandidates(hostname)) {
      const zones = await this.request<Zone[]>(
        `/zones?name=${encodeURIComponent(name)}&account.id=${this.accountId}&per_page=1`
      );
      if (zones[0]) return zones[0];
    }
    return null;
  }

  webRecords(zoneId: string, name: string): Promise<DnsRecord[]> {
    return this.request<DnsRecord[]>(`/zones/${zoneId}/dns_records?name=${encodeURIComponent(name)}&per_page=100`).then(
      (records) => records.filter((record) => WEB_TYPES.has(record.type))
    );
  }

  workerDomains(zoneId: string): Promise<WorkerDomain[]> {
    return this.request<WorkerDomain[]>(`/accounts/${this.accountId}/workers/domains?zone_id=${zoneId}`);
  }

  attach(hostname: string, service: string, zoneId: string): Promise<WorkerDomain> {
    return this.request<WorkerDomain>(`/accounts/${this.accountId}/workers/domains`, {
      method: 'PUT',
      body: JSON.stringify({ hostname, service, zone_id: zoneId })
    });
  }
}

function cloudflare(env: DomainEnv): Cloudflare {
  if (!env.CF_DOMAINS_TOKEN || !env.CF_ACCOUNT_ID) {
    throw new HttpError(503, 'Connexion de domaine indisponible : jeton Cloudflare du service central absent.');
  }
  return new Cloudflare(env.CF_DOMAINS_TOKEN, env.CF_ACCOUNT_ID);
}

function claims(env: DomainEnv): KVNamespace {
  if (!env.DOMAIN_CLAIMS) throw new HttpError(503, 'Connexion de domaine indisponible : registre des domaines absent.');
  return env.DOMAIN_CLAIMS;
}

function saas(env: DomainEnv): { zoneId: string; target: string } {
  if (!env.SAAS_ZONE_ID || !env.SAAS_CNAME_TARGET) {
    throw new HttpError(503, 'Connexion par CNAME pas encore disponible sur cette installation.');
  }
  return { zoneId: env.SAAS_ZONE_ID, target: env.SAAS_CNAME_TARGET };
}

async function zoneOwner(env: DomainEnv, zoneName: string, site: string, fleet: FleetLookup): Promise<boolean> {
  if ((await fleet(site)).domains.includes(zoneName)) return true;
  return (await claims(env).get(`zone:${zoneName}`)) === site;
}

async function requireOwnedZone(env: DomainEnv, cf: Cloudflare, site: string, hostname: string, fleet: FleetLookup): Promise<Zone> {
  const zone = await cf.findZone(hostname);
  if (!zone) throw new HttpError(404, `Aucune zone Cloudflare pour ${hostname} : reliez d’abord le domaine.`);
  if (!(await zoneOwner(env, zone.name, site, fleet))) {
    throw new HttpError(403, `${zone.name} est déjà géré sur le compte et n’est pas attribué à ce site.`);
  }
  return zone;
}

function zoneSummary(zone: Zone): NonNullable<DomainState['zone']> {
  return {
    id: zone.id,
    name: zone.name,
    status: zone.status,
    nameServers: zone.name_servers ?? [],
    originalNameServers: zone.original_name_servers ?? []
  };
}

/** `worker` : Worker qui doit porter les noms ; un nom relié à un autre Worker du site reste à repointer. */
async function nameserverState(cf: Cloudflare, site: string, worker: string, hostname: string, zone: Zone): Promise<DomainState> {
  const names = targetHostnames(hostname, zone.name);
  const base = { hostname, method: 'nameservers' as const, zone: zoneSummary(zone), cname: null, replaced: [] };

  if (zone.status !== 'active') {
    const records = await cf.request<DnsRecord[]>(`/zones/${zone.id}/dns_records?per_page=100`);
    return {
      ...base,
      phase: 'awaiting_nameservers',
      targets: names.map((name) => ({ hostname: name, attached: false, conflicts: [] })),
      records: records.map(summarize)
    };
  }

  const domains = await cf.workerDomains(zone.id);
  const targets: DomainTarget[] = [];
  for (const name of names) {
    const domain = domains.find((item) => item.hostname === name);
    if (domain && !ownsService(site, domain.service)) {
      throw new HttpError(409, `${name} est déjà relié à un autre site de la flotte.`);
    }
    const attached = domain?.service === worker;
    // Un nom déjà relié à un Worker du site n'a aucun ancien site à retirer : seulement à repointer.
    targets.push({ hostname: name, attached, conflicts: domain ? [] : (await cf.webRecords(zone.id, name)).map(summarize) });
  }
  return {
    ...base,
    phase: targets.every((target) => target.attached) ? 'live' : 'ready_to_switch',
    targets,
    records: []
  };
}

/**
 * Attache le site sans rien retirer, seulement si aucun ancien site n'occupe l'un des noms :
 * sinon la racine et le www serviraient deux sites différents jusqu'à la bascule.
 */
async function attachFree(cf: Cloudflare, worker: string, state: DomainState): Promise<boolean> {
  if (state.phase !== 'ready_to_switch' || !state.zone) return false;
  const pending = state.targets.filter((target) => !target.attached);
  if (pending.some((target) => target.conflicts.length > 0)) return false;
  for (const target of pending) await attachTo(cf, target.hostname, worker, state.zone.id);
  return pending.length > 0;
}

/**
 * Relie `hostname` à `worker`. Un nom encore relié à l'autre Worker du même site (site découpé
 * depuis) est déplacé : la doc de Cloudflare ne dit pas si l'attache réattribue un nom déjà pris,
 * donc l'attache est tentée, son résultat vérifié, et sinon le nom est détaché puis rattaché. Si ce
 * rattachement échoue (aiguillage pas encore déployé, panne passagère), le nom est rendu au Worker
 * qui le portait : au pire quelques secondes sans site, jamais un nom laissé vide. L'appelant a
 * vérifié que le nom est au site.
 */
async function attachTo(cf: Cloudflare, hostname: string, worker: string, zoneId: string): Promise<void> {
  const current = (await cf.workerDomains(zoneId)).find((domain) => domain.hostname === hostname);
  if (!current) {
    await cf.attach(hostname, worker, zoneId);
    return;
  }
  if (current.service === worker) return;
  const moved = await cf.attach(hostname, worker, zoneId).then(
    (domain) => domain.service === worker,
    (error: unknown) => {
      if (error instanceof HttpError) return false;
      throw error;
    }
  );
  if (moved) return;
  await cf.request(`/accounts/${cf.accountId}/workers/domains/${current.id}`, { method: 'DELETE' });
  try {
    await cf.attach(hostname, worker, zoneId);
  } catch (error) {
    await cf.attach(hostname, current.service, zoneId);
    const detail = error instanceof Error ? error.message : String(error);
    throw new HttpError(502, `${hostname} n’a pas pu passer sur ${worker} (${detail}) : il reste servi par ${current.service}.`);
  }
}

/** Noms reliés par CNAME : la racine et le www vont ensemble (le site est servi sur www), un autre sous-domaine seul. */
export function cnameNames(hostname: string, apex: string | null): { primary: string; root: string | null } {
  if (apex && (hostname === apex || hostname === `www.${apex}`)) return { primary: `www.${apex}`, root: apex };
  return { primary: hostname, root: null };
}

/** Racine du domaine, lue par le site dans le DNS public ; ignorée si elle ne contient pas le nom saisi. */
function apexOf(value: unknown, hostname: string): string | null {
  if (typeof value !== 'string' || !value) return null;
  const apex = normalizeHostname(value);
  return hostname === apex || hostname.endsWith(`.${apex}`) ? apex : null;
}

function rootMode(value: unknown): RootMode {
  return value === 'alias' ? 'alias' : 'redirect';
}

async function customHostname(cf: Cloudflare, zoneId: string, hostname: string): Promise<CustomHostname | null> {
  const [custom] = await cf.request<CustomHostname[]>(`/zones/${zoneId}/custom_hostnames?hostname=${encodeURIComponent(hostname)}`);
  return custom ?? null;
}

function verificationOf(custom: CustomHostname): Array<{ type: string; name: string; value: string }> {
  const records: Array<{ type: string; name: string; value: string }> = [];
  if (custom.status !== 'active' && custom.ownership_verification?.name && custom.ownership_verification.value) {
    records.push({ type: 'TXT', name: custom.ownership_verification.name, value: custom.ownership_verification.value });
  }
  for (const record of custom.ssl?.validation_records ?? []) {
    if (record.txt_name && record.txt_value) records.push({ type: 'TXT', name: record.txt_name, value: record.txt_value });
  }
  return records;
}

/** Vérifie qu'aucun nom n'appartient à un autre site, avant d'en réserver un seul. */
async function checkFreeHostnames(cf: Cloudflare, kv: KVNamespace, zoneId: string, site: string, names: string[]): Promise<void> {
  for (const name of names) {
    const claimed = await kv.get(`host:${name}`);
    if (claimed && claimed !== site) throw new HttpError(409, `${name} est déjà relié à un autre site.`);
    if (!claimed && (await customHostname(cf, zoneId, name))) throw new HttpError(409, `${name} est déjà utilisé par un autre site LightFrame.`);
  }
}

/**
 * Envoie chaque nom vers `worker` : repointe la route d'un autre Worker du site, et crée celle qui
 * manque si `create` (connexion d'un nom ; une vérification ne fait que repointer).
 */
async function pointRoutes(cf: Cloudflare, zoneId: string, site: string, worker: string, names: string[], create: boolean): Promise<void> {
  const routes = await cf.request<WorkerRoute[]>(`/zones/${zoneId}/workers/routes`);
  for (const name of names) {
    const pattern = `${name}/*`;
    const route = routes.find((item) => item.pattern === pattern);
    if (!route) {
      if (!create) continue;
      await cf.request(`/zones/${zoneId}/workers/routes`, { method: 'POST', body: JSON.stringify({ pattern, script: worker }) });
    } else if (route.script !== worker && ownsService(site, route.script)) {
      await cf.request(`/zones/${zoneId}/workers/routes/${route.id}`, { method: 'PUT', body: JSON.stringify({ pattern, script: worker }) });
    }
  }
}

/** Réserve un nom pour le site, le déclare à Cloudflare for SaaS et l'envoie vers le Worker qui porte ses domaines. */
async function linkHostnames(cf: Cloudflare, kv: KVNamespace, zoneId: string, site: string, worker: string, names: string[]): Promise<void> {
  for (const name of names) {
    await kv.put(`host:${name}`, site);
    if (!(await customHostname(cf, zoneId, name))) {
      await cf.request(`/zones/${zoneId}/custom_hostnames`, {
        method: 'POST',
        body: JSON.stringify({ hostname: name, ssl: { method: 'http', type: 'dv' }, custom_metadata: { site } })
      });
    }
  }
  await pointRoutes(cf, zoneId, site, worker, names, true);
}

async function cnameState(env: DomainEnv, cf: Cloudflare, primary: string, root: string | null, mode: RootMode): Promise<DomainState> {
  const { zoneId, target } = saas(env);
  const custom = await customHostname(cf, zoneId, primary);
  if (!custom) throw new HttpError(404, `${primary} n’est pas relié : relancez la connexion.`);
  const rootCustom = root ? await customHostname(cf, zoneId, root) : null;
  const verification = [...verificationOf(custom), ...(rootCustom ? verificationOf(rootCustom) : [])];
  const sslStatus = custom.ssl?.status ?? 'unknown';
  return {
    hostname: primary,
    method: 'cname',
    phase: custom.status === 'active' && sslStatus === 'active' ? 'live' : 'awaiting_cname',
    zone: null,
    targets: [
      { hostname: primary, attached: custom.status === 'active', conflicts: [] },
      ...(rootCustom ? [{ hostname: rootCustom.hostname, attached: rootCustom.status === 'active', conflicts: [] }] : [])
    ],
    records: [],
    cname: {
      target,
      status: custom.status,
      sslStatus,
      verification,
      root: root
        ? { hostname: root, mode, status: rootCustom?.status ?? null, sslStatus: rootCustom?.ssl?.status ?? null }
        : null
    },
    replaced: []
  };
}

async function requireCnameClaim(env: DomainEnv, site: string, hostname: string): Promise<void> {
  if ((await claims(env).get(`host:${hostname}`)) !== site) {
    throw new HttpError(403, `${hostname} n’est pas attribué à ce site.`);
  }
}

function method(value: unknown): DomainMethod {
  if (value === 'nameservers' || value === 'cname') return value;
  throw new HttpError(400, 'Méthode de connexion inconnue.');
}

export function capabilities(env: DomainEnv): { nameservers: boolean; cname: boolean; cnameTarget: string | null } {
  const nameservers = Boolean(env.CF_DOMAINS_TOKEN && env.CF_ACCOUNT_ID && env.DOMAIN_CLAIMS);
  return {
    nameservers,
    cname: nameservers && Boolean(env.SAAS_ZONE_ID && env.SAAS_CNAME_TARGET),
    cnameTarget: env.SAAS_CNAME_TARGET ?? null
  };
}

export async function connect(env: DomainEnv, site: string, body: Record<string, unknown>, fleet: FleetLookup): Promise<DomainState> {
  const hostname = normalizeHostname(body.hostname);
  const cf = cloudflare(env);
  const kv = claims(env);
  const worker = domainWorker(site, await fleet(site));

  if (method(body.method) === 'cname') {
    const { zoneId } = saas(env);
    const { primary, root } = cnameNames(hostname, apexOf(body.apex, hostname));
    const mode = rootMode(body.root);
    // La racine n'est déclarée que si le prestataire sait la relier : redirigée, elle ne passe jamais par ici.
    const names = root && mode === 'alias' ? [primary, root] : [primary];
    await checkFreeHostnames(cf, kv, zoneId, site, names);
    await linkHostnames(cf, kv, zoneId, site, worker, names);
    return cnameState(env, cf, primary, root, mode);
  }

  let zone = await cf.findZone(hostname);
  if (zone) {
    if (!(await zoneOwner(env, zone.name, site, fleet))) {
      throw new HttpError(403, `${zone.name} est déjà géré sur le compte et n’est pas attribué à ce site.`);
    }
  } else {
    const zoneName = hostname.replace(/^www\./, '');
    const pending = await kv.get(`site:${site}`);
    if (pending && pending !== zoneName) {
      throw new HttpError(409, `Ce site attend déjà ${pending} : déconnectez-le avant d’en relier un autre.`);
    }
    try {
      zone = await cf.request<Zone>('/zones', {
        method: 'POST',
        body: JSON.stringify({ name: zoneName, account: { id: cf.accountId }, type: 'full' })
      });
    } catch (error) {
      if (error instanceof HttpError && /subdomain/i.test(error.message)) {
        throw new HttpError(400, `${zoneName} est un sous-domaine : saisissez le domaine principal, ou utilisez la méthode CNAME.`);
      }
      throw error;
    }
    await kv.put(`zone:${zone.name}`, site);
    await kv.put(`site:${site}`, zone.name);
  }

  if (zone.status !== 'active') {
    const records = await cf.request<DnsRecord[]>(`/zones/${zone.id}/dns_records?per_page=1`);
    // Reprise des enregistrements actuels du domaine (e-mail compris) avant le changement de serveurs.
    if (records.length === 0) await cf.request(`/zones/${zone.id}/dns_records/scan`, { method: 'POST' });
  }
  const state = await nameserverState(cf, site, worker, hostname, zone);
  return (await attachFree(cf, worker, state)) ? nameserverState(cf, site, worker, hostname, zone) : state;
}

export async function refresh(env: DomainEnv, site: string, body: Record<string, unknown>, fleet: FleetLookup): Promise<DomainState> {
  const hostname = normalizeHostname(body.hostname);
  const cf = cloudflare(env);
  const worker = domainWorker(site, await fleet(site));
  if (method(body.method) === 'cname') {
    await requireCnameClaim(env, site, hostname);
    const { primary, root } = cnameNames(hostname, apexOf(body.apex, hostname));
    const mode = rootMode(body.root);
    // Noms déjà reliés : repointés vers l'aiguillage si le site a été découpé depuis.
    const linked = root && (await claims(env).get(`host:${root}`)) === site ? [primary, root] : [primary];
    await pointRoutes(cf, saas(env).zoneId, site, worker, linked, false);
    if (root && mode === 'alias' && (await claims(env).get(`host:${root}`)) !== site) {
      // Le prestataire sait maintenant relier la racine (ALIAS ajouté, ou prestataire changé).
      // Prise par un autre site, elle reste à part : www continue d'être vérifié normalement.
      const { zoneId } = saas(env);
      const free = await checkFreeHostnames(cf, claims(env), zoneId, site, [root]).then(
        () => true,
        (error: unknown) => {
          if (error instanceof HttpError && error.status === 409) return false;
          throw error;
        }
      );
      if (free) await linkHostnames(cf, claims(env), zoneId, site, worker, [root]);
    }
    return cnameState(env, cf, primary, root, mode);
  }
  let zone = await requireOwnedZone(env, cf, site, hostname, fleet);
  if (zone.status !== 'active' && body.recheck === true) {
    // Cloudflare limite ces relances ; il revérifie aussi de lui-même, l'état relu reste juste.
    await cf.request(`/zones/${zone.id}/activation_check`, { method: 'PUT' }).catch(() => null);
    zone = await requireOwnedZone(env, cf, site, hostname, fleet);
  }
  if (zone.status === 'active') await claims(env).delete(`site:${site}`);
  const state = await nameserverState(cf, site, worker, hostname, zone);
  return (await attachFree(cf, worker, state)) ? nameserverState(cf, site, worker, hostname, zone) : state;
}

/** Ajoute à une zone en attente les enregistrements d'un fichier de zone (format BIND). */
export async function importRecords(env: DomainEnv, site: string, body: Record<string, unknown>, fleet: FleetLookup): Promise<DomainState> {
  const hostname = normalizeHostname(body.hostname);
  if (typeof body.bind !== 'string' || !body.bind.trim()) throw new HttpError(400, 'Fichier de zone vide.');
  if (body.bind.length > 256_000) throw new HttpError(413, 'Fichier de zone trop lourd (250 Ko au plus).');
  const cf = cloudflare(env);
  const zone = await requireOwnedZone(env, cf, site, hostname, fleet);
  if (zone.status === 'active') {
    throw new HttpError(409, 'Domaine déjà actif : les enregistrements se modifient un par un, pas par import.');
  }
  const form = new FormData();
  form.set('file', new File([body.bind], 'zone.txt', { type: 'text/plain' }));
  form.set('proxied', 'false');
  await cf.request(`/zones/${zone.id}/dns_records/import`, { method: 'POST', body: form });
  return nameserverState(cf, site, domainWorker(site, await fleet(site)), hostname, zone);
}

/** Met le site en ligne sur le domaine : retire l'ancien site (A, AAAA, CNAME de ces noms seulement). */
export async function switchToSite(env: DomainEnv, site: string, body: Record<string, unknown>, fleet: FleetLookup): Promise<DomainState> {
  const hostname = normalizeHostname(body.hostname);
  const cf = cloudflare(env);
  const worker = domainWorker(site, await fleet(site));
  const zone = await requireOwnedZone(env, cf, site, hostname, fleet);
  if (zone.status !== 'active') throw new HttpError(409, 'Les serveurs de noms ne sont pas encore changés chez le registraire.');
  const before = await nameserverState(cf, site, worker, hostname, zone);
  const replaced: DnsRecord[] = [];
  for (const target of before.targets.filter((item) => !item.attached)) {
    for (const record of target.conflicts) {
      await cf.request(`/zones/${zone.id}/dns_records/${record.id}`, { method: 'DELETE' });
      replaced.push(record);
    }
    await attachTo(cf, target.hostname, worker, zone.id);
  }
  return { ...(await nameserverState(cf, site, worker, hostname, zone)), replaced };
}

export async function disconnect(env: DomainEnv, site: string, body: Record<string, unknown>, fleet: FleetLookup): Promise<{ removed: string[] }> {
  const hostname = normalizeHostname(body.hostname);
  const cf = cloudflare(env);
  const kv = claims(env);

  if (method(body.method) === 'cname') {
    await requireCnameClaim(env, site, hostname);
    const { zoneId } = saas(env);
    const { root } = cnameNames(hostname, apexOf(body.apex, hostname));
    // La racine n'est retirée que si elle a été reliée pour ce site.
    const names = root && (await kv.get(`host:${root}`)) === site ? [hostname, root] : [hostname];
    const routes = await cf.request<WorkerRoute[]>(`/zones/${zoneId}/workers/routes`);
    for (const name of names) {
      for (const route of routes.filter((item) => item.pattern === `${name}/*` && ownsService(site, item.script))) {
        await cf.request(`/zones/${zoneId}/workers/routes/${route.id}`, { method: 'DELETE' });
      }
      const custom = await customHostname(cf, zoneId, name);
      if (custom) await cf.request(`/zones/${zoneId}/custom_hostnames/${custom.id}`, { method: 'DELETE' });
      await kv.delete(`host:${name}`);
    }
    return { removed: names };
  }

  const zone = await requireOwnedZone(env, cf, site, hostname, fleet);
  const names = targetHostnames(hostname, zone.name);
  const removed: string[] = [];
  for (const domain of await cf.workerDomains(zone.id)) {
    if (names.includes(domain.hostname) && ownsService(site, domain.service)) {
      await cf.request(`/accounts/${cf.accountId}/workers/domains/${domain.id}`, { method: 'DELETE' });
      removed.push(domain.hostname);
    }
  }

  const restore = Array.isArray(body.restore) ? (body.restore as DnsRecord[]) : [];
  for (const record of restore) {
    if (!WEB_TYPES.has(record.type) || !names.includes(record.name) || typeof record.content !== 'string') continue;
    await cf.request(`/zones/${zone.id}/dns_records`, {
      method: 'POST',
      body: JSON.stringify({ type: record.type, name: record.name, content: record.content, proxied: record.proxied ?? false, ttl: record.ttl ?? 1 })
    });
  }

  // Une zone créée pour ce site et jamais activée ne sert à personne ; une zone active garde
  // les DNS du client (e-mail compris) et n'est jamais supprimée ici.
  if (zone.status !== 'active' && (await kv.get(`zone:${zone.name}`)) === site) {
    await cf.request(`/zones/${zone.id}`, { method: 'DELETE' });
    await kv.delete(`zone:${zone.name}`);
    await kv.delete(`site:${site}`);
  }
  return { removed };
}

/** Le site répond-il sur son domaine ? Appelé par le contrôle horaire du site. */
export async function probe(env: DomainEnv, site: string, body: Record<string, unknown>, fleet: FleetLookup): Promise<{ ok: boolean; status: number | null; ms: number; error: string | null }> {
  const hostname = normalizeHostname(body.hostname);
  const cf = cloudflare(env);
  if (method(body.method) === 'cname') {
    await requireCnameClaim(env, site, hostname);
  } else {
    await requireOwnedZone(env, cf, site, hostname, fleet);
  }
  const started = Date.now();
  try {
    const res = await fetch(`https://${hostname}/`, {
      redirect: 'manual',
      headers: { 'user-agent': 'LightFrame-Monitor/1.0' },
      signal: AbortSignal.timeout(PROBE_TIMEOUT_MS)
    });
    return { ok: res.status < 500, status: res.status, ms: Date.now() - started, error: null };
  } catch (error) {
    return { ok: false, status: null, ms: Date.now() - started, error: probeError(error) };
  }
}

function probeError(error: unknown): string {
  if (error instanceof Error && error.name === 'TimeoutError') return `délai de ${PROBE_TIMEOUT_MS / 1000} secondes dépassé`;
  return `connexion impossible (${error instanceof Error ? error.message : String(error)})`;
}

/** Enregistrement d'envoi d'e-mails demandé par un site (voir mailRecords). */
interface MailRecordInput {
  name: string;
  type: 'MX' | 'TXT';
  value: string;
  priority?: number;
}

const MAIL_MX_RE = /^feedback-smtp\.[a-z0-9-]+\.amazonses\.com$/;
const MAIL_SPF_RE = /^v=spf1 include:amazonses\.com ~all$/;
const MAIL_DKIM_RE = /^p=[A-Za-z0-9+/=]{100,1000}$/;

/**
 * Valide un enregistrement d'envoi (Resend) : seuls le chemin de retour `send.<zone>` (MX et SPF)
 * et la clé DKIM `resend._domainkey.<zone>` sont acceptés, avec les valeurs que Resend donne.
 * Un site ne peut donc rien écrire d'autre dans sa zone par ce chemin.
 */
export function parseMailRecord(input: unknown, zoneName: string): MailRecordInput {
  const record = (input ?? {}) as Record<string, unknown>;
  const name = typeof record.name === 'string' ? record.name.trim().toLowerCase().replace(/\.$/, '') : '';
  const value = typeof record.value === 'string' ? record.value.trim().replace(/^"(.*)"$/, '$1') : '';
  const sendName = `send.${zoneName}`;
  if (record.type === 'MX' && name === sendName && MAIL_MX_RE.test(value)) {
    const priority = Number(record.priority ?? 10);
    return { name, type: 'MX', value, priority: Number.isInteger(priority) && priority >= 0 && priority <= 100 ? priority : 10 };
  }
  if (record.type === 'TXT' && name === sendName && MAIL_SPF_RE.test(value)) return { name, type: 'TXT', value };
  if (record.type === 'TXT' && name === `resend._domainkey.${zoneName}` && MAIL_DKIM_RE.test(value)) return { name, type: 'TXT', value };
  throw new HttpError(400, `Enregistrement d’envoi refusé : ${String(record.type)} ${name || '(sans nom)'}.`);
}

/**
 * Écrit dans la zone du site les enregistrements d'envoi d'e-mails (Resend). Un enregistrement du
 * même nom et du même rôle est mis à jour, jamais doublé ; le reste de la zone n'est pas touché.
 */
export async function mailRecords(env: DomainEnv, site: string, body: Record<string, unknown>, fleet: FleetLookup): Promise<{ written: number }> {
  const hostname = normalizeHostname(body.hostname);
  if (!Array.isArray(body.records) || body.records.length === 0 || body.records.length > 5) {
    throw new HttpError(400, 'Enregistrements d’envoi attendus (5 au plus).');
  }
  const cf = cloudflare(env);
  const zone = await requireOwnedZone(env, cf, site, hostname, fleet);
  const records = body.records.map((record) => parseMailRecord(record, zone.name));
  let written = 0;
  for (const record of records) {
    const existing = await cf.request<DnsRecord[]>(
      `/zones/${zone.id}/dns_records?type=${record.type}&name=${encodeURIComponent(record.name)}&per_page=100`
    );
    if (existing.some((item) => item.content.replace(/^"(.*)"$/, '$1') === record.value)) continue;
    // Même rôle : l'ancien SPF du chemin de retour, ou l'ancienne clé DKIM. Un MX est ajouté à côté.
    const isSpf = (item: DnsRecord) => item.content.replace(/^"/, '').startsWith('v=spf1');
    const same = record.type !== 'TXT' ? undefined : record.name.startsWith('send.') ? existing.find(isSpf) : existing[0];
    const payload = JSON.stringify({
      type: record.type,
      name: record.name,
      content: record.value,
      ttl: 1,
      ...(record.priority !== undefined ? { priority: record.priority } : {})
    });
    if (same?.id) {
      await cf.request(`/zones/${zone.id}/dns_records/${same.id}`, { method: 'PATCH', body: payload });
    } else {
      await cf.request(`/zones/${zone.id}/dns_records`, { method: 'POST', body: payload });
    }
    written += 1;
  }
  return { written };
}
