/**
 * LIGHTFRAME — Présence dans l'administration d'un site : qui est là, où, et les messages courts
 * échangés entre membres. Messages entre un onglet de l'administration et la salle du site.
 *
 * Sans salle temps réel (instance sans Durable Object), les mêmes données passent par
 * l'API `/api/sites/:siteId/presence`, relue toutes les 30 secondes.
 */

/** Ce que fait un assistant, tel que l'affiche la présence : il lit, il modifie un brouillon, il publie. */
export type AssistantAction = "read" | "edit" | "publish";

/** Un onglet de l'administration ouvert sur le site. Un même compte dans deux onglets compte deux fois. */
export interface PresencePerson {
  clientId: string;
  userId: string;
  name: string;
  /** Rang dans la palette de présence (`PEER_PALETTE`), tiré du compte. */
  color: number;
  /** Adresse de l'écran ouvert, dans l'administration de ce site. */
  path: string;
  /** Titre de l'écran ouvert, tel qu'affiché dans l'onglet. */
  label: string;
  /** Onglet caché ou sans activité depuis quelques minutes. */
  idle: boolean;
}

/** Un assistant IA qui vient d'agir sur le site. */
export interface AssistantPresence {
  clientId: string;
  /** Compte qui a connecté l'assistant. */
  ownerId: string;
  ownerName: string;
  name: string;
  action: AssistantAction;
  pageId: string | null;
  pageTitle: string | null;
  at: string;
}

export interface SiteMessage {
  id: string;
  userId: string;
  name: string;
  body: string;
  /** Comptes mentionnés. */
  mentions: string[];
  at: string;
}

export interface SiteMemberRef {
  userId: string;
  name: string;
}

export type SiteClientMessage =
  | { type: "where"; path: string; label: string; idle: boolean }
  | { type: "say"; body: string; mentions: string[] };

export type SiteServerMessage =
  | {
      type: "init";
      you: PresencePerson;
      people: PresencePerson[];
      assistants: AssistantPresence[];
      messages: SiteMessage[];
    }
  | { type: "people"; people: PresencePerson[] }
  | { type: "assistants"; assistants: AssistantPresence[] }
  | { type: "said"; message: SiteMessage }
  /** Message refusé : trop de messages d'affilée, ou message illisible. */
  | { type: "rejected"; reason: "rate" | "invalid" };

export const MAX_MESSAGE_BODY = 500;
export const MAX_MENTIONS = 10;
export const MAX_PATH = 300;
export const MAX_LABEL = 120;
/** Messages affichés, et durée de conservation. */
export const MESSAGES_SHOWN = 50;
export const MESSAGE_KEEP_MS = 7 * 24 * 60 * 60 * 1000;
/** Un assistant reste affiché ce temps-là après sa dernière action. */
export const ASSISTANT_VISIBLE_MS = 2 * 60 * 1000;
/** Sans salle temps réel : rythme des signalements, et délai après lequel un onglet muet est oublié. */
export const FALLBACK_POLL_MS = 30_000;
export const FALLBACK_STALE_MS = 75_000;

/** Pages de connexion de l'administration mono-site : on n'y envoie personne. */
const ADMIN_AUTH_PREFIXES = [
  "/admin/login",
  "/admin/2fa-setup",
  "/admin/verify",
];
/** Chemins techniques, d'authentification ou d'autres sites : jamais annoncés ni rejoints. */
const FORBIDDEN_PUBLIC_PREFIXES = [
  "/app",
  "/sites",
  "/api",
  "/r2",
  "/_app",
  "/mcp",
  "/setup",
  "/updates",
  "/download",
  "/login",
  "/logout",
  "/signup",
  "/reset-password",
  "/forgot-password",
  "/verify",
  "/2fa-setup",
  "/invitation",
  "/super-admin",
  "/oauth",
  "/lf-preview",
  "/lf-design",
  "/lf-speed",
];
/** Paramètres d'adresse partagés avec les autres membres : ceux qui disent quel écran est ouvert. */
const SHARED_PARAMS = new Set([
  "page",
  "onglet",
  "lang",
  "status",
  "days",
  "dim",
  "all",
  "a",
  "b",
  "path",
  "target",
]);

const under = (path: string, prefix: string) =>
  path === prefix || path.startsWith(`${prefix}/`);

/**
 * Adresse que l'on peut annoncer et rejoindre : un écran de l'administration de CE site
 * (`/app/sites/<id>`, ou `/admin` y compris ses écrans reliés en mono-site), ou une page
 * publique du site sur le même hôte (hors routes d'authentification, déconnexion et API).
 */
export function isJoinablePath(path: string, siteId: string): boolean {
  if (
    path.length === 0 ||
    path.length > MAX_PATH ||
    !path.startsWith("/") ||
    path.startsWith("//") ||
    path.includes("\\") ||
    path.includes("#") ||
    // Caractères de contrôle et espaces exclus.
    /[\s\u0000-\u001f\u007f]/.test(path)
  ) {
    return false;
  }
  // L'écran est lu tel que le navigateur l'ouvrira : `..` et `%2e%2e` résolus.
  const target = new URL(path, "https://lightframe.invalid");
  if (target.origin !== "https://lightframe.invalid") return false;
  const screen = target.pathname;
  if (under(screen, `/app/sites/${siteId}`)) return true;
  if (under(screen, "/admin")) {
    return !ADMIN_AUTH_PREFIXES.some((prefix) => under(screen, prefix));
  }
  return !FORBIDDEN_PUBLIC_PREFIXES.some((prefix) => under(screen, prefix));
}

/**
 * Vrai si rejoindre cette adresse depuis l'administration LightFrame demande un chargement complet
 * du navigateur : écran relié servi par un autre Worker, ou page publique hors `/admin`.
 */
export function needsFullNavigation(
  path: string,
  siteId: string,
  linkedPaths: readonly string[] = [],
): boolean {
  const screen = new URL(path, "https://lightframe.invalid").pathname;
  if (linkedPaths.some((prefix) => prefix && under(screen, prefix))) return true;
  if (under(screen, `/app/sites/${siteId}`) || under(screen, "/admin")) return false;
  return true;
}

/** Adresse de l'écran ouvert, telle qu'elle est montrée aux autres : sans les paramètres qui ne disent pas l'écran (recherche, jetons). */
export function sharedPath(url: { pathname: string; searchParams: Iterable<[string, string]> }): string {
  const params = new URLSearchParams();
  for (const [key, value] of url.searchParams)
    if (SHARED_PARAMS.has(key)) params.append(key, value);
  const query = params.toString();
  return query ? `${url.pathname}?${query}` : url.pathname;
}

/** Texte du message ramené à une ligne propre : espaces repliés, bornes respectées. */
export function normalizeBody(body: string): string {
  return body.replace(/\s+/g, " ").trim();
}
