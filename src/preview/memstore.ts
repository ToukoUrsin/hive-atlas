// In-memory Store for the web preview server and the measurement script.
import { CELLS } from '../shared/geo';
import type { Store } from '../server/core/game';

export function memStore(): Store & { dump(): unknown } {
  const kv = new Map<string, string>();
  const hashes = new Map<string, Map<string, string>>();
  const zsets = new Map<string, Map<string, number>>();
  const counts = new Map<string, Uint16Array>();
  const h = (k: string) => hashes.get(k) ?? (hashes.set(k, new Map()), hashes.get(k)!);
  const z = (k: string) => zsets.get(k) ?? (zsets.set(k, new Map()), zsets.get(k)!);
  return {
    async get(k) { return kv.get(k) ?? null; },
    async set(k, v) { kv.set(k, v); },
    async incrBy(k, n) { const v = Number(kv.get(k) ?? 0) + n; kv.set(k, String(v)); return v; },
    async hGet(k, f) { return h(k).get(f) ?? null; },
    async hSet(k, vals) { for (const [f, v] of Object.entries(vals)) h(k).set(f, v); },
    async hSetNX(k, f, v) { if (h(k).has(f)) return 0; h(k).set(f, v); return 1; },
    async hMGet(k, fs) { return fs.map((f) => h(k).get(f) ?? null); },
    async hGetAll(k) { return Object.fromEntries(h(k)); },
    async hIncrBy(k, f, n) { const v = Number(h(k).get(f) ?? 0) + n; h(k).set(f, String(v)); return v; },
    async zAdd(k, ...m) { for (const x of m) z(k).set(x.member, x.score); },
    async zRange(k, a, b, o) {
      const arr = [...z(k).entries()].map(([member, score]) => ({ member, score })).sort((p, q) => p.score - q.score);
      if (o?.reverse) arr.reverse();
      return arr.slice(a, b + 1);
    },
    async addCounts(k, cells) {
      const c = counts.get(k) ?? new Uint16Array(CELLS);
      for (const i of cells) c[i] = Math.min(65535, c[i]! + 1);
      counts.set(k, c);
    },
    async getCounts(k) { return counts.get(k)?.slice() ?? new Uint16Array(CELLS); },
    dump() { return { kv: kv.size, hashes: hashes.size }; },
  };
}
