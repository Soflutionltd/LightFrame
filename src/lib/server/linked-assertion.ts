/**
 * LIGHTFRAME — Short-lived HMAC-SHA256 assertion for MCP-to-satellite calls (`X-LightFrame-Assertion`).
 *
 * When an external AI assistant calls a satellite Worker tool via `/mcp`, there is no browser cookie.
 * LightFrame signs a short-lived assertion with its own `BETTER_AUTH_SECRET` and attaches it in
 * `X-LightFrame-Assertion`. The satellite simply forwards that header to `GET /api/linked/session`:
 * LightFrame verifies the signature, expiration, site grant, and real site role. No shared secret is
 * required on the satellite Worker.
 */

export const LINKED_ASSERTION_HEADER = 'x-lightframe-assertion';
export const DEFAULT_ASSERTION_TTL_SECONDS = 30;
const MAX_ASSERTION_TTL_SECONDS = 120;
const DOMAIN_TAG = 'lightframe-linked-assertion-v1';

export interface LinkedAssertionPayload {
	v: 1;
	sub: string;
	email: string | null;
	siteId: string;
	clientId: string;
	iat: number;
	exp: number;
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function toBase64Url(bytes: Uint8Array): string {
	let binary = '';
	for (let i = 0; i < bytes.length; i += 1) {
		binary += String.fromCharCode(bytes[i]!);
	}
	return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(value: string): Uint8Array | null {
	if (!value || !/^[A-Za-z0-9_-]+$/.test(value)) return null;
	const padded = value.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (value.length % 4)) % 4);
	try {
		const binary = atob(padded);
		const out = new Uint8Array(binary.length);
		for (let i = 0; i < binary.length; i += 1) {
			out[i] = binary.charCodeAt(i);
		}
		return out;
	} catch {
		return null;
	}
}

function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
	if (a.length !== b.length) return false;
	let diff = 0;
	for (let i = 0; i < a.length; i += 1) {
		diff |= a[i]! ^ b[i]!;
	}
	return diff === 0;
}

async function importHmacKey(secret: string): Promise<CryptoKey> {
	return crypto.subtle.importKey(
		'raw',
		encoder.encode(`${DOMAIN_TAG}:${secret}`),
		{ name: 'HMAC', hash: 'SHA-256' },
		false,
		['sign']
	);
}

async function computeMac(data: string, secret: string): Promise<Uint8Array> {
	const key = await importHmacKey(secret);
	const sig = await crypto.subtle.sign('HMAC', key, encoder.encode(data));
	return new Uint8Array(sig);
}

export async function signLinkedAssertion(
	input: {
		userId: string;
		email: string | null;
		siteId: string;
		clientId: string;
	},
	secret: string,
	options: { ttlSeconds?: number; nowMs?: number } = {}
): Promise<string> {
	if (!secret) throw new Error('Cannot sign linked assertion without a secret.');
	const nowSec = Math.floor((options.nowMs ?? Date.now()) / 1000);
	const ttl = Math.max(1, Math.min(MAX_ASSERTION_TTL_SECONDS, Math.floor(options.ttlSeconds ?? DEFAULT_ASSERTION_TTL_SECONDS)));
	const payload: LinkedAssertionPayload = {
		v: 1,
		sub: input.userId,
		email: input.email,
		siteId: input.siteId,
		clientId: input.clientId,
		iat: nowSec,
		exp: nowSec + ttl
	};
	const encodedPayload = toBase64Url(encoder.encode(JSON.stringify(payload)));
	const mac = await computeMac(encodedPayload, secret);
	return `${encodedPayload}.${toBase64Url(mac)}`;
}

export async function verifyLinkedAssertion(
	token: string,
	secret: string,
	nowMs = Date.now()
): Promise<LinkedAssertionPayload | null> {
	if (!token || !secret || token.length > 2048) return null;
	const dotIdx = token.indexOf('.');
	if (dotIdx <= 0 || token.indexOf('.', dotIdx + 1) !== -1) return null;

	const encodedPayload = token.slice(0, dotIdx);
	const encodedSig = token.slice(dotIdx + 1);
	const providedSig = fromBase64Url(encodedSig);
	if (!providedSig || providedSig.length !== 32) return null;

	const expectedSig = await computeMac(encodedPayload, secret);
	if (!constantTimeEqual(providedSig, expectedSig)) return null;

	const rawBytes = fromBase64Url(encodedPayload);
	if (!rawBytes) return null;

	let parsed: unknown;
	try {
		parsed = JSON.parse(decoder.decode(rawBytes));
	} catch {
		return null;
	}
	if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
	const obj = parsed as Record<string, unknown>;
	if (
		obj.v !== 1 ||
		typeof obj.sub !== 'string' ||
		!obj.sub ||
		(obj.email !== null && typeof obj.email !== 'string') ||
		typeof obj.siteId !== 'string' ||
		!obj.siteId ||
		typeof obj.clientId !== 'string' ||
		!obj.clientId ||
		typeof obj.iat !== 'number' ||
		typeof obj.exp !== 'number'
	) {
		return null;
	}

	const nowSec = Math.floor(nowMs / 1000);
	if (obj.exp < nowSec || obj.iat > nowSec + 5 || obj.exp - obj.iat > MAX_ASSERTION_TTL_SECONDS) {
		return null;
	}

	return {
		v: 1,
		sub: obj.sub,
		email: obj.email,
		siteId: obj.siteId,
		clientId: obj.clientId,
		iat: obj.iat,
		exp: obj.exp
	};
}
