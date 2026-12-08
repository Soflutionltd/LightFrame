#!/usr/bin/env node
/**
 * LIGHTFRAME — Recovery script: reset 2FA for a locked-out account.
 *
 * Intended ONLY for the infrastructure owner (Cloudflare D1 or local SQLite) when a user lost
 * their authenticator phone, their backup codes, AND access to recovery emails.
 *
 * Deletes the account's `twoFactor` entry, resets `user.twoFactorEnabled = 0`, and revokes all
 * active sessions so the user MUST configure a brand-new TOTP authenticator on their very next login.
 *
 * Usage:
 *   node scripts/recovery/reset-2fa.mjs --db <d1-database-name> --email <user@example.com> [--remote]
 *   node scripts/recovery/reset-2fa.mjs --sqlite <path/to/auth.sqlite> --email <user@example.com>
 */

import { execFileSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';

function parseArgs(argv) {
	const out = { db: '', sqlite: '', email: '', remote: false };
	for (let i = 0; i < argv.length; i += 1) {
		const arg = argv[i];
		if (arg === '--db') out.db = argv[++i] ?? '';
		else if (arg === '--sqlite') out.sqlite = argv[++i] ?? '';
		else if (arg === '--email') out.email = (argv[++i] ?? '').trim().toLowerCase();
		else if (arg === '--remote') out.remote = true;
		else if (arg === '--help' || arg === '-h') {
			console.log(
				'Usage:\n' +
					'  node scripts/recovery/reset-2fa.mjs --db <d1-name> --email <email> [--remote]\n' +
					'  node scripts/recovery/reset-2fa.mjs --sqlite <file.sqlite> --email <email>'
			);
			process.exit(0);
		}
	}
	return out;
}

const args = parseArgs(process.argv.slice(2));
if (!args.email || !args.email.includes('@')) {
	console.error('Error: --email <valid-email> is required.');
	process.exit(1);
}
if ((!args.db && !args.sqlite) || (args.db && args.sqlite)) {
	console.error('Error: specify either --db <d1-name> or --sqlite <path>.');
	process.exit(1);
}

const escapedEmail = args.email.replace(/'/g, "''");
const now = new Date().toISOString();
const sql = [
	`DELETE FROM totp_authenticators WHERE user_id IN (SELECT id FROM user WHERE lower(email) = '${escapedEmail}');`,
	`DELETE FROM twoFactor WHERE userId IN (SELECT id FROM user WHERE lower(email) = '${escapedEmail}');`,
	`DELETE FROM session WHERE userId IN (SELECT id FROM user WHERE lower(email) = '${escapedEmail}');`,
	`UPDATE user SET twoFactorEnabled = 0, updatedAt = '${now}' WHERE lower(email) = '${escapedEmail}';`
].join(' ');

if (args.sqlite) {
	const db = new DatabaseSync(args.sqlite);
	try {
		const existing = db.prepare('SELECT id FROM user WHERE lower(email) = ?').get(args.email);
		if (!existing) {
			console.error(`No account found for ${args.email}.`);
			process.exit(1);
		}
		db.exec(sql);
		console.log(`2FA reset and sessions revoked for ${args.email}. Next login will require fresh TOTP setup.`);
	} finally {
		db.close();
	}
} else {
	const wranglerArgs = ['wrangler', 'd1', 'execute', args.db, ...(args.remote ? ['--remote'] : []), '--command', sql];
	execFileSync('npx', wranglerArgs, { stdio: 'inherit' });
	console.log(`2FA reset command executed on D1 "${args.db}" for ${args.email}.`);
}
