import { describe, expect, it } from 'vitest';
import {
	AI_PROVIDER_META,
	detectProviderFromApiKey,
	estimateTokenCostUsd,
	isAiChatProvider,
	isAiKeyProvider,
	isValidModelId,
	maskApiKeyHint,
	modelDisplayLabel,
	presetsForProvider,
	resolveModelId
} from './models.js';

describe('ai/models', () => {
	it('exposes Anthropic presets including Opus 5.5 and Fable 5.2', () => {
		const ids = presetsForProvider('anthropic').map((preset) => preset.id);
		expect(ids).toContain('claude-haiku-5-5');
		expect(ids).toContain('claude-sonnet-5-5');
		expect(ids).toContain('claude-opus-5-5');
		expect(ids).toContain('claude-fable-5-2');
	});

	it('exposes OpenRouter and Gemini providers with official key URLs', () => {
		expect(isAiChatProvider('openrouter')).toBe(true);
		expect(isAiChatProvider('gemini')).toBe(true);
		expect(isAiKeyProvider('openrouter')).toBe(true);
		expect(isAiKeyProvider('workers-ai')).toBe(false);
		expect(AI_PROVIDER_META.openrouter.supportsOAuth).toBe(true);
		expect(AI_PROVIDER_META.anthropic.consoleKeysUrl).toBe('https://platform.claude.com/keys/api-keys');
		expect(AI_PROVIDER_META.openai.consoleKeysUrl).toBe('https://platform.openai.com/api-keys');
		expect(AI_PROVIDER_META.gemini.consoleKeysUrl).toBe('https://aistudio.google.com/apikey');
	});

	it('accepts custom model identifiers and falls back to economical provider defaults when empty', () => {
		expect(resolveModelId('anthropic', 'claude-fable-5-2')).toBe('claude-fable-5-2');
		expect(resolveModelId('anthropic', 'claude-opus-6-0')).toBe('claude-opus-6-0');
		expect(resolveModelId('anthropic', '')).toBe('claude-haiku-5-5');
		expect(resolveModelId('openai', null)).toBe('gpt-5.4-nano');
		expect(resolveModelId('openrouter', '')).toBe('google/gemini-2.5-flash');
		expect(resolveModelId('gemini', '')).toBe('gemini-2.5-flash-lite');
		expect(isValidModelId('claude-opus-5-5')).toBe(true);
		expect(isValidModelId('anthropic/claude-sonnet-4.5:free')).toBe(true);
		expect(isValidModelId('bad model with spaces')).toBe(false);
		expect(isAiChatProvider('anthropic')).toBe(true);
		expect(isAiChatProvider('unknown')).toBe(false);
	});

	it('displays preset labels or falls back to raw custom model id', () => {
		expect(modelDisplayLabel('anthropic', 'claude-opus-5-5')).toBe('Claude Opus 5.5');
		expect(modelDisplayLabel('anthropic', 'claude-custom-preview')).toBe('claude-custom-preview');
	});

	it('estimates token costs from official list rates including prompt caching discounts', () => {
		// 100k input + 10k output on claude-opus-5-5 ($4/$20 per MTok) = $0.40 + $0.20 = $0.60
		expect(estimateTokenCostUsd('claude-opus-5-5', 100_000, 10_000)).toBeCloseTo(0.6, 5);
		// claude-sonnet-5-5 ($2/$10, cache read 0.05x = $0.10/MTok, cache write 1.25x = $2.50/MTok):
		// 1k uncached ($0.002) + 100k cache read ($0.01) + 10k cache write ($0.025) + 1k out ($0.01) = $0.047
		expect(
			estimateTokenCostUsd('claude-sonnet-5-5', 1_000, 1_000, {
				cacheReadTokens: 100_000,
				cacheWriteTokens: 10_000
			})
		).toBeCloseTo(0.047, 6);
		// claude-haiku-5-5 ($0.10/$0.50, cache read 0.1x = $0.01/MTok):
		// 500 uncached ($0.00005) + 10k cache read ($0.0001) + 200 out ($0.0001) = $0.00025
		expect(
			estimateTokenCostUsd('claude-haiku-5-5', 500, 200, { cacheReadTokens: 10_000 })
		).toBeCloseTo(0.00025, 6);
		expect(estimateTokenCostUsd('unknown-model', 10_000, 1_000)).toBe(0);
	});

	it('detects provider from official API key prefixes and masks key hints safely', () => {
		expect(detectProviderFromApiKey('sk-ant-api03-abcdef123456')).toBe('anthropic');
		expect(detectProviderFromApiKey('sk-or-v1-0123456789abcdef')).toBe('openrouter');
		expect(detectProviderFromApiKey('sk-proj-0123456789abcdef')).toBe('openai');
		expect(detectProviderFromApiKey('AIzaSyD1234567890abcdef')).toBe('gemini');
		expect(detectProviderFromApiKey('random-short')).toBeNull();
		expect(maskApiKeyHint('sk-ant-api03-1234567890abcd')).toBe('sk-ant…abcd');
		expect(maskApiKeyHint('')).toBe('');
	});
});
