// Prints the recap comment for a day after a few plays on an in-memory store.
import { memStore } from '../src/preview/memstore';
import { recapText, submit } from '../src/server/core/game';

const st = memStore();
const now = Date.UTC(2026, 11, 6, 12);
const oval = (k: number) => [Array.from({ length: 41 }, (_, i) => {
  const t = (i / 40) * 2 * Math.PI;
  return [0.5 + 0.45 * Math.cos(t) * (1 + 0.1 * k * Math.sin(3 * t)), 0.5 + 0.45 * Math.sin(t)];
})];
for (let k = 0; k < 4; k++) {
  const r = await submit(st, now, 'u' + k, 'player' + k, { day: 6, strokes: oval(k), ms: 9000 });
  console.log('submit', k, JSON.stringify(r).slice(0, 80));
}
console.log(await recapText(st, 7));
