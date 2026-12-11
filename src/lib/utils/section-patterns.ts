/**
 * LIGHTFRAME — Catalogue de Sections prêtes à poser (Patterns) pour le mode Design.
 *
 * Chaque pattern instancie un arbre de blocs core (tous 100 % statique-safe) avec des
 * identifiants uniques neufs et les variables CSS du thème (`--site-*`).
 */
import type { Block } from '#lib/types/index.js';

export type PatternCategory = 'hero' | 'features' | 'social_proof' | 'conversion';

export interface SectionPattern {
	id: string;
	category: PatternCategory;
	labelKey:
		| 'pat_hero_editorial'
		| 'pat_features_3col'
		| 'pat_pricing_3col'
		| 'pat_faq_accordion'
		| 'pat_testimonials'
		| 'pat_figures_strip'
		| 'pat_cta_banner'
		| 'pat_contact_split';
	build: () => Block;
}

function b(
	component: string,
	props: Record<string, unknown>,
	styles: Record<string, string> = {},
	children?: Block[]
): Block {
	const block: Block = {
		id: crypto.randomUUID(),
		component,
		props,
		styles
	};
	if (children) block.children = children;
	return block;
}

export const SECTION_PATTERNS: readonly SectionPattern[] = [
	{
		id: 'hero-editorial',
		category: 'hero',
		labelKey: 'pat_hero_editorial',
		build: () =>
			b('Section', { minHeight: '460px' }, { padding: '80px 24px', backgroundColor: 'var(--site-bg)' }, [
				b('Container', { maxWidth: '960px' }, { margin: '0 auto', textAlign: 'center' }, [
					b('Heading', { text: 'Votre proposition de valeur claire et mémorable.', level: 1 }, { margin: '0 0 16px' }),
					b(
						'Text',
						{
							content:
								'Expliquez en deux phrases ce que vous faites, pour qui, et pourquoi vos clients vous choisissent.'
						},
						{ maxWidth: '640px', margin: '0 auto 28px', color: 'var(--site-muted)' }
					),
					b('Button', { text: 'Démarrer maintenant', link: '#contact', variant: 'primary', size: 'lg' })
				])
			])
	},
	{
		id: 'features-3col',
		category: 'features',
		labelKey: 'pat_features_3col',
		build: () =>
			b('Section', { minHeight: 'auto' }, { padding: '64px 24px' }, [
				b('Container', { maxWidth: '1120px' }, { margin: '0 auto' }, [
					b('IconCards', {
						title: 'Pourquoi travailler avec nous',
						columns: 3,
						variant: 'card',
						items: [
							{
								badge: '01',
								title: 'Conception sur mesure',
								description: 'Une direction artistique pensée pour votre identité et vos objectifs.',
								link: ''
							},
							{
								badge: '02',
								title: 'Performance native',
								description: 'Un rendu statique ultra rapide, optimisé pour le référencement naturel.',
								link: ''
							},
							{
								badge: '03',
								title: 'Autonomie totale',
								description: 'Modifiez textes, visuels et sections en toute simplicité.',
								link: ''
							}
						]
					})
				])
			])
	},
	{
		id: 'pricing-3col',
		category: 'conversion',
		labelKey: 'pat_pricing_3col',
		build: () =>
			b('Section', { minHeight: 'auto' }, { padding: '64px 24px' }, [
				b('Container', { maxWidth: '1120px' }, { margin: '0 auto' }, [
					b('PricingTable', {
						title: 'Des offres simples et transparentes',
						subtitle: 'Sans engagement, adaptées à chaque étape de votre croissance.',
						columns: 3,
						items: [
							{
								name: 'Essentiel',
								price: '19 €',
								period: '/ mois',
								description: 'Pour lancer votre présence en ligne.',
								features: '1 site web\nPages illimitées\nSupport par e-mail',
								ctaText: 'Choisir Essentiel',
								ctaLink: '#contact',
								highlighted: false
							},
							{
								name: 'Pro',
								price: '49 €',
								period: '/ mois',
								description: 'Notre formule la plus choisie.',
								features: 'Sites illimités\nDomaine personnalisé\nSupport prioritaire',
								ctaText: 'Choisir Pro',
								ctaLink: '#contact',
								highlighted: true
							},
							{
								name: 'Sur mesure',
								price: 'Devis',
								period: '',
								description: 'Pour les besoins spécifiques.',
								features: 'Accompagnement dédié\nIntégrations avancées\nFormation équipe',
								ctaText: 'Nous contacter',
								ctaLink: '#contact',
								highlighted: false
							}
						]
					})
				])
			])
	},
	{
		id: 'faq-accordion',
		category: 'social_proof',
		labelKey: 'pat_faq_accordion',
		build: () =>
			b('Section', { minHeight: 'auto' }, { padding: '64px 24px' }, [
				b('Container', { maxWidth: '860px' }, { margin: '0 auto' }, [
					b('Accordion', {
						title: 'Questions fréquentes',
						variant: 'bordered',
						openFirst: true,
						items: [
							{
								question: 'Quels sont vos délais de réalisation ?',
								answer: 'La plupart des projets sont livrés en 2 à 4 semaines selon le périmètre.'
							},
							{
								question: 'Puis-je mettre à jour le site moi-même ?',
								answer: 'Oui, chaque texte, image et section reste entièrement modifiable dans l’éditeur.'
							},
							{
								question: 'Proposez-vous un accompagnement après la mise en ligne ?',
								answer: 'Oui, nous assurons le suivi technique, les évolutions et le support.'
							}
						]
					})
				])
			])
	},
	{
		id: 'testimonials-grid',
		category: 'social_proof',
		labelKey: 'pat_testimonials',
		build: () =>
			b('Section', { minHeight: 'auto' }, { padding: '64px 24px' }, [
				b('Container', { maxWidth: '1120px' }, { margin: '0 auto' }, [
					b('Testimonials', {
						title: 'Ce que disent nos clients',
						columns: 3,
						items: [
							{
								quote: 'Une refonte rapide qui a doublé nos demandes entrantes dès le premier mois.',
								author: 'Camille Laurent',
								role: 'Directrice créative',
								avatar: ''
							},
							{
								quote: 'L’équipe éditoriale publie désormais de nouvelles pages en quelques minutes.',
								author: 'Thomas Moreau',
								role: 'Co-fondateur',
								avatar: ''
							},
							{
								quote: 'Temps de chargement instantané et design fidèle sur mobile comme sur ordinateur.',
								author: 'Claire Bernard',
								role: 'Responsable marketing',
								avatar: ''
							}
						]
					})
				])
			])
	},
	{
		id: 'figures-strip',
		category: 'social_proof',
		labelKey: 'pat_figures_strip',
		build: () =>
			b('Section', { minHeight: 'auto' }, { padding: '48px 24px', backgroundColor: '#f5f5f4' }, [
				b('Container', { maxWidth: '1040px' }, { margin: '0 auto' }, [
					b('Figures', {
						title: '',
						items: [
							{ value: '120', suffix: '+', label: 'Projets livrés' },
							{ value: '99', suffix: '%', label: 'Clients satisfaits' },
							{ value: '24', suffix: 'h', label: 'Temps de réponse moyen' }
						]
					})
				])
			])
	},
	{
		id: 'cta-banner',
		category: 'conversion',
		labelKey: 'pat_cta_banner',
		build: () =>
			b(
				'Section',
				{ minHeight: 'auto' },
				{
					padding: '64px 24px',
					backgroundColor: 'var(--site-primary)',
					color: 'var(--site-on-primary)',
					textAlign: 'center',
					borderRadius: '16px'
				},
				[
					b('Container', { maxWidth: '720px' }, { margin: '0 auto' }, [
						b('Heading', { text: 'Prêt à lancer votre projet ?', level: 2 }, { margin: '0 0 12px', color: 'var(--site-on-primary)' }),
						b(
							'Text',
							{ content: 'Échangeons sur vos besoins et recevez une proposition claire sous 24 heures.' },
							{ margin: '0 0 24px', color: 'var(--site-on-primary)', opacity: '0.9' }
						),
						b('Button', { text: 'Prendre contact', link: '#contact', variant: 'secondary', size: 'lg' })
					])
				]
			)
	},
	{
		id: 'contact-split',
		category: 'conversion',
		labelKey: 'pat_contact_split',
		build: () =>
			b('Section', { minHeight: 'auto' }, { padding: '64px 24px' }, [
				b('Container', { maxWidth: '1120px' }, { margin: '0 auto' }, [
					b('Grid', { columns: 2, gap: '40px', alignItems: 'start', templateColumns: '' }, { width: '100%' }, [
						b('Container', { maxWidth: '480px' }, { padding: '8px 0' }, [
							b('Heading', { text: 'Parlons de votre projet', level: 2 }, { margin: '0 0 12px' }),
							b(
								'Text',
								{
									content:
										'Utilisez le formulaire ci-contre pour nous écrire. Vous pouvez définir un destinataire e-mail spécifique sur chaque formulaire.'
								},
								{ color: 'var(--site-muted)' }
							)
						]),
						b('InquiryForm', {
							title: 'Envoyez-nous un message',
							description: '',
							submitLabel: 'Envoyer',
							successMessage: 'Merci, votre message a bien été reçu.',
							messagePlaceholder: 'Votre message…',
							showPhone: true,
							consentText: 'Vos coordonnées servent uniquement à vous répondre.',
							subjectType: 'contact',
							subjectId: '',
							subjectLabel: 'Contact',
							recipientEmail: '',
							variant: 'boxed'
						})
					])
				])
			])
	}
];

export function instantiatePattern(patternId: string): Block | null {
	const found = SECTION_PATTERNS.find((pattern) => pattern.id === patternId);
	return found ? found.build() : null;
}
