/**
 * LIGHTFRAME - Vitesse : formats partagés par les écrans de détail (poids, durées, noms de fichier).
 */
import { m } from '#lib/paraglide/messages.js';
import { getLocale } from '#lib/i18n.js';

const integer = () => new Intl.NumberFormat(getLocale());
const oneDecimal = () => new Intl.NumberFormat(getLocale(), { minimumFractionDigits: 1, maximumFractionDigits: 1 });

export function formatBytes(bytes: number): string {
	if (bytes >= 1024 * 1024) return m.speed_mib({ value: oneDecimal().format(bytes / (1024 * 1024)) });
	const kib = bytes / 1024;
	return m.speed_kib({ value: kib > 0 && kib < 10 ? oneDecimal().format(kib) : integer().format(Math.round(kib)) });
}

export function formatMs(ms: number): string {
	return ms >= 1000 ? `${oneDecimal().format(ms / 1000)} s` : `${integer().format(ms)} ms`;
}

/** Dernier segment de l'adresse, ou le domaine pour la page elle-même. */
export function fileName(url: string): string {
	if (!URL.canParse(url)) return url;
	const parsed = new URL(url);
	const last = parsed.pathname.split('/').filter(Boolean).at(-1);
	if (!last) return parsed.hostname;
	try {
		return decodeURIComponent(last);
	} catch {
		return last;
	}
}

export function level(score: number | null): 'good' | 'average' | 'poor' | 'none' {
	if (score === null) return 'none';
	return score >= 90 ? 'good' : score >= 50 ? 'average' : 'poor';
}
