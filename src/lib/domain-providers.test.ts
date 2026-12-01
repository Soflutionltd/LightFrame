import { describe, expect, it } from 'vitest';
import { DOMAIN_PROVIDERS, detectProvider, localized, providerById } from './domain-providers';

describe('prestataires DNS', () => {
	it('reconnaît un prestataire à ses serveurs de noms', () => {
		expect(detectProvider(['dns111.ovh.net', 'ns111.ovh.net'])?.id).toBe('ovhcloud');
		expect(detectProvider(['ns-12-a.gandi.net', 'ns-34-b.gandi.net', 'ns-56-c.gandi.net'])?.id).toBe('gandi');
		expect(detectProvider(['ns05.domaincontrol.com', 'ns06.domaincontrol.com'])?.id).toBe('godaddy');
		expect(detectProvider(['ns1045.ui-dns.com', 'ns1102.ui-dns.de'])?.id).toBe('ionos');
		expect(detectProvider(['ada.ns.cloudflare.com', 'bob.ns.cloudflare.com'])?.id).toBe('cloudflare');
	});

	it('ne devine pas : serveurs mêlés, inconnus ou absents', () => {
		expect(detectProvider(['ns1.ovh.net', 'ns1.gandi.net'])).toBeNull();
		expect(detectProvider(['ns1.exemple-hebergeur.test'])).toBeNull();
		expect(detectProvider([])).toBeNull();
		// Un suffixe ne vaut que pour un nom entier : « fauxovh.net » n'est pas OVH.
		expect(detectProvider(['ns1.fauxovh.net'])).toBeNull();
	});

	it('donne le chemin et l’aide en français quand le prestataire les a, sinon en anglais', () => {
		const ovh = providerById('ovhcloud');
		expect(ovh).not.toBeNull();
		if (!ovh) return;
		expect(localized(ovh, 'dnsPath', 'fr', 'exemple.fr')).toContain('Portefeuille › exemple.fr › Zone DNS');
		expect(localized(ovh, 'dnsPath', 'de', 'exemple.fr')).toContain('Portfolio › exemple.fr › DNS zone');
		expect(localized(ovh, 'docs', 'fr', '')).toContain('/fr/');
		const godaddy = providerById('godaddy');
		if (!godaddy) throw new Error('GoDaddy absent');
		expect(localized(godaddy, 'redirectDocs', 'fr', '')).toBe(godaddy.redirectDocs);
	});

	it('n’a que des liens https vers l’aide officielle, et des identifiants uniques', () => {
		const ids = DOMAIN_PROVIDERS.map((provider) => provider.id);
		expect(new Set(ids).size).toBe(ids.length);
		for (const provider of DOMAIN_PROVIDERS) {
			for (const url of [provider.docs, provider.docsFr, provider.aliasDocs, provider.redirectDocs, provider.redirectDocsFr]) {
				if (url) expect(url, provider.id).toMatch(/^https:\/\//);
			}
			expect(provider.aliasAtRoot || provider.aliasType === null, provider.id).toBe(true);
		}
	});
});
