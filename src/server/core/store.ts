import { redis } from '@devvit/web/server';
import { CELLS } from '../../shared/geo';
import type { Store } from './game';

/** Devvit Redis behind the game's Store interface. Hive counters are a bitfield of u16 cells. */
export const store: Store = {
  get: (k) => redis.get(k),
  set: (k, v) => redis.set(k, v),
  incrBy: (k, n) => redis.incrBy(k, n),
  hGet: (k, f) => redis.hGet(k, f),
  hSet: (k, v) => redis.hSet(k, v),
  hSetNX: (k, f, v) => redis.hSetNX(k, f, v),
  hMGet: (k, f) => redis.hMGet(k, f),
  hGetAll: (k) => redis.hGetAll(k),
  hIncrBy: (k, f, n) => redis.hIncrBy(k, f, n),
  zAdd: (k, ...m) => redis.zAdd(k, ...m),
  zRange: (k, a, b, o) => redis.zRange(k, a, b, o),
  async addCounts(key, cells) {
    const CHUNK = 400;
    const jobs: Promise<unknown>[] = [];
    for (let i = 0; i < cells.length; i += CHUNK) {
      const args: (string | number)[] = ['overflow', 'sat'];
      for (const c of cells.slice(i, i + CHUNK)) args.push('incrBy', 'u16', `#${c}`, 1);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      jobs.push((redis.bitfield as any)(key, ...args));
    }
    await Promise.all(jobs);
  },
  async getCounts(key) {
    const out = new Uint16Array(CELLS);
    const buf = await redis.getBuffer(key);
    if (!buf) return out;
    for (let i = 0; i < CELLS && 2 * i + 1 < buf.length; i++) out[i] = (buf[2 * i]! << 8) | buf[2 * i + 1]!;
    return out;
  },
};
