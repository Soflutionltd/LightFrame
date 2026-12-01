/**
 * LIGHTFRAME - Prestataires DNS reconnus, pour guider le client qui garde ses DNS (méthode CNAME).
 *
 * Reconnus par les serveurs de noms publics du domaine. Les chemins de menus reprennent les libellés
 * de l'interface de chaque prestataire (anglais, et français quand son interface diffère) ; les
 * liens mènent à son aide officielle. Relevé fait le 2026-11-18 sur la documentation de chacun.
 *
 * aliasAtRoot   : la racine peut pointer vers la cible (ALIAS, ANAME ou CNAME aplati).
 * redirectHttps : la redirection de la racine vers www répond aussi en https (null : non garanti).
 */

export interface DomainProvider {
	id: string;
	name: string;
	/** Suffixes des serveurs de noms par défaut du prestataire. */
	nameServers: readonly string[];
	aliasAtRoot: boolean;
	/** Nom du type d'enregistrement à la racine chez ce prestataire. */
	aliasType: string | null;
	dnsPath: string;
	dnsPathFr?: string;
	redirectPath: string;
	redirectPathFr?: string;
	redirectHttps: boolean | null;
	docs: string;
	docsFr?: string;
	aliasDocs?: string;
	redirectDocs: string;
	redirectDocsFr?: string;
}

export const DOMAIN_PROVIDERS: readonly DomainProvider[] = [
	{
		id: 'ovhcloud',
		name: 'OVHcloud',
		nameServers: ['ovh.net', 'ovh.ca', 'anycast.me'],
		aliasAtRoot: false,
		aliasType: null,
		dnsPath: 'Web Cloud › Domains & DNS › Portfolio › {domain} › DNS zone › Create a record › CNAME',
		dnsPathFr: 'Web Cloud › Domaines & DNS › Portefeuille › {domain} › Zone DNS › Créer un enregistrement › CNAME',
		redirectPath: 'Web Cloud › Domains & DNS › Portfolio › {domain} › Redirections › Add a redirection › A web address › Permanent (301)',
		redirectPathFr:
			'Web Cloud › Domaines & DNS › Portefeuille › {domain} › Redirections › Ajouter une redirection › Une adresse web › Changement définitif (301)',
		redirectHttps: false,
		docs: 'https://docs.ovhcloud.com/en/guides/web-cloud/domains/dns-zone-cname-record-creation',
		docsFr: 'https://docs.ovhcloud.com/fr/guides/web-cloud/domains/dns-zone-cname-record-creation',
		redirectDocs: 'https://docs.ovhcloud.com/en/guides/web-cloud/domains/redirect-domain-name',
		redirectDocsFr: 'https://docs.ovhcloud.com/fr/guides/web-cloud/domains/redirect-domain-name'
	},
	{
		id: 'gandi',
		name: 'Gandi',
		nameServers: ['gandi.net'],
		aliasAtRoot: true,
		aliasType: 'ALIAS',
		dnsPath: 'Domain › {domain} › DNS Records › Add',
		dnsPathFr: 'Nom de domaine › {domain} › Enregistrements DNS › Ajouter',
		redirectPath: '{domain} › Web Forwarding › Create › HTTPS › Permanent',
		redirectPathFr: '{domain} › Redirection Web › Créer › HTTPS › Permanente (301)',
		redirectHttps: true,
		docs: 'https://docs.gandi.net/en/domain_names/common_operations/dns_records.html',
		docsFr: 'https://docs.gandi.net/fr/noms_domaine/operations_courantes/enregistrements_dns.html',
		aliasDocs: 'https://docs.gandi.net/en/domain_names/faq/record_types/alias_record.html',
		redirectDocs: 'https://docs.gandi.net/en/domain_names/common_operations/web_forwarding.html',
		redirectDocsFr: 'https://docs.gandi.net/fr/noms_domaine/operations_courantes/redirection_web.html'
	},
	{
		id: 'godaddy',
		name: 'GoDaddy',
		nameServers: ['domaincontrol.com'],
		aliasAtRoot: false,
		aliasType: null,
		dnsPath: 'Domain Portfolio › {domain} › DNS › Add New Record › CNAME',
		dnsPathFr: 'Portefeuille de domaines › {domain} › DNS › Ajouter un nouvel enregistrement › CNAME',
		redirectPath: 'Domain Portfolio › {domain} › DNS › Forwarding › Add Forwarding › https:// › Permanent (301)',
		redirectHttps: true,
		docs: 'https://www.godaddy.com/help/add-a-cname-record-19236',
		redirectDocs: 'https://www.godaddy.com/help/forward-my-godaddy-domain-12123'
	},
	{
		id: 'ionos',
		name: 'IONOS',
		nameServers: ['ui-dns.com', 'ui-dns.de', 'ui-dns.org', 'ui-dns.biz'],
		aliasAtRoot: false,
		aliasType: null,
		dnsPath: 'Domains & SSL › {domain} › Actions › DNS › Add Record › CNAME',
		redirectPath: 'Domains & SSL › {domain} › Details › Adjust Destination › Domain Forwarding › Arbitrary URL › HTTP Redirect',
		redirectHttps: null,
		docs: 'https://www.ionos.com/help/domains/configuring-cname-records-for-subdomains/configuring-a-cname-record-for-a-subdomain/',
		redirectDocs: 'https://www.ionos.com/help/domains/forwarding-a-domain/forwarding-a-domain-to-a-different-domain/'
	},
	{
		id: 'hostinger',
		name: 'Hostinger',
		nameServers: ['dns-parking.com'],
		aliasAtRoot: true,
		aliasType: 'CNAME (ALIAS)',
		dnsPath: 'Domains › {domain} › DNS / Nameservers › CNAME',
		redirectPath: 'Websites › Manage › Redirects › Create',
		redirectHttps: null,
		docs: 'https://www.hostinger.com/support/4738777-how-to-manage-cname-records-at-hostinger/',
		aliasDocs: 'https://www.hostinger.com/support/10067986-how-to-manage-alias-records-at-hostinger/',
		redirectDocs: 'https://www.hostinger.com/support/1583406-how-to-set-up-a-redirect-on-hpanel'
	},
	{
		id: 'namecheap',
		name: 'Namecheap',
		nameServers: ['registrar-servers.com'],
		aliasAtRoot: true,
		aliasType: 'ALIAS',
		dnsPath: 'Domain List › Manage › Advanced DNS › Host Records › Add New Record › CNAME Record',
		redirectPath: 'Domain List › Manage › Advanced DNS › Add New Record › URL Redirect Record › Permanent (301)',
		redirectHttps: false,
		docs: 'https://www.namecheap.com/support/knowledgebase/article.aspx/9646/2237/how-to-create-a-cname-record-for-your-domain/',
		aliasDocs: 'https://www.namecheap.com/support/knowledgebase/article.aspx/10128/2237/how-to-create-an-alias-record/',
		redirectDocs: 'https://www.namecheap.com/support/knowledgebase/article.aspx/385/2237/how-to-set-up-a-url-redirect-for-a-domain/'
	},
	{
		id: 'o2switch',
		name: 'o2switch',
		nameServers: ['o2switch.net'],
		aliasAtRoot: false,
		aliasType: null,
		dnsPath: 'cPanel › Domains › Zone Editor › Manage › Add Record › CNAME',
		dnsPathFr: 'cPanel › Domaines › Éditeur de zone DNS › Gérer › Ajouter un enregistrement › CNAME',
		redirectPath: 'cPanel › Domains › Redirects › 301',
		redirectPathFr: 'cPanel › Domaines › Redirections › 301',
		redirectHttps: null,
		docs: 'https://faq.o2switch.fr/cpanel/domaines/editeur-zone-dns/',
		redirectDocs: 'https://faq.o2switch.fr/cpanel/domaines/redirection-domaine/'
	},
	{
		id: 'infomaniak',
		name: 'Infomaniak',
		nameServers: ['infomaniak.com'],
		aliasAtRoot: false,
		aliasType: null,
		dnsPath: 'Manager › Domains › {domain} › DNS Zone › Add › CNAME',
		dnsPathFr: 'Manager › Domaines › {domain} › Zone DNS › Ajouter › CNAME',
		redirectPath: 'Manager › Domains › {domain} › Web Redirections › Add a redirection › 301',
		redirectHttps: null,
		docs: 'https://www.infomaniak.com/en/support/faq/2033/manage-cname-dname-records',
		docsFr: 'https://www.infomaniak.com/fr/support/faq/2033/gerer-les-enregistrements-cname-dname',
		redirectDocs: 'https://www.infomaniak.com/en/support/faq/2092/create-a-web-redirection-from-the-manager'
	},
	{
		id: 'squarespace',
		name: 'Squarespace Domains',
		// nsone.net et systemdns.com servent aussi à d'autres prestataires : laissés de côté.
		nameServers: ['googledomains.com', 'squarespacedns.com'],
		aliasAtRoot: true,
		aliasType: 'ALIAS',
		dnsPath: 'Domains › {domain} › DNS › DNS Settings › Custom Records › Add record › CNAME',
		redirectPath: 'Domains › {domain} › Website › Domain Forwarding Rules › Add rule › 301',
		redirectHttps: null,
		docs: 'https://support.squarespace.com/hc/en-us/articles/31119879125645-DNS-records-for-web-hosting',
		redirectDocs: 'https://support.squarespace.com/hc/en-us/articles/214767107-Forwarding-a-domain'
	},
	{
		id: 'cloudflare',
		name: 'Cloudflare',
		nameServers: ['ns.cloudflare.com'],
		aliasAtRoot: true,
		aliasType: 'CNAME',
		dnsPath: '{domain} › DNS › Records › Add record › CNAME (DNS only)',
		redirectPath: '{domain} › Rules › Redirect Rules › 301',
		redirectHttps: true,
		docs: 'https://developers.cloudflare.com/dns/manage-dns-records/how-to/create-dns-records/',
		aliasDocs: 'https://developers.cloudflare.com/dns/cname-flattening/set-up-cname-flattening/',
		redirectDocs: 'https://developers.cloudflare.com/fundamentals/manage-domains/manage-subdomains/'
	},
	{
		id: 'porkbun',
		name: 'Porkbun',
		nameServers: ['ns.porkbun.com'],
		aliasAtRoot: true,
		aliasType: 'ALIAS',
		dnsPath: 'Domain Management › {domain} › DNS › Manage DNS Records › Add Record',
		redirectPath: 'Domain Management › {domain} › URL Forwarding',
		redirectHttps: true,
		docs: 'https://kb.porkbun.com/article/231-how-to-add-dns-records-on-porkbun',
		aliasDocs: 'https://kb.porkbun.com/article/85-how-to-connect-your-root-domain-when-your-web-host-wont-provide-an-ip-address',
		redirectDocs: 'https://kb.porkbun.com/article/85-how-to-connect-your-root-domain-when-your-web-host-wont-provide-an-ip-address'
	},
	{
		id: 'name-com',
		name: 'Name.com',
		nameServers: ['name.com'],
		aliasAtRoot: true,
		aliasType: 'ANAME',
		dnsPath: 'My Domains › {domain} › Manage DNS Records › CNAME',
		redirectPath: 'My Domains › {domain} › Domain Actions › URL Forwarding',
		redirectHttps: false,
		docs: 'https://www.name.com/support/articles/115004895548-adding-a-cname-record',
		aliasDocs: 'https://www.name.com/support/articles/115010493967-adding-an-aname-alias-record',
		redirectDocs: 'https://www.name.com/support/articles/205188658-adding-url-forwarding'
	}
];

/** Prestataire dont tous les serveurs de noms publics du domaine portent l'un des suffixes. */
export function detectProvider(nameServers: readonly string[]): DomainProvider | null {
	if (nameServers.length === 0) return null;
	const matches = (server: string, suffix: string) => server === suffix || server.endsWith(`.${suffix}`);
	return (
		DOMAIN_PROVIDERS.find((provider) => nameServers.every((server) => provider.nameServers.some((suffix) => matches(server, suffix)))) ??
		null
	);
}

export function providerById(id: string | null | undefined): DomainProvider | null {
	return DOMAIN_PROVIDERS.find((provider) => provider.id === id) ?? null;
}

/** Libellé ou lien dans la langue de l'interface quand le prestataire en a un en français. */
export function localized(provider: DomainProvider, field: 'dnsPath' | 'redirectPath' | 'docs' | 'redirectDocs', locale: string, domain: string): string {
	const french = locale === 'fr' ? provider[`${field}Fr` as const] : undefined;
	return (french ?? provider[field]).replaceAll('{domain}', domain);
}
