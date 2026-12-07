// Day numbering and the daily shape schedule. Day 1 = 2026-12-01 (UTC).
// Difficulty follows the week: Monday and Tuesday easy, Wednesday to Friday
// medium, Saturday and Sunday hard.

export const EPOCH = Date.UTC(2026, 11, 1);
const DAY_MS = 86_400_000;
/** How long a player has to draw, from the first touch. */
export const TIME_LIMIT_MS = 30_000;
/** Within this many points of par counts as "on par": a blob lands there too. Only a drawing that beats par by more goes into the hive. */
export const NEAR_PAR = 5;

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

function shuffled(ids: string[], seed: number): string[] {
  const rnd = mulberry32(seed);
  const l = ids.slice();
  for (let i = l.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [l[i], l[j]] = [l[j]!, l[i]!];
  }
  return l;
}

/** Each tier's shapes in a fixed shuffled order: the first 49 shapes as they were scheduled from day 1,
 *  then the shapes added on 2026-12-07 in their own shuffled order, so earlier days keep their shapes. */
function tierLists(shapes: { id: string; tier: number; added?: string }[]) {
  const lists: Record<number, string[]> = {};
  for (const t of [1, 2, 3]) {
    const first = shapes.filter((s) => s.tier === t && !s.added).map((s) => s.id);
    const added = shapes.filter((s) => s.tier === t && s.added).map((s) => s.id);
    lists[t] = [...shuffled(first, 1000 + t), ...shuffled(added, 2000 + t)];
  }
  return lists;
}

/** How many earlier days had the same tier as this one: the day's slot in its tier's list. */
function slotOf(day: number): number {
  const t = tierOf(day);
  let k = 0;
  for (let d = 1; d < day; d++) if (tierOf(d) === t) k++;
  return k;
}

/** Deterministic schedule: day -> shape id. Each tier cycles through its own shuffled list. */
export function makeSchedule(shapes: { id: string; tier: number; added?: string }[]) {
  const lists = tierLists(shapes);
  const cache = new Map<number, string>();
  return (day: number): string => {
    const hit = cache.get(day);
    if (hit) return hit;
    const l = lists[tierOf(day)]!;
    const id = l[slotOf(day) % l.length]!;
    cache.set(day, id);
    return id;
  };
}

/** The ballot for a day: up to n shapes of that day's tier, walking its list from the day's slot and
 *  skipping shapes in `used` (recent days). With nothing used, the first one is the fixed schedule's shape. */
export function makeBallot(shapes: { id: string; tier: number; added?: string }[]) {
  const lists = tierLists(shapes);
  return (day: number, used: Set<string>, n = 3): string[] => {
    const l = lists[tierOf(day)]!;
    const k = slotOf(day);
    const out: string[] = [];
    for (let i = 0; i < l.length && out.length < n; i++) {
      const id = l[(k + i) % l.length]!;
      if (!used.has(id)) out.push(id);
    }
    if (!out.length) out.push(l[k % l.length]!);
    return out;
  };
}
