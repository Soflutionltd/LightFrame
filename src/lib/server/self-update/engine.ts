/**
 * LIGHTFRAME — Mise à jour d'une instance auto-hébergée par elle-même.
 *
 * Étapes : manifeste signé → archive (taille et empreinte SHA-256 vérifiées) → migrations D1 →
 * envoi des fichiers statiques et de la version → déploiement → contrôle → retour à la version
 * précédente si la nouvelle répond en erreur. Comme dans la flotte, une migration n'est jamais
 * défaite : elles restent additives hors version majeure (scripts/fleet/check-migrations.mjs).
 *
 * Ce module ne connaît ni la base ni les traductions : l'appelant fournit ce dont il a besoin
 * (`SelfUpdateDeps`) et traduit les `SelfUpdateError`.
 */

import { MANIFEST_URL, ManifestError, sha256Hex, verifyManifest, type ReleaseManifest } from '#lib/release/manifest.js';
import { updateKind } from '#lib/utils/semver.js';
import {
	activeVersionId,
	deployVersion,
	queryDatabase,
	uploadAssets,
	uploadVersion,
	workerBindings,
	CloudflareApiError,
	type CloudflareTarget,
	type Fetcher,
	type ReleaseAsset
} from './cloudflare.js';
import { ZipArchive } from './zip.js';

/**
 * Migrations de Durable Objects que cette version déclare (wrangler.toml, `[[migrations]]`).
 * Une version qui en ajoute ne s'installe pas par l'API des versions : elle demande une
 * réinstallation avec le script de l'archive.
 */
export const DURABLE_OBJECT_TAGS = ['v1-page-rooms'];

export type SelfUpdateErrorCode =
	| 'manifest_unreachable'
	| 'manifest_signature'
	| 'manifest_format'
	| 'up_to_date'
	| 'download'
	| 'checksum'
	| 'archive'
	| 'reinstall'
	| 'database'
	| 'cloudflare'
	| 'rolled_back';

export class SelfUpdateError extends Error {
	constructor(
		readonly code: SelfUpdateErrorCode,
		readonly detail = ''
	) {
		super(detail ? `${code} : ${detail}` : code);
		this.name = 'SelfUpdateError';
	}
}

/** Contenu de `release.json`, écrit par scripts/release/pack.mjs. */
interface ReleaseDescription {
	product: string;
	version: string;
	worker: { main: string; compatibilityDate: string; compatibilityFlags: string[] };
	durableObjectTags: string[];
	migrations: string[];
	assetsConfig: Record<string, string>;
	assets: ReleaseAsset[];
}

export interface SelfUpdateDeps {
	target: CloudflareTarget;
	installed: string;
	/** Migrations déjà appliquées (table `d1_migrations`, tenue aussi par Wrangler). */
	appliedMigrations: () => Promise<string[]>;
	/** Adresse publique de l'instance, pour le contrôle après déploiement ; `null` si inconnue. */
	origin: string | null;
	fetcher: Fetcher;
	/** Attente entre deux contrôles, remplacée dans les tests. */
	sleep: (ms: number) => Promise<void>;
}

export type SelfUpdateOutcome =
	/** La nouvelle version répond. */
	| 'confirmed'
	/** Déployée, mais non vue depuis cette instance : sa première tâche planifiée confirmera. */
	| 'deployed';

const HEALTH_ATTEMPTS = 6;
const HEALTH_WAIT_MS = 5_000;

/** Lit et vérifie le manifeste « dernière version » de la distribution publique. */
export async function fetchManifest(fetcher: Fetcher): Promise<ReleaseManifest> {
	let text: string;
	try {
		const response = await fetcher(MANIFEST_URL, { headers: { 'cache-control': 'no-cache' } });
		if (!response.ok) throw new Error(`réponse ${response.status}`);
		text = await response.text();
	} catch (error) {
		throw new SelfUpdateError('manifest_unreachable', error instanceof Error ? error.message : String(error));
	}
	try {
		return await verifyManifest(text);
	} catch (error) {
		if (error instanceof ManifestError) {
			throw new SelfUpdateError(error.code === 'signature' ? 'manifest_signature' : 'manifest_format', error.message);
		}
		throw error;
	}
}

async function downloadArchive(manifest: ReleaseManifest, fetcher: Fetcher): Promise<ZipArchive> {
	let buffer: ArrayBuffer;
	try {
		const response = await fetcher(manifest.archive.url);
		if (!response.ok) throw new Error(`réponse ${response.status}`);
		buffer = await response.arrayBuffer();
	} catch (error) {
		throw new SelfUpdateError('download', error instanceof Error ? error.message : String(error));
	}
	if (buffer.byteLength !== manifest.archive.size || (await sha256Hex(buffer)) !== manifest.archive.sha256) {
		throw new SelfUpdateError('checksum');
	}
	try {
		return new ZipArchive(buffer);
	} catch (error) {
		throw new SelfUpdateError('archive', error instanceof Error ? error.message : String(error));
	}
}

async function readRelease(archive: ZipArchive, manifest: ReleaseManifest): Promise<ReleaseDescription> {
	let release: ReleaseDescription;
	try {
		release = JSON.parse(await archive.text('release.json')) as ReleaseDescription;
	} catch (error) {
		throw new SelfUpdateError('archive', error instanceof Error ? error.message : String(error));
	}
	if (release.product !== 'lightframe' || release.version !== manifest.version || !archive.has(release.worker.main)) {
		throw new SelfUpdateError('archive', 'release.json ne décrit pas la version annoncée');
	}
	if (release.durableObjectTags.join(',') !== DURABLE_OBJECT_TAGS.join(',')) throw new SelfUpdateError('reinstall');
	return release;
}

/** Ce que répond l'instance après le déploiement : la nouvelle version, une erreur serveur, ou autre chose. */
async function probe(origin: string, expected: string, fetcher: Fetcher): Promise<'ok' | 'error' | 'unknown'> {
	try {
		const response = await fetcher(`${origin}/api/lightframe/status`, { headers: { 'cache-control': 'no-cache' } });
		if (response.status >= 500) return 'error';
		if (!response.ok) return 'unknown';
		const body = (await response.json()) as { version?: unknown };
		return body.version === expected ? 'ok' : 'unknown';
	} catch {
		// Une instance ne joint pas toujours sa propre adresse (workers.dev du même compte).
		return 'unknown';
	}
}

/**
 * Installe la dernière version publiée. Lève `SelfUpdateError` : `up_to_date` s'il n'y a rien à
 * installer, `rolled_back` si la nouvelle version répondait en erreur et a été retirée.
 */
export async function installLatest(deps: SelfUpdateDeps, manifest: ReleaseManifest): Promise<SelfUpdateOutcome> {
	const { target, fetcher } = deps;
	if (!updateKind(deps.installed, manifest.version)) throw new SelfUpdateError('up_to_date');

	const archive = await downloadArchive(manifest, fetcher);
	const release = await readRelease(archive, manifest);
	const message = `LightFrame v${release.version}`;

	try {
		const bindings = await workerBindings(target, fetcher);
		const database = bindings.find((binding) => binding.name === 'AUTH_DB' && binding.type === 'd1');
		const applied = new Set(await deps.appliedMigrations());
		const pending = release.migrations.filter((name) => !applied.has(name));
		if (pending.length > 0 && !database?.id) throw new SelfUpdateError('database', 'liaison AUTH_DB introuvable sur le Worker');
		for (const name of pending) {
			const sql = await archive.text(`migrations/${name}`);
			// La migration et sa trace partent ensemble, comme avec `wrangler d1 migrations apply`.
			await queryDatabase(target, database!.id!, `${sql}\nINSERT INTO d1_migrations (name) VALUES ('${name.replace(/'/g, "''")}');`, fetcher);
		}

		const previous = await activeVersionId(target, fetcher);
		const assetsJwt = await uploadAssets(target, release.assets, (path) => archive.read(`assets${path}`), fetcher);
		const versionId = await uploadVersion(
			target,
			{
				code: await archive.read(release.worker.main),
				compatibilityDate: release.worker.compatibilityDate,
				compatibilityFlags: release.worker.compatibilityFlags,
				bindings,
				assetsJwt,
				assetsConfig: release.assetsConfig,
				message
			},
			fetcher
		);
		await deployVersion(target, versionId, message, fetcher);

		if (!deps.origin) return 'deployed';
		let errors = 0;
		for (let attempt = 1; attempt <= HEALTH_ATTEMPTS; attempt += 1) {
			await deps.sleep(HEALTH_WAIT_MS);
			const state = await probe(deps.origin, release.version, fetcher);
			if (state === 'ok') return 'confirmed';
			errors = state === 'error' ? errors + 1 : 0;
		}
		// Trois erreurs serveur d'affilée en fin de contrôle : la version est retirée.
		if (errors >= 3 && previous) {
			await deployVersion(target, previous, `Retour automatique : ${message} répondait en erreur`, fetcher);
			throw new SelfUpdateError('rolled_back');
		}
		return 'deployed';
	} catch (error) {
		if (error instanceof CloudflareApiError) throw new SelfUpdateError('cloudflare', error.message);
		throw error;
	}
}
