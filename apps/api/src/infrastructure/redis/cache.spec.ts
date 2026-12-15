// The lease primitives (docs/12-planning/atm-map-zones.md §5.1, DM-47): taken in one atomic step
// that always carries its TTL, and released only by the holder. Runs on the in-memory cache the
// test environment uses; the Redis implementation is the same contract in one `SET … NX EX` and one
// compare-and-delete script.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MemoryCache, parseServerVersion } from './cache';

afterEach(() => {
  vi.useRealTimers();
});

describe('setIfAbsent / delIfValue', () => {
  it('takes a free key once, and refuses it while it is held', async () => {
    const cache = new MemoryCache();
    expect(await cache.setIfAbsent('lock:x', 'run-a', 60)).toBe(true);
    expect(await cache.setIfAbsent('lock:x', 'run-b', 60)).toBe(false);
    expect(await cache.get('lock:x')).toBe('run-a');
  });

  it('frees itself when its TTL ends, so a holder that dies cannot keep it', async () => {
    vi.useFakeTimers();
    const cache = new MemoryCache();
    expect(await cache.setIfAbsent('lock:x', 'run-a', 60)).toBe(true);
    vi.advanceTimersByTime(60_001);
    expect(await cache.setIfAbsent('lock:x', 'run-b', 60)).toBe(true);
    expect(await cache.get('lock:x')).toBe('run-b');
  });

  it('a release deletes only the holder’s own value — never a successor’s', async () => {
    const cache = new MemoryCache();
    await cache.setIfAbsent('lock:x', 'run-a', 60);
    await cache.delIfValue('lock:x', 'run-b');
    expect(await cache.get('lock:x')).toBe('run-a');
    await cache.delIfValue('lock:x', 'run-a');
    expect(await cache.get('lock:x')).toBeNull();
  });
});

describe('serverVersion', () => {
  it('reads the Redis version out of an INFO server reply', () => {
    const info =
      '# Server\r\nredis_version:7.2.4\r\nredis_git_sha1:00000000\r\nredis_mode:standalone\r\n';
    expect(parseServerVersion(info)).toBe('7.2.4');
  });

  it('reads a Valkey server too', () => {
    expect(parseServerVersion('# Server\r\nvalkey_version:8.0.1\r\n')).toBe('8.0.1');
  });

  it('is null when the reply names no version', () => {
    expect(parseServerVersion('# Server\r\nredis_mode:standalone\r\n')).toBeNull();
  });

  it('is null on the in-memory cache the tests run on', async () => {
    expect(await new MemoryCache().serverVersion()).toBeNull();
  });
});
