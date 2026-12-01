import { afterEach, describe, expect, it, vi } from 'vitest';
import { zoneApex } from './domain-dns';

type Answer = { name: string; type: number; data: string };

/** DNS public simulé : réponses par nom interrogé, comme les rend cloudflare-dns.com. */
function fakeDns(answers: Record<string, Answer[]>) {
	const asked: string[] = [];
	vi.stubGlobal('fetch', async (url: string) => {
		const name = new URL(url).searchParams.get('name') ?? '';
		asked.push(name);
		return Response.json({ Answer: answers[name] ?? [] });
	});
	return asked;
}

afterEach(() => vi.unstubAllGlobals());

describe('racine d’un domaine', () => {
	it('remonte du nom saisi jusqu’au premier nom qui a ses serveurs de noms', async () => {
		const asked = fakeDns({ 'exemple.fr': [{ name: 'exemple.fr.', type: 2, data: 'NS2.OVH.NET.' }, { name: 'exemple.fr.', type: 2, data: 'dns1.ovh.net.' }] });
		expect(await zoneApex('www.exemple.fr')).toEqual({ apex: 'exemple.fr', nameServers: ['dns1.ovh.net', 'ns2.ovh.net'] });
		expect(asked).toEqual(['www.exemple.fr', 'exemple.fr']);
	});

	it('ignore les serveurs de la cible d’un CNAME suivi par le résolveur', async () => {
		fakeDns({
			'www.exemple.fr': [
				{ name: 'www.exemple.fr.', type: 5, data: 'ailleurs.test.' },
				{ name: 'ailleurs.test.', type: 2, data: 'ns.ailleurs.test.' }
			],
			'exemple.fr': [{ name: 'exemple.fr.', type: 2, data: 'ns1.gandi.net.' }]
		});
		expect((await zoneApex('www.exemple.fr')).apex).toBe('exemple.fr');
	});

	it('refuse un domaine sans serveurs de noms', async () => {
		fakeDns({});
		await expect(zoneApex('inexistant.test')).rejects.toThrow();
	});
});
