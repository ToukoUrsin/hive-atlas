// Day numbering and the daily shape schedule. Day 1 = 2026-12-01 (UTC).
// Difficulty follows the week: Monday and Tuesday easy, Wednesday to Friday
// medium, Saturday and Sunday hard.

export const EPOCH = Date.UTC(2026, 11, 1);
const DAY_MS = 86_400_000;
/** How long a player has to draw, from the first touch. */
export const TIME_LIMIT_MS = 30_000;

export function dayOf(ts: number): number {
  return Math.floor((ts - EPOCH) / DAY_MS) + 1;
}
export function dateOf(day: number): Date {
  return new Date(EPOCH + (day - 1) * DAY_MS);
}
export function msUntilNextDay(ts: number): number {
  return DAY_MS - ((ts - EPOCH) % DAY_MS);
}

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export function weekdayOf(day: number): string {
  return WEEKDAYS[dateOf(day).getUTCDay()]!;
}
export function labelOf(day: number): string {
  const d = dateOf(day);
  return `${WEEKDAYS[d.getUTCDay()]!.slice(0, 3)} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
}

/** 1 easy, 2 medium, 3 hard. */
export function tierOf(day: number): 1 | 2 | 3 {
  const wd = dateOf(day).getUTCDay();
  if (wd === 1 || wd === 2) return 1;
  if (wd === 0 || wd === 6) return 3;
  return 2;
}
export const TIER_NAMES = { 1: 'Easy', 2: 'Medium', 3: 'Hard' } as const;

function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Deterministic schedule: day -> shape id. Each tier cycles through its own shuffled list. */
export function makeSchedule(shapes: { id: string; tier: number }[]) {
  const lists: Record<number, string[]> = { 1: [], 2: [], 3: [] };
  for (const s of shapes) lists[s.tier]!.push(s.id);
  for (const t of [1, 2, 3]) {
    const rnd = mulberry32(1000 + t);
    const l = lists[t]!;
    for (let i = l.length - 1; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1));
      [l[i], l[j]] = [l[j]!, l[i]!];
    }
  }
  // Pinned openers: the first week shows the range of the game.
  const pinned: Record<number, string> = {};
  const cache = new Map<number, string>();
  return (day: number): string => {
    if (pinned[day]) return pinned[day]!;
    const hit = cache.get(day);
    if (hit) return hit;
    const t = tierOf(day);
    let k = 0;
    for (let d = 1; d < day; d++) if (tierOf(d) === t && !pinned[d]) k++;
    const l = lists[t]!;
    const id = l[k % l.length]!;
    cache.set(day, id);
    return id;
  };
}
