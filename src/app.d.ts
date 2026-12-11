/// <reference types="@cloudflare/workers-types" />
// See https://svelte.dev/docs/kit/types#app.d.ts
// for information about these interfaces
declare global {
	/** Version de LightFrame (package.json), injectée au build. */
	const __LF_VERSION__: string;
	/** Date et heure ISO UTC de compilation de ce build, injectées au build. */
	const __LF_BUILD_TIME__: string;
	/** Vrai dans la sortie « pages » (Worker public léger, `npm run build:pages`), injecté au build. */
	const __LF_PAGES_BUILD__: boolean;
	/** Adresse des fichiers du moteur Lingojet, publiés à part par le build (vite.config.ts). */
	const __LF_LINGOJET_BASE__: string;

	namespace App {
		// interface Error {}
		interface Locals {
			session?: unknown;
			user?: unknown;
			/** Identifiant de l'appareil mobile authentifié par jeton Bearer `lfm_...`. */
			mobileDeviceId?: string;
			/** Page servie en aperçu (brouillons) : autorisée dans le cadre de l'éditeur. */
			lfPreview?: boolean;
			/** Aperçu ouvert via un jeton signé (hors session admin) : autorisé dans un cadre MCP App. */
			lfPreviewToken?: boolean;
			/** Langue du site public servi (Réglages), reportée sur `<html lang>`. */
			siteLang?: string;
			/** Langue demandée par le préfixe de l'adresse publique (`/en/…`), absent pour la langue principale. */
			contentLang?: string;
			/** Adresse publique sans son préfixe de langue, requête comprise. */
			unprefixedPath?: string;
			/** Page publique à servir sans hydratation (voir `utils/static-render.ts`). */
			lfStatic?: boolean;
			/** Version du contenu lue avant le rendu d'une page publique (voir `server/public-cache.ts`). */
			lfPageGeneration?: number;
		}
		// interface PageData {}
		// interface PageState {}
	}

	/** Liaisons du Worker, lues via `import { env } from 'cloudflare:workers'`. Toutes optionnelles : elles varient selon l'instance. */
	namespace Cloudflare {
		interface Env {
			/** Base D1 dédiée au contenu (self-host). Repli sur AUTH_DB si absent. */
			CONTENT_DB?: D1Database;
			/** Base D1 Better Auth (sessions/users). */
			AUTH_DB?: D1Database;
			/** Bucket R2 pour les médias. */
			MEDIA_BUCKET?: R2Bucket;
			/** URL publique du bucket média (CDN). */
			MEDIA_PUBLIC_URL?: string;
			/** Binding Cloudflare Workers AI (génération par défaut, zéro config). */
			AI?: { run: (model: string, input: unknown) => Promise<unknown> };
			/** BYOK — clé OpenAI (prioritaire si définie). */
			OPENAI_API_KEY?: string;
			/** Modèle Workers AI à utiliser (override optionnel). */
			AI_MODEL?: string;
			/** Slug du site servi à la racine (instance self-host mono-site). */
			SITE_SLUG?: string;
			/** Active le mode site (sert le 1er site à la racine) sans fixer de slug. */
			SITE_MODE?: string;
			/** Nom de l'instance dans la flotte (= nom du Worker). */
			INSTANCE_SLUG?: string;
			/** Salles d'édition à plusieurs : un Durable Object par page ouverte. Absent : enregistrement classique. */
			PAGE_ROOMS?: DurableObjectNamespace;
			/** « 1 » : coupe l'édition à plusieurs et revient à l'enregistrement classique, sans retirer la liaison. */
			PAGE_ROOMS_DISABLED?: string;
			/** Navigateur côté Cloudflare : captures d'écran d'un brouillon pour les assistants IA. Absent : lien d'aperçu seul. */
			BROWSER?: BrowserRun;
			/** Service central de mise à jour (liaison Worker à Worker). */
			UPDATER?: Fetcher;
			/** Auto-hébergement : jeton Cloudflare de la personne (« Workers Scripts » et « D1 » en modification) pour les mises à jour depuis l'admin. */
			CF_UPDATE_TOKEN?: string;
			/** Compte Cloudflare qui héberge cette instance (inscrit par le script d'installation, ou dans [vars]). */
			CF_ACCOUNT_ID?: string;
			/**
			 * Jeton Cloudflare « Account Analytics : lecture » : la traduction par Workers AI s'arrête sur la
			 * consommation de tout le compte (offre gratuite partagée), et non sur celle de cette seule instance.
			 */
			CF_AI_USAGE_TOKEN?: string;
			/** Auto-hébergement : nom du Worker de cette instance (inscrit par le script d'installation). */
			WORKER_NAME?: string;
			/** Clé Google limitée à l'API PageSpeed Insights (onglet Vitesse). */
			PAGESPEED_API_KEY?: string;
			/** Jeton Cloudflare « Zone Analytics : lecture » limité au domaine du site (onglet Sécurité). */
			CF_SECURITY_TOKEN?: string;
			/** Identifiant de la zone Cloudflare du domaine du site. */
			CF_ZONE_ID?: string;
			/** Jeton Cloudflare « Purge du cache » de cette zone : active le cache des pages publiques. */
			CF_PURGE_TOKEN?: string;
			[key: string]: unknown;
		}
	}
}

export {};
