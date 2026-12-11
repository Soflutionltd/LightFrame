import { describe, expect, it } from 'vitest';
import { avatarHexFor, formatNames, initials, peerHex } from './presence';
import { PEER_PALETTE, peerColor } from './protocol';

describe('initials', () => {
	it.each([
		['Ana Martin', 'AM'],
		['noah', 'N'],
		['Jean-Paul de la Tour', 'JT'],
		['olena@example.com', 'O'],
		['élodie', 'É'],
		['', '?']
	])('%s → %s', (name, expected) => {
		expect(initials(name)).toBe(expected);
	});
});

describe('formatNames', () => {
	it('liste jusqu’à trois noms', () => {
		expect(formatNames(['Ana'], 'fr')).toBe('Ana');
		expect(formatNames(['Ana', 'Noah'], 'fr')).toBe('Ana et Noah');
		expect(formatNames(['Maya', 'Matt', 'Ana'], 'fr')).toBe('Maya, Matt et Ana');
	});

	it('résume les suivants', () => {
		expect(formatNames(['Maya', 'Matt', 'Ana', 'Noah'], 'fr')).toBe('Maya, Matt et 2 autres personnes');
		expect(formatNames(['Maya', 'Matt', 'Ana', 'Noah'], 'en')).toBe('Maya, Matt, and 2 other people');
	});
});

describe('peerColor', () => {
	it('donne toujours la même couleur au même compte, dans la palette', () => {
		expect(peerColor('user-1')).toBe(peerColor('user-1'));
		for (const id of ['a', 'user-2', 'c9f0e2']) {
			expect(peerColor(id)).toBeGreaterThanOrEqual(0);
			expect(peerColor(id)).toBeLessThan(PEER_PALETTE.length);
			expect(avatarHexFor(id)).toBe(peerHex({ color: peerColor(id) }));
		}
	});
});
