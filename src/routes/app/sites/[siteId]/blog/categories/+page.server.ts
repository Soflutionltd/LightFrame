import type { Actions, PageServerLoad } from './$types';
import { taxonomyActions, taxonomyLoad } from '#lib/server/taxonomy-routes.js';

export const load: PageServerLoad = taxonomyLoad('category');

export const actions: Actions = taxonomyActions('category');
