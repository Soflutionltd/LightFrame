/**
 * LIGHTFRAME — Liste blanche stricte d'URLs autorisées pour le bloc `Embed`.
 * Autorise uniquement HTTPS sur des services d'intégration connus (cartes, agendas,
 * formulaires externes, vidéos, audio, présentations) pour écarter toute iframe arbitraire.
 */

const ALLOWED_EMBED_HOSTS: readonly RegExp[] = [
	/^(www\.)?google\.[a-z.]+$/i,
	/^maps\.google\.[a-z.]+$/i,
	/^(www\.)?openstreetmap\.org$/i,
	/^(www\.)?youtube(-nocookie)?\.com$/i,
	/^player\.vimeo\.com$/i,
	/^calendly\.com$/i,
	/^(app\.)?cal\.com$/i,
	/^tally\.so$/i,
	/^[a-z0-9-]+\.typeform\.com$/i,
	/^open\.spotify\.com$/i,
	/^w\.soundcloud\.com$/i,
	/^www\.figma\.com$/i,
	/^airtable\.com$/i,
	/^docs\.google\.com$/i
];

export function sanitizeEmbedUrl(raw: unknown): string {
	if (typeof raw !== 'string') return '';
	const trimmed = raw.trim();
	if (!trimmed) return '';
	try {
		const parsed = new URL(trimmed);
		if (parsed.protocol !== 'https:') return '';
		const host = parsed.hostname.toLowerCase();
		if (!ALLOWED_EMBED_HOSTS.some((re) => re.test(host))) return '';
		return parsed.href;
	} catch {
		return '';
	}
}
