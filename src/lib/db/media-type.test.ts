import { describe, expect, it } from 'vitest';
import { detectMediaType, mediaSecurityHeaders } from './media-type';

const bytes = (...parts: Array<string | number[]>) =>
	new Uint8Array(parts.flatMap((part) => (typeof part === 'string' ? [...part].map((char) => char.charCodeAt(0)) : part)));
const text = (value: string) => new TextEncoder().encode(value);

describe('detectMediaType', () => {
	it.each([
		[bytes([0xff, 0xd8, 0xff, 0xe0]), 'image/jpeg', 'jpg'],
		[bytes([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), 'image/png', 'png'],
		[bytes('GIF89a'), 'image/gif', 'gif'],
		[bytes('RIFF', [0, 0, 0, 0], 'WEBPVP8 '), 'image/webp', 'webp'],
		[bytes([0, 0, 0, 0x1c], 'ftypavif'), 'image/avif', 'avif'],
		[bytes([0, 0, 0, 0x18], 'ftypmp42'), 'video/mp4', 'mp4'],
		[bytes([0, 0, 0, 0x14], 'ftypqt  '), 'video/quicktime', 'mov'],
		[bytes([0x1a, 0x45, 0xdf, 0xa3]), 'video/webm', 'webm'],
		[bytes('%PDF-1.7'), 'application/pdf', 'pdf'],
		[text('<?xml version="1.0"?>\n<!-- logo -->\n<svg xmlns="http://www.w3.org/2000/svg"></svg>'), 'image/svg+xml', 'svg']
	])('reconnaît %#', (input, type, ext) => {
		expect(detectMediaType(input)).toEqual({ type, ext });
	});

	it('refuse HTML, script et inconnu, quel que soit le nom ou le type annoncé', () => {
		expect(detectMediaType(text('<!doctype html><script>fetch("/api/keys")</script>'))).toBeNull();
		expect(detectMediaType(text('<html><svg></svg></html>'))).toBeNull();
		expect(detectMediaType(text('alert(1)'))).toBeNull();
		expect(detectMediaType(bytes([0, 0, 0, 0x18], 'ftypheic'))).toBeNull();
		expect(detectMediaType(new Uint8Array([1, 2, 3]))).toBeNull();
	});
});

describe('mediaSecurityHeaders', () => {
	it('bac à sable sans script pour images et SVG', () => {
		expect(mediaSecurityHeaders('image/svg+xml')['content-security-policy']).toContain('sandbox');
		expect(mediaSecurityHeaders('image/svg+xml')['content-security-policy']).toContain("default-src 'none'");
		expect(mediaSecurityHeaders('image/webp')['content-disposition']).toBeUndefined();
	});

	it('téléchargement forcé pour un type ancien non média', () => {
		expect(mediaSecurityHeaders('text/html; charset=utf-8')).toMatchObject({ 'content-disposition': 'attachment' });
		expect(mediaSecurityHeaders(undefined)).toMatchObject({ 'content-disposition': 'attachment' });
	});

	it('PDF lisible dans la visionneuse du navigateur', () => {
		expect(mediaSecurityHeaders('application/pdf')).toEqual({});
	});
});
