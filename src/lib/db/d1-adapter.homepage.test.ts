import { describe, expect, it } from 'vitest';
import { createD1DatabaseAdapter } from './d1-adapter';
import { memoryD1 } from '../../test/memory-d1';

const MIGRATIONS = ['0001_init.sql', '0003_page_publish_model.sql', '0012_seo.sql', '0021_page_revisions.sql', '0025_scheduled_publish.sql', '0049_page_parent.sql'];

describe('page d’accueil', () => {
	it('n’en garde qu’une par site quand une autre page le devient', async () => {
		const db = createD1DatabaseAdapter(memoryD1(MIGRATIONS));
		const home = await db.createPage({ site_id: 's1', title: 'Accueil', slug: '', is_homepage: true, status: 'published' });
		const other = await db.createPage({ site_id: 's2', title: 'Accueil B', slug: '', is_homepage: true, status: 'published' });
		const about = await db.createPage({ site_id: 's1', title: 'À propos', slug: '/a-propos', status: 'published' });

		await db.updatePage(about.id, { is_homepage: true });

		expect((await db.getHomepage('s1'))?.id).toBe(about.id);
		expect((await db.getPage(home.id))?.is_homepage).toBe(false);
		expect((await db.getPage(other.id))?.is_homepage).toBe(true);
	});

	it('garde l’accueil en ligne tant que la nouvelle page d’accueil n’est pas publiée', async () => {
		const db = createD1DatabaseAdapter(memoryD1(MIGRATIONS));
		const home = await db.createPage({ site_id: 's1', title: 'Accueil', slug: '', is_homepage: true, status: 'published' });
		const next = await db.createPage({ site_id: 's1', title: 'Nouvel accueil', slug: '/nouvel-accueil', is_homepage: true, status: 'draft' });

		expect((await db.getHomepage('s1'))?.id).toBe(home.id);

		await db.publishPage(next.id);
		expect((await db.getHomepage('s1'))?.id).toBe(next.id);
		expect((await db.getPage(home.id))?.is_homepage).toBe(false);
	});

	it('rend son adresse à l’ancienne page d’accueil après un aller-retour', async () => {
		const raw = memoryD1(MIGRATIONS);
		const db = createD1DatabaseAdapter(raw);
		const home = await db.createPage({ site_id: 's1', title: 'Accueil', slug: '', is_homepage: true, status: 'published' });
		const contact = await db.createPage({ site_id: 's1', title: 'Contact', slug: 'contact', status: 'published' });

		await db.updatePage(contact.id, { is_homepage: true });
		await db.updatePage(home.id, { is_homepage: true });

		const { results } = await raw.prepare('SELECT from_path FROM redirects WHERE site_id = ?').bind('s1').all<{ from_path: string }>();
		expect((results ?? []).map((row) => row.from_path)).not.toContain('/contact');
	});
});
