import { beforeEach, describe, expect, it } from 'vitest';
import { memoryD1 } from '../../../test/memory-d1';
import { resolvePeriod } from '../analytics/report';
import { appStatsReport } from './report';
import { recordAppEvent, type AppEvent } from './store';

const SITE = 'site-a';
const TODAY = '2026-11-30';

let db: ReturnType<typeof memoryD1>;

function add(day: string, hour: number, overrides: Partial<AppEvent> & Pick<AppEvent, 'visitor' | 'type'>): Promise<void> {
	return recordAppEvent(
		db,
		{
			siteId: SITE,
			name: null,
			label: null,
			platform: 'ios',
			appVersion: '2.4.1',
			osVersion: '18.1',
			language: 'fr-FR',
			country: 'FR',
			...overrides
		},
		new Date(`${day}T${String(hour).padStart(2, '0')}:15:00Z`)
	);
}

/**
 * Trois jours d'usage. L'empreinte change chaque jour : la même personne porte un autre nom le lendemain.
 * 28/11 : anne (iOS, FR). 29/11 : bob (Android, BE) et chloe (iOS, FR). 30/11 : dan (iOS, FR) et eve (Android, BE).
 */
async function seed(): Promise<void> {
	await add('2026-11-28', 9, { visitor: 'anne', type: 'open' });
	await add('2026-11-28', 9, { visitor: 'anne', type: 'screen', name: 'accueil' });

	const bob = { visitor: 'bob', platform: 'android', appVersion: '2.4.0', country: 'BE' } as const;
	await add('2026-11-29', 8, { ...bob, type: 'open' });
	await add('2026-11-29', 8, { ...bob, type: 'screen', name: 'accueil' });
	await add('2026-11-29', 8, { ...bob, type: 'screen', name: 'reglages' });
	await add('2026-11-29', 20, { visitor: 'chloe', type: 'open' });
	await add('2026-11-29', 20, { visitor: 'chloe', type: 'event', name: 'inscription_terminee', label: 'Formule annuelle' });

	await add(TODAY, 7, { visitor: 'dan', type: 'open' });
	await add(TODAY, 7, { visitor: 'dan', type: 'screen', name: 'accueil' });
	await add(TODAY, 7, { visitor: 'dan', type: 'screen', name: 'accueil' });
	await add(TODAY, 9, { visitor: 'dan', type: 'event', name: 'inscription_terminee', label: 'Formule annuelle' });
	await add(TODAY, 9, { visitor: 'dan', type: 'event', name: 'inscription_terminee' });
	const eve = { visitor: 'eve', platform: 'android', appVersion: '2.4.0', country: 'BE' } as const;
	await add(TODAY, 9, { ...eve, type: 'open' });
	await add(TODAY, 9, { ...eve, type: 'screen', name: 'reglages' });
	await add(TODAY, 9, { ...eve, type: 'event', name: 'partage', appVersion: null, country: null });

	// Un autre site et un jour hors période ne comptent jamais.
	await add(TODAY, 9, { siteId: 'site-b', visitor: 'zoe', type: 'open' });
	await add('2026-11-20', 9, { visitor: 'old', type: 'screen', name: 'accueil' });
}

beforeEach(async () => {
	db = memoryD1(['0046_app_events.sql']);
	await seed();
});

describe('rapport des statistiques d’application', () => {
	it('additionne les personnes actives de chaque jour et compte ouvertures, écrans et événements', async () => {
		const report = await appStatsReport(db, SITE, resolvePeriod('7d', TODAY));
		expect(report.range).toEqual({ from: '2026-11-24', to: TODAY });
		expect(report.connected).toBe(true);
		expect(report.totals).toEqual({ people: 5, opens: 5, screens: 6, events: 4 });
		// Période précédente (17 au 23/11) : seul l'écran du 20/11.
		expect(report.previousTotals).toEqual({ people: 1, opens: 0, screens: 1, events: 0 });
	});

	it('rend une courbe par jour, jours vides compris', async () => {
		const { series, previousSeries } = await appStatsReport(db, SITE, resolvePeriod('7d', TODAY));
		expect(series.map((point) => point.label)).toEqual(['2026-11-24', '2026-11-25', '2026-11-26', '2026-11-27', '2026-11-28', '2026-11-29', TODAY]);
		expect(series.slice(3)).toEqual([
			{ label: '2026-11-27', people: 0, opens: 0, screens: 0, events: 0 },
			{ label: '2026-11-28', people: 1, opens: 1, screens: 1, events: 0 },
			{ label: '2026-11-29', people: 2, opens: 2, screens: 2, events: 1 },
			{ label: TODAY, people: 2, opens: 2, screens: 3, events: 3 }
		]);
		expect(previousSeries).toHaveLength(7);
	});

	it('rend une courbe par heure sur une journée, sans compter deux fois qui revient', async () => {
		const report = await appStatsReport(db, SITE, resolvePeriod('today', TODAY));
		expect(report.granularity).toBe('hour');
		expect(report.series).toHaveLength(24);
		expect(report.series[7]).toEqual({ label: `${TODAY}T07`, people: 1, opens: 1, screens: 2, events: 0 });
		expect(report.series[9]).toEqual({ label: `${TODAY}T09`, people: 2, opens: 1, screens: 1, events: 3 });
		// Dan est actif à 7 h et à 9 h : une seule personne dans le total du jour.
		expect(report.totals.people).toBe(2);
	});

	it('rend une courbe par mois sur une longue période', async () => {
		const report = await appStatsReport(db, SITE, resolvePeriod('12m', TODAY));
		expect(report.granularity).toBe('month');
		expect(report.series.at(-1)).toEqual({ label: '2026-11', people: 6, opens: 5, screens: 7, events: 4 });
	});

	it('classe les écrans les plus vus', async () => {
		const { screens } = await appStatsReport(db, SITE, resolvePeriod('7d', TODAY));
		expect(screens).toEqual([
			{ key: 'accueil', count: 4, people: 3 },
			{ key: 'reglages', count: 2, people: 2 }
		]);
	});

	it('classe les événements les plus fréquents, avec leurs libellés', async () => {
		const { events } = await appStatsReport(db, SITE, resolvePeriod('7d', TODAY));
		expect(events).toEqual([
			{ name: 'inscription_terminee', label: 'Formule annuelle', count: 2, people: 2 },
			{ name: 'inscription_terminee', label: '', count: 1, people: 1 },
			{ name: 'partage', label: '', count: 1, people: 1 }
		]);
	});

	it('répartit les personnes entre iPhone et Android, par version et par pays', async () => {
		const { platforms, versions, countries } = await appStatsReport(db, SITE, resolvePeriod('7d', TODAY));
		expect(platforms).toEqual([
			{ key: 'ios', count: 9, people: 3 },
			{ key: 'android', count: 6, people: 2 }
		]);
		expect(versions).toEqual([
			{ platform: 'ios', version: '2.4.1', count: 9, people: 3 },
			{ platform: 'android', version: '2.4.0', count: 5, people: 2 }
		]);
		expect(countries).toEqual([
			{ key: 'FR', count: 9, people: 3 },
			{ key: 'BE', count: 5, people: 2 }
		]);
	});

	it('distingue un site jamais branché d’une période sans activité', async () => {
		const quiet = await appStatsReport(db, SITE, resolvePeriod('custom', TODAY, { from: '2026-10-01', to: '2026-10-07' }));
		expect(quiet.connected).toBe(true);
		expect(quiet.totals).toEqual({ people: 0, opens: 0, screens: 0, events: 0 });
		expect([quiet.screens, quiet.events, quiet.platforms, quiet.versions, quiet.countries]).toEqual([[], [], [], [], []]);

		const never = await appStatsReport(db, 'site-c', resolvePeriod('7d', TODAY));
		expect(never.connected).toBe(false);
		expect(never.totals).toEqual({ people: 0, opens: 0, screens: 0, events: 0 });
		expect(never.series).toHaveLength(7);
	});
});
