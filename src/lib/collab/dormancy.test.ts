import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Dormancy, HIDDEN_SLEEP_MS, IDLE_SLEEP_MS, type DormancyEnv } from './dormancy';

function setup() {
	const win = Object.assign(new EventTarget(), { location: { origin: 'https://site.test' } });
	const doc = Object.assign(new EventTarget(), { visibilityState: 'visible' as DocumentVisibilityState });
	const env = { window: win, document: doc, now: () => Date.now() } as unknown as DormancyEnv;
	const hooks = { sleep: vi.fn(), wake: vi.fn() };
	const dormancy = new Dormancy(hooks, env);
	const setVisibility = (state: DocumentVisibilityState) => {
		doc.visibilityState = state;
		doc.dispatchEvent(new Event('visibilitychange'));
	};
	return { win, dormancy, hooks, setVisibility };
}

describe('Dormancy', () => {
	beforeEach(() => vi.useFakeTimers());
	afterEach(() => vi.useRealTimers());

	it('sleeps after five minutes without any gesture, wakes on the next one', () => {
		const { win, dormancy, hooks } = setup();
		dormancy.start();
		vi.advanceTimersByTime(IDLE_SLEEP_MS - 60_000);
		expect(hooks.sleep).not.toHaveBeenCalled();
		vi.advanceTimersByTime(60_000);
		expect(hooks.sleep).toHaveBeenCalledOnce();
		win.dispatchEvent(new Event('pointermove'));
		expect(hooks.wake).toHaveBeenCalledOnce();
		expect(dormancy.asleep).toBe(false);
		dormancy.stop();
	});

	it('a gesture keeps the tab awake', () => {
		const { win, dormancy, hooks } = setup();
		dormancy.start();
		vi.advanceTimersByTime(IDLE_SLEEP_MS - 30_000);
		win.dispatchEvent(new Event('keydown'));
		vi.advanceTimersByTime(IDLE_SLEEP_MS - 30_000);
		expect(hooks.sleep).not.toHaveBeenCalled();
		dormancy.stop();
	});

	it('sleeps once hidden for a while, not on a quick tab switch, wakes when shown', () => {
		const { dormancy, hooks, setVisibility } = setup();
		dormancy.start();
		setVisibility('hidden');
		vi.advanceTimersByTime(HIDDEN_SLEEP_MS - 1_000);
		setVisibility('visible');
		vi.advanceTimersByTime(HIDDEN_SLEEP_MS);
		expect(hooks.sleep).not.toHaveBeenCalled();
		setVisibility('hidden');
		vi.advanceTimersByTime(HIDDEN_SLEEP_MS);
		expect(hooks.sleep).toHaveBeenCalledOnce();
		setVisibility('visible');
		expect(hooks.wake).toHaveBeenCalledOnce();
		dormancy.stop();
	});

	it('a hidden tab is not woken by a message', () => {
		const { win, dormancy, hooks, setVisibility } = setup();
		dormancy.start();
		setVisibility('hidden');
		vi.advanceTimersByTime(HIDDEN_SLEEP_MS);
		win.dispatchEvent(new MessageEvent('message', { origin: 'https://site.test', data: { type: 'lf:hover' } }));
		expect(hooks.wake).not.toHaveBeenCalled();
		dormancy.stop();
	});

	it('counts gestures from the preview frame, ignores other origins and passive messages', () => {
		const { win, dormancy, hooks } = setup();
		dormancy.start();
		vi.advanceTimersByTime(IDLE_SLEEP_MS);
		expect(hooks.sleep).toHaveBeenCalledOnce();
		win.dispatchEvent(new MessageEvent('message', { origin: 'https://elsewhere.test', data: { type: 'lf:hover' } }));
		win.dispatchEvent(new MessageEvent('message', { origin: 'https://site.test', data: { type: 'lf:device-page' } }));
		expect(hooks.wake).not.toHaveBeenCalled();
		win.dispatchEvent(new MessageEvent('message', { origin: 'https://site.test', data: { type: 'lf:text' } }));
		expect(hooks.wake).toHaveBeenCalledOnce();
		dormancy.stop();
	});

	it('stop removes every listener and timer', () => {
		const { win, dormancy, hooks } = setup();
		dormancy.start();
		dormancy.stop();
		vi.advanceTimersByTime(IDLE_SLEEP_MS * 2);
		win.dispatchEvent(new Event('pointerdown'));
		expect(hooks.sleep).not.toHaveBeenCalled();
		expect(hooks.wake).not.toHaveBeenCalled();
	});
});
