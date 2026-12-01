import type { Actions } from './$types';
import { saveAccountLocale } from '#lib/server/account-locale.js';

export const actions: Actions = { locale: saveAccountLocale };
