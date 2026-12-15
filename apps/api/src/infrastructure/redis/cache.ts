// Key-value cache behind a small interface: Redis in dev/staging/production,
// in-memory in tests (keeps the suite hermetic — no Redis dependency).
import { Redis } from 'ioredis';
import { env, isTest } from '../config/env';
import { logger } from '../logging/logger';

export interface KeyValueCache {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlSeconds?: number): Promise<void>;
  del(...keys: string[]): Promise<void>;
  delByPrefix(prefix: string): Promise<void>;
  /** Atomic increment used by the rate limiter; sets TTL on first hit. */
  incrWithTtl(key: string, ttlSeconds: number): Promise<{ count: number; ttl: number }>;
  /**
   * A lease: one atomic `SET key value NX EX ttl`. True when this call took the key; the key never
   * exists without its TTL, so a holder that dies cannot keep it.
   */
  setIfAbsent(key: string, value: string, ttlSeconds: number): Promise<boolean>;
  /** Releases a lease: deletes the key only while it still holds `value` (compare-and-delete). */
  delIfValue(key: string, value: string): Promise<void>;
  /**
   * Reads and deletes in one step (`GETDEL`): of two callers racing for the same key, exactly one
   * gets the value. What a single-use challenge needs — a get then a del would let both win.
   */
  take(key: string): Promise<string | null>;
  /**
   * The server's version as its `INFO server` reports it (Redis or Valkey), for the software page
   * (/system/stack). Null when it cannot be read — never throws. The in-memory cache has none.
   */
  serverVersion(): Promise<string | null>;
  close(): Promise<void>;
}

/** Pure: `redis_version:7.2.4` (or Valkey's `valkey_version:`) out of an `INFO server` reply. */
export const parseServerVersion = (info: string): string | null =>
  /^(?:redis_version|valkey_version):(\S+)/m.exec(info)?.[1] ?? null;

/** Compare-and-delete in one step, so a lease that expired and was retaken is never dropped. */
const DEL_IF_VALUE_SCRIPT =
  "if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end";

class RedisCache implements KeyValueCache {
  private readonly client: Redis;

  constructor(url: string) {
    this.client = new Redis(url, { maxRetriesPerRequest: 2, lazyConnect: false });
    this.client.on('error', (error) => logger.error({ err: error }, 'redis error'));
  }

  get raw(): Redis {
    return this.client;
  }

  async get(key: string): Promise<string | null> {
    return this.client.get(key);
  }

  async set(key: string, value: string, ttlSeconds?: number): Promise<void> {
    if (ttlSeconds === undefined) await this.client.set(key, value);
    else await this.client.set(key, value, 'EX', ttlSeconds);
  }

  async del(...keys: string[]): Promise<void> {
    if (keys.length > 0) await this.client.del(...keys);
  }

  async delByPrefix(prefix: string): Promise<void> {
    let cursor = '0';
    do {
      const [next, keys] = await this.client.scan(cursor, 'MATCH', `${prefix}*`, 'COUNT', 200);
      cursor = next;
      if (keys.length > 0) await this.client.del(...keys);
    } while (cursor !== '0');
  }

  async incrWithTtl(key: string, ttlSeconds: number): Promise<{ count: number; ttl: number }> {
    const count = await this.client.incr(key);
    if (count === 1) await this.client.expire(key, ttlSeconds);
    const ttl = await this.client.ttl(key);
    return { count, ttl: ttl > 0 ? ttl : ttlSeconds };
  }

  async setIfAbsent(key: string, value: string, ttlSeconds: number): Promise<boolean> {
    return (await this.client.set(key, value, 'EX', ttlSeconds, 'NX')) === 'OK';
  }

  async delIfValue(key: string, value: string): Promise<void> {
    await this.client.eval(DEL_IF_VALUE_SCRIPT, 1, key, value);
  }

  async take(key: string): Promise<string | null> {
    return this.client.getdel(key);
  }

  async serverVersion(): Promise<string | null> {
    try {
      return parseServerVersion(await this.client.info('server'));
    } catch {
      return null;
    }
  }

  async close(): Promise<void> {
    await this.client.quit();
  }
}

interface MemoryEntry {
  value: string;
  expiresAt: number | null;
}

export class MemoryCache implements KeyValueCache {
  private readonly store = new Map<string, MemoryEntry>();

  private live(key: string): MemoryEntry | undefined {
    const entry = this.store.get(key);
    if (entry === undefined) return undefined;
    if (entry.expiresAt !== null && entry.expiresAt <= Date.now()) {
      this.store.delete(key);
      return undefined;
    }
    return entry;
  }

  async get(key: string): Promise<string | null> {
    return this.live(key)?.value ?? null;
  }

  async set(key: string, value: string, ttlSeconds?: number): Promise<void> {
    this.store.set(key, {
      value,
      expiresAt: ttlSeconds === undefined ? null : Date.now() + ttlSeconds * 1000,
    });
  }

  async del(...keys: string[]): Promise<void> {
    for (const key of keys) this.store.delete(key);
  }

  async delByPrefix(prefix: string): Promise<void> {
    for (const key of this.store.keys()) {
      if (key.startsWith(prefix)) this.store.delete(key);
    }
  }

  async incrWithTtl(key: string, ttlSeconds: number): Promise<{ count: number; ttl: number }> {
    const entry = this.live(key);
    const count = entry === undefined ? 1 : Number(entry.value) + 1;
    const expiresAt = entry?.expiresAt ?? Date.now() + ttlSeconds * 1000;
    this.store.set(key, { value: String(count), expiresAt });
    return { count, ttl: Math.max(1, Math.ceil((expiresAt - Date.now()) / 1000)) };
  }

  async setIfAbsent(key: string, value: string, ttlSeconds: number): Promise<boolean> {
    if (this.live(key) !== undefined) return false;
    this.store.set(key, { value, expiresAt: Date.now() + ttlSeconds * 1000 });
    return true;
  }

  async delIfValue(key: string, value: string): Promise<void> {
    if (this.live(key)?.value === value) this.store.delete(key);
  }

  async take(key: string): Promise<string | null> {
    const value = this.live(key)?.value ?? null;
    this.store.delete(key);
    return value;
  }

  /** No server behind it — the software page reads Redis as "version not reported". */
  async serverVersion(): Promise<string | null> {
    return null;
  }

  async close(): Promise<void> {
    this.store.clear();
  }
}

let cacheInstance: KeyValueCache | null = null;

export const getCache = (): KeyValueCache => {
  if (cacheInstance === null) {
    cacheInstance = isTest ? new MemoryCache() : new RedisCache(env.REDIS_URL);
  }
  return cacheInstance;
};

export const closeCache = async (): Promise<void> => {
  if (cacheInstance !== null) {
    await cacheInstance.close();
    cacheInstance = null;
  }
};
