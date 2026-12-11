/**
 * LIGHTFRAME — Bibliothèque des extensions proposées aux sites (GET /catalog).
 *
 * Contient les extensions intégrées disponibles immédiatement et les extensions officielles
 * prioritaires de la feuille de route (commerce, paiements, marketing, opérations, métiers).
 * Les extensions satellites soumises par des partenaires et approuvées dans le Hub viennent
 * compléter dynamiquement cette bibliothèque.
 */

export const CATALOG_LOCALES = ['en', 'fr', 'de', 'it', 'es', 'pt'] as const;

type Localized = Record<(typeof CATALOG_LOCALES)[number], string>;

export type CatalogCategory = 'commerce' | 'payments' | 'marketing' | 'operations' | 'vertical' | 'community';
export type CatalogTrustTier = 'official' | 'verified' | 'community';

export interface CatalogEntry {
  id: string;
  author: string;
  /** Onglet « Mises en avant ». */
  featured: boolean;
  /** Onglet « Recommandées ». */
  recommended: boolean;
  category: CatalogCategory;
  kind: 'builtin' | 'satellite';
  trustTier: CatalogTrustTier;
  status: 'available' | 'coming_soon';
  permissions?: string[];
  name: Localized;
  description: Localized;
}

export const CATALOG: readonly CatalogEntry[] = [
  {
    id: 'shop',
    author: 'Lightframe',
    featured: true,
    recommended: true,
    category: 'commerce',
    kind: 'builtin',
    trustTier: 'official',
    status: 'available',
    permissions: ['shop:read', 'shop:write', 'payments:manage', 'subscriptions:read', 'subscriptions:write', 'events:emit'],
    name: {
      en: 'Shop & Subscriptions',
      fr: 'Boutique & Abonnements',
      de: 'Shop & Abonnements',
      it: 'Negozio e Abbonamenti',
      es: 'Tienda y Suscripciones',
      pt: 'Loja e Subscrições'
    },
    description: {
      en: 'Sell physical goods, digital downloads, and recurring subscriptions with built-in cart, VAT calculation, and payment provider hooks.',
      fr: 'Vendez produits physiques, fichiers numériques et abonnements récurrents avec panier intégré, calcul TVA et prises paiement.',
      de: 'Verkaufen Sie physische Produkte, digitale Downloads und Abonnements mit Warenkorb, MwSt.-Berechnung und Zahlungsschnittstellen.',
      it: 'Vendi prodotti fisici, download digitali e abbonamenti ricorrenti con carrello integrato, calcolo IVA e fornitori di pagamento.',
      es: 'Vende productos físicos, descargas digitales y suscripciones recurrentes con carrito integrado, cálculo de IVA y pasarelas de pago.',
      pt: 'Venda produtos físicos, ficheiros digitais e subscrições recorrentes com carrinho integrado, cálculo de IVA e pagamentos.'
    }
  },
  {
    id: 'gallery',
    author: 'Lightframe',
    featured: true,
    recommended: false,
    category: 'vertical',
    kind: 'builtin',
    trustTier: 'official',
    status: 'available',
    permissions: ['pages:read', 'media:read'],
    name: {
      en: 'Art gallery',
      fr: 'Galerie d’art',
      de: 'Kunstgalerie',
      it: 'Galleria d’arte',
      es: 'Galería de arte',
      pt: 'Galeria de arte'
    },
    description: {
      en: 'Artwork and artist catalogue: public artwork pages, grids, artist index, exhibition timeline and structured data for Google.',
      fr: 'Catalogue d’œuvres et d’artistes : fiches œuvre publiques, grilles, index des artistes, frise des expositions et données structurées pour Google.',
      de: 'Katalog von Kunstwerken und Künstlern: öffentliche Werkseiten, Raster, Künstlerverzeichnis, Ausstellungschronik und strukturierte Daten für Google.',
      it: 'Catalogo di opere e artisti: schede pubbliche delle opere, griglie, indice degli artisti, cronologia delle mostre e dati strutturati per Google.',
      es: 'Catálogo de obras y artistas: fichas públicas de obras, cuadrículas, índice de artistas, cronología de exposiciones y datos estructurados para Google.',
      pt: 'Catálogo de obras e artistas: fichas públicas das obras, grelhas, índice de artistas, cronologia das exposições e dados estruturados para o Google.'
    }
  },
  {
    id: 'appstats',
    author: 'Lightframe',
    featured: false,
    recommended: false,
    category: 'vertical',
    kind: 'builtin',
    trustTier: 'official',
    status: 'available',
    permissions: ['site:read'],
    name: {
      en: 'App statistics',
      fr: 'Statistiques d’application',
      de: 'App-Statistiken',
      it: 'Statistiche app',
      es: 'Estadísticas de app',
      pt: 'Estatísticas da app'
    },
    description: {
      en: 'Mobile and desktop app telemetry dashboard: active installs, releases, countries, and crash trends.',
      fr: 'Tableau de bord de télémétrie pour vos applications mobiles ou desktop : installations actives, versions et pays.',
      de: 'Telemetrie-Dashboard für Ihre Mobile- und Desktop-Apps: aktive Installationen, Versionen und Länder.',
      it: 'Dashboard di telemetria per le tue app mobile e desktop: installazioni attive, versioni e paesi.',
      es: 'Panel de telemetría para tus apps móviles y de escritorio: instalaciones activas, versiones y países.',
      pt: 'Painel de telemetria para as suas aplicações móveis e desktop: instalações ativas, versões e países.'
    }
  },
  {
    id: 'stripe-payments',
    author: 'Lightframe',
    featured: true,
    recommended: true,
    category: 'payments',
    kind: 'satellite',
    trustTier: 'official',
    status: 'coming_soon',
    permissions: ['payments:manage', 'subscriptions:write', 'events:emit'],
    name: {
      en: 'Stripe Payments & Billing',
      fr: 'Stripe Paiements & Abonnements',
      de: 'Stripe Zahlungen & Abos',
      it: 'Stripe Pagamenti e Abbonamenti',
      es: 'Stripe Pagos y Suscripciones',
      pt: 'Stripe Pagamentos e Subscrições'
    },
    description: {
      en: 'Connect Stripe Checkout, Apple Pay, Google Pay, Klarna, pricing tables, and customer billing portal in one click.',
      fr: 'Connectez Stripe Checkout, Apple Pay, Google Pay, Klarna, tableaux tarifaires et portail client en un clic.',
      de: 'Verbinden Sie Stripe Checkout, Apple Pay, Google Pay, Klarna, Preistabellen und Kundenportal mit einem Klick.',
      it: 'Collega Stripe Checkout, Apple Pay, Google Pay, Klarna, tabelle prezzi e portale clienti in un clic.',
      es: 'Conecta Stripe Checkout, Apple Pay, Google Pay, Klarna, tablas de precios y portal de clientes en un clic.',
      pt: 'Ligue Stripe Checkout, Apple Pay, Google Pay, Klarna, tabelas de preços e portal de clientes num clique.'
    }
  },
  {
    id: 'paypal-payments',
    author: 'Lightframe',
    featured: false,
    recommended: true,
    category: 'payments',
    kind: 'satellite',
    trustTier: 'official',
    status: 'coming_soon',
    permissions: ['payments:manage', 'events:emit'],
    name: {
      en: 'PayPal Express & Pay in 4',
      fr: 'PayPal Express & Paiement en 4x',
      de: 'PayPal Express & Ratenzahlung',
      it: 'PayPal Express e Paga in 3 rate',
      es: 'PayPal Express y Pago en plazos',
      pt: 'PayPal Express e Pagamento faseado'
    },
    description: {
      en: 'Accept PayPal Express Checkout and Buy Now Pay Later instalments directly on your LightFrame shop.',
      fr: 'Encaissez via PayPal Express et le paiement fractionné directement dans votre boutique LightFrame.',
      de: 'Akzeptieren Sie PayPal Express und Ratenzahlung direkt in Ihrem LightFrame-Shop.',
      it: 'Accetta PayPal Express e pagamenti rateali direttamente nel tuo negozio LightFrame.',
      es: 'Acepta PayPal Express y pagos a plazos directamente en tu tienda LightFrame.',
      pt: 'Aceite PayPal Express e pagamentos em prestações diretamente na sua loja LightFrame.'
    }
  },
  {
    id: 'mollie-payments',
    author: 'Lightframe',
    featured: false,
    recommended: false,
    category: 'payments',
    kind: 'satellite',
    trustTier: 'official',
    status: 'coming_soon',
    permissions: ['payments:manage', 'subscriptions:write', 'events:emit'],
    name: {
      en: 'Mollie European Payments',
      fr: 'Mollie Paiements Européens',
      de: 'Mollie Europäische Zahlungen',
      it: 'Mollie Pagamenti Europei',
      es: 'Mollie Pagos Europeos',
      pt: 'Mollie Pagamentos Europeus'
    },
    description: {
      en: 'European payment gateway supporting cards, SEPA Direct Debit, Bancontact, iDEAL, and local methods.',
      fr: 'Passerelle européenne avec carte bancaire, prélèvement SEPA, Bancontact, iDEAL et moyens locaux.',
      de: 'Europäisches Zahlungs-Gateway mit Kreditkarte, SEPA-Lastschrift, Bancontact, iDEAL und lokalen Methoden.',
      it: 'Gateway europeo con carte, addebito SEPA, Bancontact, iDEAL e metodi di pagamento locali.',
      es: 'Pasarela europea con tarjetas, adeudo SEPA, Bancontact, iDEAL y métodos de pago locales.',
      pt: 'Gateway europeu com cartões, débito direto SEPA, Bancontact, iDEAL e métodos locais.'
    }
  },
  {
    id: 'memberships',
    author: 'Lightframe',
    featured: true,
    recommended: true,
    category: 'commerce',
    kind: 'satellite',
    trustTier: 'official',
    status: 'coming_soon',
    permissions: ['pages:read', 'subscriptions:read', 'events:subscribe'],
    name: {
      en: 'Memberships & Gated Content',
      fr: 'Espace membre & Contenu privé',
      de: 'Mitgliederbereich & Exklusive Inhalte',
      it: 'Area membri e Contenuti riservati',
      es: 'Área de miembros y Contenido privado',
      pt: 'Área de membros e Conteúdo privado'
    },
    description: {
      en: 'Protect pages and downloads behind customer accounts, automatically unlocked by active shop subscriptions.',
      fr: 'Protégez pages et ressources derrière un compte client, débloquées automatiquement par un abonnement actif.',
      de: 'Schützen Sie Seiten und Downloads hinter Kundenkonten, automatisch freigeschaltet durch aktive Abonnements.',
      it: 'Proteggi pagine e risorse dietro account cliente, sbloccate automaticamente da un abbonamento attivo.',
      es: 'Protege páginas y recursos tras cuentas de cliente, desbloqueados automáticamente con una suscripción activa.',
      pt: 'Proteja páginas e recursos com contas de cliente, desbloqueados automaticamente por uma subscrição ativa.'
    }
  },
  {
    id: 'newsletter',
    author: 'Lightframe',
    featured: true,
    recommended: true,
    category: 'marketing',
    kind: 'satellite',
    trustTier: 'official',
    status: 'coming_soon',
    permissions: ['site:read', 'events:subscribe'],
    name: {
      en: 'Newsletter & Emailing',
      fr: 'Newsletter & Emailing',
      de: 'Newsletter & E-Mail-Marketing',
      it: 'Newsletter ed Email Marketing',
      es: 'Newsletter y Email Marketing',
      pt: 'Newsletter e Email Marketing'
    },
    description: {
      en: 'Double opt-in signup blocks, automatic customer/subscriber lists, and campaign sync with Brevo, Resend, or Mailchimp.',
      fr: 'Formulaires double opt-in, listes clients/abonnés automatiques et synchronisation Brevo, Resend ou Mailchimp.',
      de: 'Double-Opt-in-Formulare, automatische Kunden-/Abonnentenlisten und Sync mit Brevo, Resend oder Mailchimp.',
      it: 'Moduli double opt-in, liste automatiche clienti/iscritti e sincronizzazione con Brevo, Resend o Mailchimp.',
      es: 'Formularios doble opt-in, listas automáticas de clientes/suscriptores y sincronización con Brevo, Resend o Mailchimp.',
      pt: 'Formulários double opt-in, listas automáticas de clientes/subscritores e sincronização com Brevo, Resend ou Mailchimp.'
    }
  },
  {
    id: 'invoicing',
    author: 'Lightframe',
    featured: true,
    recommended: true,
    category: 'operations',
    kind: 'satellite',
    trustTier: 'official',
    status: 'coming_soon',
    permissions: ['shop:read', 'subscriptions:read', 'events:subscribe'],
    name: {
      en: 'Invoicing & Accounting Export',
      fr: 'Facturation & Export comptable',
      de: 'Rechnungsstellung & Buchhaltungsexport',
      it: 'Fatturazione ed Export contabile',
      es: 'Facturación y Exportación contable',
      pt: 'Faturação e Exportação contabilística'
    },
    description: {
      en: 'Sequential PDF invoices and credit notes generated automatically on every paid order or renewal, with accounting export.',
      fr: 'Factures PDF séquentielles et avoirs générés automatiquement sur chaque paiement ou renouvellement, avec export comptable.',
      de: 'Fortlaufende PDF-Rechnungen und Gutschriften automatisch bei jeder Zahlung oder Verlängerung samt Buchhaltungsexport.',
      it: 'Fatture PDF sequenziali e note di credito generate automaticamente a ogni pagamento o rinnovo, con export contabile.',
      es: 'Facturas PDF secuenciales y abonos generados automáticamente en cada pago o renovación, con exportación contable.',
      pt: 'Faturas PDF sequenciais e notas de crédito geradas automaticamente em cada pagamento ou renovação, com exportação contabilística.'
    }
  },
  {
    id: 'booking',
    author: 'Lightframe',
    featured: true,
    recommended: true,
    category: 'commerce',
    kind: 'satellite',
    trustTier: 'official',
    status: 'coming_soon',
    permissions: ['pages:read', 'payments:manage', 'events:emit'],
    name: {
      en: 'Booking & Appointments',
      fr: 'Prise de rendez-vous & Réservation',
      de: 'Terminbuchung & Reservierung',
      it: 'Prenotazioni e Appuntamenti',
      es: 'Reservas y Citas',
      pt: 'Agendamento e Reservas'
    },
    description: {
      en: 'Time slots, calendar sync, automated reminders, and optional deposit payment for freelancers, studios, and local services.',
      fr: 'Créneaux horaires, synchronisation calendrier, rappels automatiques et acompte en ligne pour indépendants et services.',
      de: 'Zeitfenster, Kalendersynchronisierung, automatische Erinnerungen und optionale Anzahlung für Dienstleister.',
      it: 'Fasce orarie, sincronizzazione calendario, promemoria automatici e acconto online per professionisti e servizi.',
      es: 'Franjas horarias, sincronización de calendario, recordatorios automáticos y señal en línea para profesionales.',
      pt: 'Horários, sincronização de calendário, lembretes automáticos e sinal online para profissionais e serviços.'
    }
  },
  {
    id: 'shipping',
    author: 'Lightframe',
    featured: false,
    recommended: true,
    category: 'commerce',
    kind: 'satellite',
    trustTier: 'official',
    status: 'coming_soon',
    permissions: ['shop:read', 'shop:write', 'events:subscribe'],
    name: {
      en: 'Shipping & Pickup Points',
      fr: 'Livraison & Points relais',
      de: 'Versand & Paketshops',
      it: 'Spedizioni e Punti di ritiro',
      es: 'Envíos y Puntos de recogida',
      pt: 'Envios e Pontos de recolha'
    },
    description: {
      en: 'Weight and zone shipping rules, pickup point selector at checkout (Mondial Relay, Colissimo, Chronopost), and parcel tracking.',
      fr: 'Tarifs par zone et poids, sélecteur de point relais au panier (Mondial Relay, Colissimo, Chronopost) et suivi colis.',
      de: 'Versandregeln nach Gewicht und Zone, Paketshop-Auswahl im Checkout und Sendungsverfolgung.',
      it: 'Tariffe per zona e peso, selettore punto di ritiro al checkout e tracciamento spedizioni.',
      es: 'Tarifas por zona y peso, selector de punto de recogida en el pago y seguimiento de paquetes.',
      pt: 'Tarifas por zona e peso, seletor de ponto de recolha no checkout e rastreio de encomendas.'
    }
  },
  {
    id: 'automations',
    author: 'Lightframe',
    featured: true,
    recommended: true,
    category: 'operations',
    kind: 'satellite',
    trustTier: 'official',
    status: 'coming_soon',
    permissions: ['events:subscribe'],
    name: {
      en: 'Automations & Webhooks',
      fr: 'Automatisations & Webhooks',
      de: 'Automatisierungen & Webhooks',
      it: 'Automazioni e Webhook',
      es: 'Automatizaciones y Webhooks',
      pt: 'Automatizações e Webhooks'
    },
    description: {
      en: 'Visual event routing from your site to Make, Zapier, n8n, Slack, Notion, or Google Sheets with delivery logs.',
      fr: 'Connectez visuellement les événements de votre site à Make, Zapier, n8n, Slack, Notion ou Google Sheets avec suivi.',
      de: 'Verbinden Sie Website-Ereignisse visuell mit Make, Zapier, n8n, Slack, Notion oder Google Sheets samt Protokoll.',
      it: 'Collega visivamente gli eventi del sito a Make, Zapier, n8n, Slack, Notion o Google Sheets con registro consegne.',
      es: 'Conecta visualmente los eventos de tu sitio a Make, Zapier, n8n, Slack, Notion o Google Sheets con registro.',
      pt: 'Ligue visualmente os eventos do seu site a Make, Zapier, n8n, Slack, Notion ou Google Sheets com registo.'
    }
  },
  {
    id: 'gdpr-cookies',
    author: 'Lightframe',
    featured: false,
    recommended: true,
    category: 'operations',
    kind: 'satellite',
    trustTier: 'official',
    status: 'coming_soon',
    permissions: ['site:read'],
    name: {
      en: 'GDPR & Cookie Consent',
      fr: 'RGPD & Bandeau cookies',
      de: 'DSGVO & Cookie-Einwilligung',
      it: 'GDPR e Consenso cookie',
      es: 'RGPD y Consentimiento de cookies',
      pt: 'RGPD e Consentimento de cookies'
    },
    description: {
      en: 'Granular third-party script consent banner, script blocking before opt-in, and timestamped consent proof.',
      fr: 'Bandeau de consentement granulaire, blocage effectif des scripts tiers avant accord et preuve horodatée.',
      de: 'Granulares Einwilligungsbanner, Blockierung von Drittanbieter-Skripten vor Zustimmung und Nachweis.',
      it: 'Banner di consenso granulare, blocco effettivo degli script di terze parti prima dell’accordo e prova datata.',
      es: 'Banner de consentimiento granular, bloqueo real de scripts de terceros antes del acuerdo y prueba fechada.',
      pt: 'Banner de consentimento granular, bloqueio efetivo de scripts de terceiros antes do acordo e prova datada.'
    }
  },
  {
    id: 'crm-quotes',
    author: 'Lightframe',
    featured: false,
    recommended: false,
    category: 'marketing',
    kind: 'satellite',
    trustTier: 'official',
    status: 'coming_soon',
    permissions: ['events:subscribe', 'payments:manage'],
    name: {
      en: 'CRM & Quotes',
      fr: 'CRM & Devis',
      de: 'CRM & Angebote',
      it: 'CRM e Preventivi',
      es: 'CRM y Presupuestos',
      pt: 'CRM e Orçamentos'
    },
    description: {
      en: 'Track leads from site forms, manage prospect pipelines, and send online quotes convertible into payment links.',
      fr: 'Suivez les demandes des formulaires du site, gérez vos prospects et envoyez des devis payables en un clic.',
      de: 'Verwalten Sie Anfragen aus Formularen, pflegen Sie Ihre Pipeline und senden Sie direkt bezahlbare Angebote.',
      it: 'Segui le richieste dai moduli del sito, gestisci i contatti e invia preventivi pagabili in un clic.',
      es: 'Gestiona solicitudes de formularios, sigue tu embudo comercial y envía presupuestos pagables en un clic.',
      pt: 'Acompanhe pedidos dos formulários do site, gira os contactos e envie orçamentos pagáveis num clique.'
    }
  },
  {
    id: 'reviews',
    author: 'Lightframe',
    featured: false,
    recommended: false,
    category: 'marketing',
    kind: 'satellite',
    trustTier: 'official',
    status: 'coming_soon',
    permissions: ['shop:read', 'events:subscribe'],
    name: {
      en: 'Customer Reviews & Ratings',
      fr: 'Avis clients & Témoignages',
      de: 'Kundenbewertungen & Rezensionen',
      it: 'Recensioni clienti e Valutazioni',
      es: 'Reseñas de clientes y Valoraciones',
      pt: 'Avaliações de clientes e Testemunhos'
    },
    description: {
      en: 'Automated post-purchase review invitations, moderation queue, and rich-snippet star ratings for Google.',
      fr: 'Demande d’avis automatique après achat, modération et affichage avec étoiles compatibles Google.',
      de: 'Automatische Bewertungsanfragen nach dem Kauf, Moderation und Sterne-Rich-Snippets für Google.',
      it: 'Richiesta automatica di recensione dopo l’acquisto, moderazione e stelle compatibili con Google.',
      es: 'Solicitud automática de reseñas tras la compra, moderación y estrellas compatibles con Google.',
      pt: 'Pedido automático de avaliação após compra, moderação e estrelas compatíveis com o Google.'
    }
  },
  {
    id: 'events-ticketing',
    author: 'Lightframe',
    featured: false,
    recommended: false,
    category: 'commerce',
    kind: 'satellite',
    trustTier: 'official',
    status: 'coming_soon',
    permissions: ['payments:manage', 'events:emit'],
    name: {
      en: 'Events & Ticketing',
      fr: 'Événements & Billetterie',
      de: 'Veranstaltungen & Tickets',
      it: 'Eventi e Biglietteria',
      es: 'Eventos y Entradas',
      pt: 'Eventos e Bilheteira'
    },
    description: {
      en: 'Publish event dates with limited seats, sell QR-code tickets, and check in attendees at the door.',
      fr: 'Publiez vos dates à places limitées, vendez des billets avec QR code et pointez les participants.',
      de: 'Veröffentlichen Sie Termine mit begrenzten Plätzen, verkaufen Sie QR-Tickets und checken Sie Gäste ein.',
      it: 'Pubblica date a posti limitati, vendi biglietti con codice QR e gestisci il check-in dei partecipanti.',
      es: 'Publica fechas con aforo limitado, vende entradas con código QR y controla el acceso de asistentes.',
      pt: 'Publique datas com lugares limitados, venda bilhetes com código QR e valide entradas no local.'
    }
  },
  {
    id: 'live-chat',
    author: 'Lightframe',
    featured: false,
    recommended: false,
    category: 'operations',
    kind: 'satellite',
    trustTier: 'official',
    status: 'coming_soon',
    permissions: ['site:read'],
    name: {
      en: 'Live Chat & Support',
      fr: 'Chat en direct & Support',
      de: 'Live-Chat & Support',
      it: 'Chat dal vivo e Supporto',
      es: 'Chat en vivo y Soporte',
      pt: 'Chat em direto e Suporte'
    },
    description: {
      en: 'Lightweight visitor chat widget and support inbox, or instant bridge to Crisp and Intercom.',
      fr: 'Widget de discussion léger et boîte de support, ou connexion directe à Crisp et Intercom.',
      de: 'Leichtgewichtiges Chat-Widget und Support-Postfach oder direkte Anbindung an Crisp und Intercom.',
      it: 'Widget di chat leggero e casella supporto, oppure collegamento diretto a Crisp e Intercom.',
      es: 'Widget de chat ligero y bandeja de soporte, o conexión directa con Crisp e Intercom.',
      pt: 'Widget de chat leve e caixa de suporte, ou ligação direta ao Crisp e ao Intercom.'
    }
  }
];
