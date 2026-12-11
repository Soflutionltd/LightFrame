/**
 * LIGHTFRAME — Action serveur du formulaire de commentaire (fiche d'un article, `?/comment`).
 *
 * Ordre : piège à robots, validation, Turnstile, limite d'envois, enregistrement en attente,
 * puis notification du propriétaire. Une panne d'e-mail ne fait jamais perdre un commentaire.
 */
import { env, waitUntil } from 'cloudflare:workers';
import { fail, type ActionFailure } from '@sveltejs/kit';
import { contentLangOf } from '#lib/content-i18n/lang.js';
import { publicText } from '#lib/content-i18n/public-text.js';
import { getServerD1 } from '#lib/db/server.js';
import { sendCommentEmail } from '#lib/server/email.js';
import { securityDb } from '#lib/server/security/events.js';
import { checkTurnstile } from '#lib/server/turnstile.js';
import { isLocale } from '#lib/i18n.js';
import type { Site } from '#lib/types/index.js';
import { validateComment, type CommentInput } from '#lib/utils/comments.js';
import { resolveSiteSettings } from '#lib/utils/site-settings.js';
import { commentablePost, createComment, ipHash, isRateLimited, type CommentDb } from './comments.js';

export interface CommentActionResult {
	comment: {
		ok: boolean;
		errors?: Partial<Record<keyof CommentInput, string>>;
		values?: CommentInput;
		message?: string;
	};
}

function field(form: FormData, key: string): string {
	const value = form.get(key);
	return typeof value === 'string' ? value : '';
}

/** Adresse du propriétaire et langue de son compte, pour la notification. */
async function owner(site: Site): Promise<{ email: string; locale: string } | null> {
	const row = await securityDb()
		?.prepare('SELECT email, locale FROM user WHERE id = ?')
		.bind(site.user_id)
		.first<{ email: string; locale: string | null }>();
	if (!row) return null;
	const preferred = row.locale ?? site.settings?.language ?? 'en';
	return { email: row.email, locale: isLocale(preferred) ? preferred : 'en' };
}

export async function handleComment({
	request,
	url,
	site,
	clientAddress
}: {
	request: Request;
	url: URL;
	site: Site;
	clientAddress: string;
}): Promise<CommentActionResult | ActionFailure<CommentActionResult>> {
	const form = await request.formData();
	const settings = resolveSiteSettings(site.settings);
	const lang = contentLangOf(url.pathname) ?? settings.language;

	// Piège à robots : réponse « ok » sans rien écrire, pour ne pas renseigner le robot.
	if (field(form, 'website').trim()) return { comment: { ok: true } };

	const db = getServerD1() as CommentDb | null;
	if (!db || !settings.comments) return fail(404, { comment: { ok: false } });
	const post = await commentablePost(db, site.id, field(form, 'post_id'));
	if (!post) return fail(404, { comment: { ok: false } });

	const { ok, errors, values } = validateComment({ name: field(form, 'name'), email: field(form, 'email'), content: field(form, 'content') }, lang);
	if (!ok) return fail(400, { comment: { ok: false, errors, values } });

	const botCheck = await checkTurnstile({ env, token: field(form, 'cf-turnstile-response'), remoteIp: request.headers.get('CF-Connecting-IP') });
	if (botCheck === 'rejected') return fail(400, { comment: { ok: false, values, message: publicText(lang, 'errBot') } });

	const secret = typeof env.BETTER_AUTH_SECRET === 'string' ? env.BETTER_AUTH_SECRET : '';
	const hash = await ipHash(request.headers.get('CF-Connecting-IP') ?? clientAddress, site.id, secret);
	if (await isRateLimited(db, hash)) return fail(429, { comment: { ok: false, values, message: publicText(lang, 'errTooMany') } });

	let created;
	try {
		created = await createComment(db, {
			...values,
			siteId: site.id,
			postId: post.id,
			parentId: field(form, 'parent_id') || null,
			botCheck,
			lang,
			ipHash: hash
		});
	} catch (err) {
		console.error('[comment] enregistrement échoué', err);
		return fail(500, { comment: { ok: false, values, message: publicText(lang, 'errSave') } });
	}
	if (!created.created) return { comment: { ok: true } };

	const notify = owner(site)
		.then((recipient) =>
			recipient
				? sendCommentEmail({
						to: site.settings.inquiryEmail || recipient.email,
						locale: recipient.locale,
						siteName: site.name,
						postTitle: post.title,
						authorName: values.name,
						authorEmail: values.email,
						content: values.content,
						moderationUrl: `${url.origin}/admin/comments`,
						unverified: botCheck === 'unverified',
						env
					})
				: undefined
		)
		.catch((err) => console.error('[comment] notification échouée', err));
	waitUntil(notify);
	return { comment: { ok: true } };
}
