/**
 * LIGHTFRAME — API v1 : forme des liens d'un menu, avec un niveau de sous-liens.
 */
import { z } from 'zod';
import { safeLinkHref } from '#lib/utils/rich-text.js';

const linkSchema = z.object({
	id: z.string().optional(),
	label: z.string(),
	url: z.string().refine((value) => safeLinkHref(value) !== null, 'Use a site path starting with /, an anchor, or an http(s)://, mailto: or tel: address.')
});

export const menuItemsSchema = z.array(linkSchema.extend({ children: z.array(linkSchema).optional() }));
