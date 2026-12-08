import { describe, expect, it } from 'vitest';
import { folderBackupDue } from './backup-folder-settings';

describe('sauvegarde dans un dossier : échéance', () => {
	const now = new Date('2026-12-04T09:00:00Z');
	const ago = (hours: number) => new Date(now.getTime() - hours * 3_600_000).toISOString();

	it('ne copie jamais quand elle est coupée, tout de suite la première fois', () => {
		expect(folderBackupDue({ frequency: 'off', lastRunAt: null }, now)).toBe(false);
		expect(folderBackupDue({ frequency: 'weekly', lastRunAt: null }, now)).toBe(true);
	});

	it('à l’ouverture de l’admin : au plus une copie par heure', () => {
		expect(folderBackupDue({ frequency: 'open', lastRunAt: ago(0.5) }, now)).toBe(false);
		expect(folderBackupDue({ frequency: 'open', lastRunAt: ago(1) }, now)).toBe(true);
	});

	it('chaque jour et chaque semaine, avec une heure de marge', () => {
		expect(folderBackupDue({ frequency: 'daily', lastRunAt: ago(22) }, now)).toBe(false);
		expect(folderBackupDue({ frequency: 'daily', lastRunAt: ago(23.5) }, now)).toBe(true);
		expect(folderBackupDue({ frequency: 'weekly', lastRunAt: ago(24 * 6) }, now)).toBe(false);
		expect(folderBackupDue({ frequency: 'weekly', lastRunAt: ago(24 * 7 - 0.5) }, now)).toBe(true);
	});
});
