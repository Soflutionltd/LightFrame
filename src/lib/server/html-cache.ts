/**
 * LIGHTFRAME — Portable HTML cache adapters (Cloudflare Edge/D1 and VPS Memory/SQLite).
 *
 * - `MemoryLruHtmlCache`: bounded in-memory LRU cache for single-process VPS / Node hosts.
 * - `DbHtmlCache`: generation-versioned SQL cache backed by any `D1Like` SQLite database
 *   (Cloudflare D1, `node:sqlite`, `better-sqlite3`, LibSQL, etc.).
 * - `LayeredHtmlCache`: composes a fast L1 cache (RAM or Edge) over a persistent L2 cache.
 */
import type { D1Like } from '#lib/db/d1-adapter.js';
import {
	MAX_STORED_BYTES,
	expireStoredPages,
	readStoredPage,
	readStoredPageWithExpiry,
	writeStoredPage,
	type StoredHeaders
} from './page-store.js';

export interface HtmlCacheEntry {
	headers: StoredHeaders;
	body: string;
	expiresAt: number;
}

export interface HtmlCacheAdapter {
	match(key: string, now?: number): Promise<HtmlCacheEntry | null>;
	put(key: string, entry: HtmlCacheEntry): Promise<boolean>;
	invalidateAll(): Promise<void>;
}

export interface MemoryLruOptions {
	/** Maximum number of cached HTML pages kept in RAM. Default: 256. */
	maxEntries?: number;
	/** Maximum total UTF-8 byte budget across all cached entries. Default: 32 MiB. */
	maxTotalBytes?: number;
	/** Maximum byte size for a single entry. Default: MAX_STORED_BYTES (1.5 MB). */
	maxEntryBytes?: number;
}

interface MemoryRecord {
	entry: HtmlCacheEntry;
	bytes: number;
}

const DEFAULT_MAX_ENTRIES = 256;
const DEFAULT_MAX_TOTAL_BYTES = 32 * 1024 * 1024;
const encoder = new TextEncoder();

function measureEntryBytes(entry: HtmlCacheEntry): number {
	return encoder.encode(entry.body).byteLength + encoder.encode(JSON.stringify(entry.headers)).byteLength;
}

/**
 * Bounded in-memory LRU HTML cache for VPS / Node deployments.
 * Not meant for multi-isolate serverless environments where isolates do not share RAM.
 */
export class MemoryLruHtmlCache implements HtmlCacheAdapter {
	private readonly maxEntries: number;
	private readonly maxTotalBytes: number;
	private readonly maxEntryBytes: number;
	private readonly store = new Map<string, MemoryRecord>();
	private totalBytes = 0;

	constructor(options: MemoryLruOptions = {}) {
		this.maxEntries = Math.max(1, options.maxEntries ?? DEFAULT_MAX_ENTRIES);
		this.maxTotalBytes = Math.max(1024, options.maxTotalBytes ?? DEFAULT_MAX_TOTAL_BYTES);
		this.maxEntryBytes = Math.max(1024, options.maxEntryBytes ?? MAX_STORED_BYTES);
	}

	get size(): number {
		return this.store.size;
	}

	get bytesUsed(): number {
		return this.totalBytes;
	}

	async match(key: string, now = Date.now()): Promise<HtmlCacheEntry | null> {
		const record = this.store.get(key);
		if (!record) return null;
		if (record.entry.expiresAt <= now) {
			this.deleteKey(key);
			return null;
		}
		// Refresh LRU recency by moving key to the end of the Map.
		this.store.delete(key);
		this.store.set(key, record);
		return record.entry;
	}

	async put(key: string, entry: HtmlCacheEntry): Promise<boolean> {
		const bytes = measureEntryBytes(entry);
		if (bytes > this.maxEntryBytes || bytes > this.maxTotalBytes) return false;

		if (this.store.has(key)) this.deleteKey(key);

		while (this.store.size >= this.maxEntries || this.totalBytes + bytes > this.maxTotalBytes) {
			const oldestKey = this.store.keys().next().value;
			if (oldestKey === undefined) break;
			this.deleteKey(oldestKey);
		}

		this.store.set(key, { entry, bytes });
		this.totalBytes += bytes;
		return true;
	}

	async invalidateAll(): Promise<void> {
		this.store.clear();
		this.totalBytes = 0;
	}

	private deleteKey(key: string): void {
		const existing = this.store.get(key);
		if (!existing) return;
		this.store.delete(key);
		this.totalBytes = Math.max(0, this.totalBytes - existing.bytes);
	}
}

/**
 * SQL-backed HTML cache working on both Cloudflare D1 and local SQLite (VPS / Node).
 */
export class DbHtmlCache implements HtmlCacheAdapter {
	private readonly db: D1Like;

	constructor(db: D1Like) {
		this.db = db;
	}

	async match(key: string, now = Date.now()): Promise<HtmlCacheEntry | null> {
		const found = await readStoredPageWithExpiry(this.db, key, now);
		if (!found.page) return null;
		return {
			headers: found.page.headers,
			body: found.page.body,
			expiresAt: found.expiresAt ?? now + 1
		};
	}

	async put(key: string, entry: HtmlCacheEntry): Promise<boolean> {
		const { generation } = await readStoredPage(this.db, key, 0);
		return writeStoredPage(this.db, {
			key,
			generation,
			headers: entry.headers,
			body: entry.body,
			expiresAt: entry.expiresAt
		});
	}

	async invalidateAll(): Promise<void> {
		await expireStoredPages(this.db);
	}
}

/**
 * Two-tier HTML cache (for example: VPS RAM LRU L1 + SQLite L2).
 * L2 hits automatically warm L1; `invalidateAll` clears both tiers.
 */
export class LayeredHtmlCache implements HtmlCacheAdapter {
	private readonly l1: HtmlCacheAdapter;
	private readonly l2: HtmlCacheAdapter;

	constructor(l1: HtmlCacheAdapter, l2: HtmlCacheAdapter) {
		this.l1 = l1;
		this.l2 = l2;
	}

	async match(key: string, now = Date.now()): Promise<HtmlCacheEntry | null> {
		const fast = await this.l1.match(key, now);
		if (fast) return fast;
		const slow = await this.l2.match(key, now);
		if (slow) await this.l1.put(key, slow);
		return slow;
	}

	async put(key: string, entry: HtmlCacheEntry): Promise<boolean> {
		const [l1Ok, l2Ok] = await Promise.all([this.l1.put(key, entry), this.l2.put(key, entry)]);
		return l1Ok || l2Ok;
	}

	async invalidateAll(): Promise<void> {
		await Promise.all([this.l1.invalidateAll(), this.l2.invalidateAll()]);
	}
}
