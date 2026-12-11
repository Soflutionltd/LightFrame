/**
 * LIGHTFRAME — Helpers partagés pour l'indicateur et la fenêtre de mise à jour manuelle.
 */

import { archiveName, archiveUrl } from '#lib/release/manifest.js';
import type { LocalizedReleaseNotes } from '#lib/release-notes/index.js';
import type { UpdateKind } from '#lib/utils/semver.js';

export type AdminUpdateMode = 'fleet' | 'self' | 'manual';

export interface AdminUpdateSelfConfig {
	source: 'env' | 'stored' | 'none';
	hasEnvAccountId: boolean;
	hasEnvWorkerName: boolean;
	accountId: string;
	workerName: string;
}

export interface AdminUpdateRun {
	id: number;
	status: 'queued' | 'in_progress' | 'completed';
	conclusion: 'success' | 'failure' | 'cancelled' | 'skipped' | null;
	createdAt: string;
	url: string;
	detail?: string;
}

export interface AdminUpdateLatest {
	version: string;
	name: string;
	notes: string;
	publishedAt: string;
	url: string;
	archiveName: string;
	archiveUrl: string;
}

export interface AdminUpdateSummary {
	installed: string;
	latest: AdminUpdateLatest | null;
	latestNotes: LocalizedReleaseNotes | null;
	kind: UpdateKind | null;
	mode: AdminUpdateMode;
	autoUpdate: boolean;
	canUpdate: boolean;
	writable: boolean;
	selfUpdateConfig: AdminUpdateSelfConfig | null;
	activeRun: AdminUpdateRun | null;
}

/** Construit la commande locale prête à copier pour mettre à jour une instance sans jeton Cloudflare. */
export function buildManualUpdateCommand(version: string): string {
	const file = archiveName(version);
	const folder = file.replace(/\.zip$/, '');
	return `unzip ${file} -d ${folder} && cp wrangler.toml ${folder}/ && cd ${folder} && node install.mjs`;
}

/** Construit les métadonnées de téléchargement officiel à partir d'un numéro de version valide. */
export function buildReleaseArchiveLinks(version: string): { archiveName: string; archiveUrl: string } {
	return {
		archiveName: archiveName(version),
		archiveUrl: archiveUrl(version)
	};
}

/** Vrai quand une mise à jour est disponible (ou déjà en cours) pour un administrateur autorisé. */
export function hasAvailableAdminUpdate(summary: AdminUpdateSummary | null | undefined): boolean {
	if (!summary || !summary.canUpdate) return false;
	return Boolean((summary.latest && summary.kind) || summary.activeRun);
}

/** Vrai quand l'alerte demande explicitement une intervention manuelle (pas de jeton, auto-update coupé ou version majeure). */
export function needsManualUpdateAttention(summary: AdminUpdateSummary | null | undefined): boolean {
	if (!hasAvailableAdminUpdate(summary) || !summary) return false;
	if (summary.mode === 'manual') return true;
	if (!summary.autoUpdate) return true;
	return summary.kind === 'major';
}
