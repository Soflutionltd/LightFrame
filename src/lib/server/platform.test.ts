import { afterEach, describe, expect, it, vi } from 'vitest';
import { getEdgeCache, getEnvString, hasEdgeCache, runInBackground } from './platform.js';

describe('platform', () => {
	const originalEnvValue = process.env.LF_TEST_PLATFORM_KEY;

	afterEach(() => {
		if (originalEnvValue === undefined) delete process.env.LF_TEST_PLATFORM_KEY;
		else process.env.LF_TEST_PLATFORM_KEY = originalEnvValue;
	});

	it('reads explicit bindings without falling through to process.env', () => {
		process.env.LF_TEST_PLATFORM_KEY = 'from-node';
		expect(getEnvString('LF_TEST_PLATFORM_KEY', { LF_TEST_PLATFORM_KEY: ' explicit ' })).toBe('explicit');
		expect(getEnvString('LF_TEST_PLATFORM_KEY', {})).toBe('');
	});

	it('falls back to process.env on Node / VPS when bindings are omitted', () => {
		process.env.LF_TEST_PLATFORM_KEY = ' vps-value ';
		expect(getEnvString('LF_TEST_PLATFORM_KEY')).toBe('vps-value');
	});

	it('returns null safely when Workers caches.default is unavailable', () => {
		expect(getEdgeCache()).toBeNull();
		expect(hasEdgeCache()).toBe(false);
	});

	it('handles rejected background tasks without throwing unhandled rejections', async () => {
		const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
		runInBackground(Promise.reject(new Error('boom')));
		await new Promise((resolve) => setTimeout(resolve, 10));
		expect(spy).toHaveBeenCalled();
		spy.mockRestore();
	});
});
