/**
 * LIGHTFRAME - Statistiques d'application (extension `appstats`) : tableau de bord.
 */
import type { PageServerLoad } from './$types';
import { loadAppStatsDashboard } from '#lib/server/appstats/dashboard.js';

export const load: PageServerLoad = (event) => loadAppStatsDashboard(event);
