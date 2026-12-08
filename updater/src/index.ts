/**
 * LIGHTFRAME — Service central de mise à jour.
 *
 * Seul détenteur du jeton GitHub : les sites n'ont qu'une liaison de service
 * vers ce Worker, qui n'a pas d'URL publique. Il expose :
 *   GET  /latest           dernière version publiée et ses notes
 *   POST /update           { site, version } → lance le déploiement de ce site
 *   GET  /catalog          bibliothèque des extensions (voir catalog.ts)
 *   GET  /runs?site=<slug> dernières mises à jour de ce site
 *   GET  /domains/capabilities, POST /domains/<action>  domaines des sites et DNS d’envoi des e-mails (voir domains.ts)
 *
 * Il ne déploie rien lui-même : il déclenche le workflow « fleet » de GitHub
 * Actions, qui construit, déploie, vérifie et remet en arrière si besoin.
 */

import { CATALOG } from './catalog';
import { HttpError } from './http';
import {
  capabilities,
  connect,
  disconnect,
  importRecords,
  mailRecords,
  probe,
  refresh,
  switchToSite,
  type DomainEnv,
  type FleetEntry,
  type FleetLookup
} from './domains';

interface Env extends DomainEnv {
  GITHUB_TOKEN: string;
  GITHUB_REPO: string;
  FLEET_WORKFLOW: string;
}

interface LatestRelease {
  version: string;
  name: string;
  notes: string;
  publishedAt: string;
  url: string;
  /** Nouveautés rédigées pour les clients (src/lib/release-notes/data/<version>.json), ou null si la version n'en a pas. */
  highlights: unknown;
}

interface UpdateRun {
  id: number;
  status: 'queued' | 'in_progress' | 'completed';
  conclusion: 'success' | 'failure' | 'cancelled' | 'skipped' | null;
  createdAt: string;
  url: string;
}

interface GitHubRun {
  id: number;
  status: string;
  conclusion: string | null;
  created_at: string;
  html_url: string;
  display_title: string;
}

interface GitHubJob {
  name: string;
  status: string;
  conclusion: string | null;
  started_at: string | null;
}

const SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/;
const CACHE_MS = 5 * 60 * 1000;

let latestCache: { value: LatestRelease; at: number } | null = null;
/** Sites de la flotte et domaines déjà sur le compte qui leur sont attribués. */
let fleetCache: { value: Map<string, FleetEntry>; at: number } | null = null;

const DOMAIN_ACTIONS = { connect, refresh, import: importRecords, switch: switchToSite, disconnect, probe, mailrecords: mailRecords } as const;

async function github(env: Env, path: string, init: RequestInit = {}): Promise<Response> {
  const res = await fetch(`https://api.github.com/repos/${env.GITHUB_REPO}${path}`, {
    ...init,
    headers: {
      accept: 'application/vnd.github+json',
      authorization: `Bearer ${env.GITHUB_TOKEN}`,
      'user-agent': 'lightframe-updater',
      'x-github-api-version': '2022-11-28',
      ...init.headers
    }
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    throw new HttpError(502, `GitHub ${res.status} sur ${path} : ${detail.slice(0, 200)}`);
  }
  return res;
}

/**
 * Notes de release-please lisibles par un client : sans liens de commits ni
 * références techniques.
 */
function cleanNotes(markdown: string): string {
  return markdown
    .replace(/^## \[?[\d.]+\]?.*$/m, '')
    .replace(/\s*\(\[[0-9a-f]{7,40}\]\([^)]*\)\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^### /gm, '')
    .replace(/^\* /gm, '• ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Nouveautés rédigées de la version, lues dans le dépôt à l'étiquette publiée ; null si le fichier n'existe pas. */
async function releaseHighlights(env: Env, tag: string): Promise<unknown> {
  const version = tag.replace(/^v/, '');
  const res = await fetch(
    `https://api.github.com/repos/${env.GITHUB_REPO}/contents/src/lib/release-notes/data/${encodeURIComponent(version)}.json?ref=${encodeURIComponent(tag)}`,
    {
      headers: {
        accept: 'application/vnd.github.raw+json',
        authorization: `Bearer ${env.GITHUB_TOKEN}`,
        'user-agent': 'lightframe-updater',
        'x-github-api-version': '2022-11-28'
      }
    }
  );
  if (res.status === 404) {
    await res.body?.cancel();
    return null;
  }
  // Les nouveautés complètent la version sans la conditionner : en cas d'erreur, la version reste
  // annoncée (et installable) avec ses notes GitHub, et l'erreur est journalisée.
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    console.error(`Nouveautés de ${tag} illisibles : GitHub ${res.status} ${detail.slice(0, 200)}`);
    return null;
  }
  try {
    return await res.json();
  } catch (error) {
    console.error(`Nouveautés de ${tag} illisibles : ${error instanceof Error ? error.message : String(error)}`);
    return null;
  }
}

/** Dernière version gardée aussi dans le KV : le cache en mémoire se perd à chaque nouvelle instance du Worker. */
const LATEST_KV_KEY = 'cache:latest-release';

async function latestRelease(env: Env): Promise<LatestRelease> {
  if (latestCache && Date.now() - latestCache.at < CACHE_MS) return latestCache.value;

  const kv = env.DOMAIN_CLAIMS;
  const stored = kv ? await kv.get<{ value: LatestRelease; at: number }>(LATEST_KV_KEY, 'json') : null;
  if (stored && Date.now() - stored.at < CACHE_MS) {
    latestCache = stored;
    return stored.value;
  }

  const release = (await (await github(env, '/releases/latest')).json()) as {
    tag_name: string;
    name: string | null;
    body: string | null;
    published_at: string;
    html_url: string;
  };
  const value: LatestRelease = {
    version: release.tag_name.replace(/^v/, ''),
    name: release.name ?? release.tag_name,
    notes: cleanNotes(release.body ?? ''),
    publishedAt: release.published_at,
    url: release.html_url,
    highlights: await releaseHighlights(env, release.tag_name)
  };
  latestCache = { value, at: Date.now() };
  if (kv) await kv.put(LATEST_KV_KEY, JSON.stringify(latestCache), { expirationTtl: CACHE_MS / 1000 });
  return value;
}

async function fleetSites(env: Env): Promise<Map<string, FleetEntry>> {
  if (fleetCache && Date.now() - fleetCache.at < CACHE_MS) return fleetCache.value;

  const res = await github(env, '/contents/instances/fleet.json?ref=main', {
    headers: { accept: 'application/vnd.github.raw+json' }
  });
  const fleet = (await res.json()) as { sites: Array<{ slug: string; domains?: string[]; split?: boolean }> };
  const value = new Map(fleet.sites.map((site) => [site.slug, { domains: site.domains ?? [], split: site.split === true }]));
  fleetCache = { value, at: Date.now() };
  return value;
}

async function requireFleetSite(env: Env, site: unknown): Promise<string> {
  // `-web` et `-pages` désignent les Workers d'un site découpé, jamais un site (voir new-site.mjs).
  if (typeof site !== 'string' || !SLUG_RE.test(site) || /-(?:web|pages)$/.test(site)) throw new HttpError(400, 'Site invalide.');
  if (!(await fleetSites(env)).has(site)) throw new HttpError(404, `Site inconnu de la flotte : ${site}.`);
  return site;
}

async function domainRequest(env: Env, action: keyof typeof DOMAIN_ACTIONS, request: Request): Promise<Response> {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const site = await requireFleetSite(env, body.site);
  const fleet: FleetLookup = async (slug) => {
    const entry = (await fleetSites(env)).get(slug);
    if (!entry) throw new HttpError(404, `Site inconnu de la flotte : ${slug}.`);
    return entry;
  };
  return Response.json(await DOMAIN_ACTIONS[action](env, site, body, fleet));
}

/** Le titre des exécutions ciblées reprend les sites demandés (voir run-name de fleet.yml). */
function targetsSite(run: GitHubRun, site: string): boolean {
  const match = /^Mise à jour (.+?) →/.exec(run.display_title);
  return Boolean(match && match[1].split(',').map((s) => s.trim()).includes(site));
}

async function siteRuns(env: Env, site: string): Promise<UpdateRun[]> {
  const { workflow_runs: runs } = (await (
    await github(env, `/actions/workflows/${env.FLEET_WORKFLOW}/runs?per_page=10`)
  ).json()) as { workflow_runs: GitHubRun[] };

  // Les jobs des exécutions sont lus en même temps : l'un après l'autre, la page Extensions attendait plusieurs secondes.
  const jobsByRun = await Promise.all(
    runs.map(async (run) => {
      const { jobs } = (await (await github(env, `/actions/runs/${run.id}/jobs?per_page=50`)).json()) as {
        jobs: GitHubJob[];
      };
      return jobs;
    })
  );

  const result: UpdateRun[] = [];
  for (const [index, run] of runs.entries()) {
    const job = jobsByRun[index].find((j) => j.name === `Déployer ${site}`);
    if (job) {
      result.push({
        id: run.id,
        status: job.status as UpdateRun['status'],
        conclusion: job.conclusion as UpdateRun['conclusion'],
        createdAt: job.started_at ?? run.created_at,
        url: run.html_url
      });
    } else if (targetsSite(run, site)) {
      // Exécution demandée pour ce site, pas encore arrivée à l'étape de déploiement.
      result.push({
        id: run.id,
        status: run.status as UpdateRun['status'],
        conclusion: run.conclusion === 'success' ? 'skipped' : (run.conclusion as UpdateRun['conclusion']),
        createdAt: run.created_at,
        url: run.html_url
      });
    }
  }
  return result.slice(0, 5);
}

async function requestUpdate(env: Env, body: { site?: unknown; version?: unknown }): Promise<Response> {
  const site = await requireFleetSite(env, body.site);
  const latest = await latestRelease(env);

  // Seule la dernière version publiée peut être installée à la demande.
  if (body.version !== latest.version) {
    throw new HttpError(409, `Version demandée ${String(body.version)} ≠ dernière version ${latest.version}.`);
  }
  if ((await siteRuns(env, site)).some((run) => run.status !== 'completed')) {
    throw new HttpError(409, 'Une mise à jour de ce site est déjà en cours.');
  }

  await github(env, `/actions/workflows/${env.FLEET_WORKFLOW}/dispatches`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ ref: 'main', inputs: { sites: site, version: `v${latest.version}` } })
  });
  return Response.json({ site, version: latest.version, requestedAt: new Date().toISOString() }, { status: 202 });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    try {
      if (request.method === 'GET' && url.pathname === '/latest') {
        return Response.json(await latestRelease(env));
      }
      if (request.method === 'GET' && url.pathname === '/catalog') {
        return Response.json({ extensions: CATALOG });
      }
      if (request.method === 'GET' && url.pathname === '/runs') {
        const site = await requireFleetSite(env, url.searchParams.get('site'));
        return Response.json({ runs: await siteRuns(env, site) });
      }
      if (request.method === 'GET' && url.pathname === '/domains/capabilities') {
        return Response.json(capabilities(env));
      }
      const action = /^\/domains\/([a-z]+)$/.exec(url.pathname)?.[1];
      if (request.method === 'POST' && action && Object.hasOwn(DOMAIN_ACTIONS, action)) {
        return await domainRequest(env, action as keyof typeof DOMAIN_ACTIONS, request);
      }
      if (request.method === 'POST' && url.pathname === '/update') {
        const body = (await request.json().catch(() => ({}))) as { site?: unknown; version?: unknown };
        return await requestUpdate(env, body);
      }
      return Response.json({ error: 'Route inconnue.' }, { status: 404 });
    } catch (error) {
      const status = error instanceof HttpError ? error.status : 500;
      const message = error instanceof Error ? error.message : String(error);
      return Response.json({ error: message }, { status });
    }
  }
} satisfies ExportedHandler<Env>;
