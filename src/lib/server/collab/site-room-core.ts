/**
 * LIGHTFRAME — Salle d'un site : qui a l'administration ouverte, sur quel écran, quels assistants
 * IA viennent d'agir, et les messages courts entre membres.
 *
 * Rien n'est gardé en mémoire d'un réveil à l'autre : chaque connexion porte son état (qui, où),
 * les messages et l'activité des assistants sont relus en base. La salle peut donc dormir entre
 * deux messages sans rien perdre, et sans être facturée pendant ce temps.
 *
 * Ce fichier ne connaît ni Cloudflare ni la base : voir `site-room.ts`.
 */

import { z } from "zod";
import {
  CLOSE_FLOODED,
  CLOSE_FORBIDDEN,
  CLOSE_UNAUTHORIZED,
  peerColor,
} from "#lib/collab/protocol.js";
import {
  MAX_LABEL,
  MAX_MENTIONS,
  MAX_MESSAGE_BODY,
  MAX_PATH,
  isJoinablePath,
  normalizeBody,
  type AssistantPresence,
  type PresencePerson,
  type SiteClientMessage,
  type SiteMessage,
  type SiteServerMessage,
} from "#lib/collab/site-protocol.js";
import { roleAtLeast, type SiteRole } from "#lib/utils/site-roles.js";

/** Onglets ouverts sur un même site. */
export const MAX_SITE_PEERS = 64;
/** Le rôle de chaque personne est relu en base au plus toutes les minutes. */
const ROLE_CHECK_MS = 60_000;
/** Débit de chaque compte, tous messages confondus : au-delà, la connexion est fermée. */
export const SITE_RATE_PER_S = 4;
export const SITE_RATE_BURST = 40;
/** Débit des messages écrits : au-delà, le message est refusé sans fermer la connexion. */
export const SAY_RATE_PER_S = 1 / 3;
export const SAY_RATE_BURST = 6;
const MAX_RAW_CHARS = 4_000;

/** Ce que la salle garde sur chaque connexion (survit à la mise en sommeil). */
export interface SiteSocketState {
  siteId: string;
  clientId: string;
  userId: string;
  name: string;
  path: string;
  label: string;
  idle: boolean;
  /** Fin de la session du compte, en millisecondes. */
  sessionExpiresAt: number;
  roleCheckedAt: number;
}

export interface SiteRoomSocket {
  send(text: string): void;
  close(code: number, reason: string): void;
  getState(): SiteSocketState | null;
  setState(state: SiteSocketState): void;
}

export interface SiteRoomStore {
  roleOf(siteId: string, userId: string): Promise<SiteRole | null>;
  /** Derniers messages, du plus ancien au plus récent. */
  messages(siteId: string): Promise<SiteMessage[]>;
  saveMessage(siteId: string, message: SiteMessage): Promise<void>;
  /** Assistants qui viennent d'agir sur le site. */
  assistants(siteId: string): Promise<AssistantPresence[]>;
}

export interface SiteRoomClock {
  now(): number;
  newId(): string;
}

const clientMessageSchema = (siteId: string) =>
  z.discriminatedUnion("type", [
    z.object({
      type: z.literal("where"),
      path: z
        .string()
        .max(MAX_PATH)
        .refine((path) => isJoinablePath(path, siteId)),
      label: z.string().max(MAX_LABEL),
      idle: z.boolean(),
    }),
    z.object({
      type: z.literal("say"),
      body: z.string().max(MAX_MESSAGE_BODY * 2),
      mentions: z.array(z.string().min(1).max(200)).max(MAX_MENTIONS),
    }),
  ]);

export function parseSiteClientMessage(
  raw: string,
  siteId: string,
): SiteClientMessage | null {
  if (raw.length > MAX_RAW_CHARS) return null;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  const parsed = clientMessageSchema(siteId).safeParse(value);
  return parsed.success ? parsed.data : null;
}

export function personOf(state: SiteSocketState): PresencePerson {
  return {
    clientId: state.clientId,
    userId: state.userId,
    name: state.name,
    color: peerColor(state.userId),
    path: state.path,
    label: state.label,
    idle: state.idle,
  };
}

type Bucket = { tokens: number; at: number };

export class SiteRoomCore {
  /** Réserves de débit par compte ; perdues au sommeil, ce qui ne fait que les remplir. */
  private rates = new Map<string, Bucket>();
  private sayRates = new Map<string, Bucket>();
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly siteId: string,
    private readonly store: SiteRoomStore,
    private readonly sockets: () => SiteRoomSocket[],
    private readonly clock: SiteRoomClock,
  ) {}

  private serial<T>(task: () => Promise<T>): Promise<T> {
    const run = this.queue.then(task, task);
    this.queue = run.catch(() => undefined);
    return run;
  }

  private people(): PresencePerson[] {
    return this.sockets()
      .map((socket) => socket.getState())
      .filter((state): state is SiteSocketState => state !== null)
      .map(personOf);
  }

  /** Instantané en lecture seule des personnes connectées à la salle (utilisé par le serveur MCP). */
  snapshotPeople(): PresencePerson[] {
    return this.people();
  }

  private broadcast(message: SiteServerMessage, except?: SiteRoomSocket): void {
    const text = JSON.stringify(message);
    const now = this.clock.now();
    for (const socket of this.sockets()) {
      const state = socket.getState();
      if (socket === except || !state) continue;
      if (now >= state.sessionExpiresAt) {
        socket.close(CLOSE_UNAUTHORIZED, "session expired");
        continue;
      }
      try {
        socket.send(text);
      } catch {
        // Connexion déjà fermée : sa fermeture est traitée par `leave`.
      }
    }
  }

  private take(
    buckets: Map<string, Bucket>,
    userId: string,
    perSecond: number,
    burst: number,
  ): boolean {
    const known = buckets.get(userId);
    const now = Math.max(this.clock.now(), known?.at ?? 0);
    const tokens = Math.min(
      burst,
      (known?.tokens ?? burst) +
        (Math.max(0, now - (known?.at ?? now)) / 1000) * perSecond,
    );
    const allowed = tokens >= 1;
    buckets.set(userId, { tokens: allowed ? tokens - 1 : tokens, at: now });
    return allowed;
  }

  /** Le compte a-t-il encore sa session et un rôle sur le site ? Sinon sa connexion est fermée. */
  private async stillAllowed(
    socket: SiteRoomSocket,
    state: SiteSocketState,
  ): Promise<boolean> {
    const now = this.clock.now();
    if (now >= state.sessionExpiresAt) {
      socket.close(CLOSE_UNAUTHORIZED, "session expired");
      return false;
    }
    if (now - state.roleCheckedAt < ROLE_CHECK_MS) return true;
    const role = await this.store.roleOf(this.siteId, state.userId);
    if (!role || !roleAtLeast(role, "author")) {
      socket.close(CLOSE_FORBIDDEN, "role removed");
      return false;
    }
    socket.setState({ ...state, roleCheckedAt: now });
    return true;
  }

  isFull(): boolean {
    return this.people().length >= MAX_SITE_PEERS;
  }

  /** Accueille une connexion déjà acceptée et authentifiée. */
  join(
    socket: SiteRoomSocket,
    who: Omit<SiteSocketState, "siteId" | "roleCheckedAt">,
  ): Promise<void> {
    return this.serial(async () => {
      const state: SiteSocketState = {
        ...who,
        siteId: this.siteId,
        roleCheckedAt: this.clock.now(),
      };
      socket.setState(state);
      const [messages, assistants] = await Promise.all([
        this.store.messages(this.siteId),
        this.store.assistants(this.siteId),
      ]);
      const init: SiteServerMessage = {
        type: "init",
        you: personOf(state),
        people: this.people(),
        assistants,
        messages,
      };
      socket.send(JSON.stringify(init));
      this.broadcast({ type: "people", people: this.people() }, socket);
    });
  }

  leave(): Promise<void> {
    return this.serial(async () => {
      this.broadcast({ type: "people", people: this.people() });
    });
  }

  receive(socket: SiteRoomSocket, raw: string): Promise<void> {
    return this.serial(async () => {
      const state = socket.getState();
      if (!state) return;
      if (
        !this.take(this.rates, state.userId, SITE_RATE_PER_S, SITE_RATE_BURST)
      ) {
        socket.close(CLOSE_FLOODED, "too many messages");
        return;
      }
      const message = parseSiteClientMessage(raw, this.siteId);
      if (!message) {
        socket.send(
          JSON.stringify({
            type: "rejected",
            reason: "invalid",
          } satisfies SiteServerMessage),
        );
        return;
      }
      if (!(await this.stillAllowed(socket, state))) return;
      const current = socket.getState() ?? state;

      if (message.type === "where") {
        socket.setState({
          ...current,
          path: message.path,
          label: message.label.trim(),
          idle: message.idle,
        });
        this.broadcast({ type: "people", people: this.people() });
        return;
      }

      const body = normalizeBody(message.body);
      if (!body || body.length > MAX_MESSAGE_BODY) {
        socket.send(
          JSON.stringify({
            type: "rejected",
            reason: "invalid",
          } satisfies SiteServerMessage),
        );
        return;
      }
      if (
        !this.take(this.sayRates, state.userId, SAY_RATE_PER_S, SAY_RATE_BURST)
      ) {
        socket.send(
          JSON.stringify({
            type: "rejected",
            reason: "rate",
          } satisfies SiteServerMessage),
        );
        return;
      }
      const said: SiteMessage = {
        id: this.clock.newId(),
        userId: current.userId,
        name: current.name,
        body,
        mentions: [...new Set(message.mentions)].filter(
          (userId) => userId !== current.userId,
        ),
        at: new Date(this.clock.now()).toISOString(),
      };
      await this.store.saveMessage(this.siteId, said);
      this.broadcast({ type: "said", message: said });
    });
  }

  /** Un assistant vient d'agir sur le site : la liste est relue et envoyée à tous. */
  refreshAssistants(): Promise<void> {
    return this.serial(async () => {
      if (this.people().length === 0) return;
      this.broadcast({
        type: "assistants",
        assistants: await this.store.assistants(this.siteId),
      });
    });
  }
}
