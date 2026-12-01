import { describe, expect, it } from 'vitest';
import { fromLocalInput, isScheduled, parsePostDate, parseScheduleDate, toLocalInput } from './publish-date';

const NOW = Date.parse('2026-11-18T10:00:00.000Z');

describe('dates de publication', () => {
	it('programme une page entre une minute et un an', () => {
		expect(parseScheduleDate('2026-11-18T12:00:00+01:00', NOW)).toEqual({ at: '2026-11-18T11:00:00.000Z' });
		expect(parseScheduleDate('2026-11-18T10:00:30.000Z', NOW)).toEqual({ error: 'past' });
		expect(parseScheduleDate('2028-01-01T00:00:00.000Z', NOW)).toEqual({ error: 'too_far' });
		expect(parseScheduleDate('demain', NOW)).toEqual({ error: 'invalid' });
		expect(parseScheduleDate(42, NOW)).toEqual({ error: 'invalid' });
	});

	it('accepte une date d’article passée ou future, pas avant 1970', () => {
		expect(parsePostDate('2020-05-01T08:00:00Z', NOW)).toEqual({ at: '2020-05-01T08:00:00.000Z' });
		expect(parsePostDate('2026-12-01T08:00:00Z', NOW)).toEqual({ at: '2026-12-01T08:00:00.000Z' });
		expect(parsePostDate('1969-12-31T00:00:00Z', NOW)).toEqual({ error: 'invalid' });
		expect(parsePostDate('2030-01-01T00:00:00Z', NOW)).toEqual({ error: 'too_far' });
	});

	it('reconnaît un article programmé', () => {
		expect(isScheduled('2026-11-18T10:00:01.000Z', NOW)).toBe(true);
		expect(isScheduled('2026-11-18T09:59:59.000Z', NOW)).toBe(false);
		expect(isScheduled(null, NOW)).toBe(false);
	});

	it('passe d’un champ datetime-local à une date ISO et retour', () => {
		const iso = fromLocalInput('2026-12-24T18:30');
		expect(iso).not.toBeNull();
		expect(toLocalInput(iso)).toBe('2026-12-24T18:30');
		expect(fromLocalInput('')).toBeNull();
		expect(toLocalInput('pas une date')).toBe('');
	});
});
