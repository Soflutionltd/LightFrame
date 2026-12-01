/**
 * Endpoint interne pour le hook `reroute` (client + serveur) : cette instance sert-elle un site
 * à sa racine, ou la vitrine produit ?
 */
import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { isSiteInstance } from '#lib/server/site-loader.js';

export const GET: RequestHandler = () => json({ siteInstance: isSiteInstance() });
