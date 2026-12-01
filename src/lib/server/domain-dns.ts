/**
 * LIGHTFRAME - Domaine du site : lecture du DNS public (DNS sur HTTPS), sans accès à la base.
 */
import { domainIssueText } from '#lib/domain-issues.js';
import { m } from '#lib/paraglide/messages.js';

/**
 * Racine d'un nom et ses serveurs de noms publics : le premier nom, du plus précis au plus large,
 * qui porte ses propres serveurs de noms. Seuls les enregistrements de ce nom comptent (un CNAME
 * suivi par le résolveur rendrait ceux de sa cible).
 */
export async function zoneApex(hostname: string): Promise<{ apex: string; nameServers: string[] }> {
	const labels = hostname.split('.');
	for (let start = 0; start <= labels.length - 2; start += 1) {
		const name = labels.slice(start).join('.');
		const res = await fetch(`https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(name)}&type=NS`, {
			headers: { accept: 'application/dns-json' }
		});
		if (!res.ok) throw new Error(domainIssueText({ code: 'dns_status', params: { status: res.status, name } }));
		const body = (await res.json()) as { Answer?: Array<{ name: string; type: number; data: string }> };
		const nameServers = (body.Answer ?? [])
			.filter((answer) => answer.type === 2 && answer.name.toLowerCase().replace(/\.$/, '') === name)
			.map((answer) => answer.data.toLowerCase().replace(/\.$/, ''))
			.sort();
		if (nameServers.length > 0) return { apex: name, nameServers };
	}
	throw new Error(m.domain_err_no_dns({ host: hostname }));
}
