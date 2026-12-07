// Measures every number the README and the video use, and checks the game's invariants.
// Build + run: npx vite build -c vite.node.config.ts && node web/measure.mjs > numbers.json
import { CELLS, MIN_FILL, corners, fillOf, boxMask, decodeStrokes, drawingMask, encodeStrokes, fromB64, normalize, ovalMask, scoreOf, scoreParts, toB64, type Stroke } from '../src/shared/geo';
import { MIN_CORNERS, SHAPES, VOTE_FROM, inHive, parOf, places, recapText, rescoreAll, shapeForDay, start, submit, targetMask, dayState, vote } from '../src/server/core/game';
import { EPOCH, TIME_LIMIT_MS, tierOf } from '../src/shared/days';
import filmDrawing from './film-drawing.json';
import { memStore } from '../src/preview/memstore';

const checks: { name: string; ok: boolean; detail?: string }[] = [];
const check = (name: string, ok: boolean, detail?: string) => checks.push(detail === undefined ? { name, ok } : { name, ok, detail });

const OVAL = ovalMask();
const BOX = boxMask();
const perShape = SHAPES.map((s) => {
  const t = targetMask(s);
  const trace: Stroke[] = s.parts.flatMap((p) => [p.outer.map(([x, y]) => [x / s.w, y / s.h] as [number, number])]);
  const perfect = scoreOf(drawingMask(trace)!, t);
  const ovalParts = scoreParts(OVAL, t);
  const p = parOf(s);
  return { id: s.id, name: s.name, tier: s.tier, aspect: +(s.w / s.h).toFixed(3), cells: t.reduce((a, b) => a + b, 0), oval: scoreOf(OVAL, t), box: scoreOf(BOX, t), ovalArea: ovalParts.area, ovalOutline: ovalParts.outline, par: p.par, parKind: p.parKind, perfectTrace: perfect };
});

for (const r of perShape) check(`perfect trace of ${r.id} scores >= 90`, r.perfectTrace >= 90, String(r.perfectTrace));

// Round trip of the compact stroke encoding.
const sample: Stroke[] = [[[0, 0], [0.5, 0.2], [1, 1], [0.2, 0.9]]];
const rt = decodeStrokes(fromB64(toB64(encodeStrokes(sample))));
check('stroke encoding round trip within 1/255', rt[0]!.every((p, i) => Math.abs(p[0] - sample[0]![i]![0]) < 0.005 && Math.abs(p[1] - sample[0]![i]![1]) < 0.005));
const loop: Stroke[] = [Array.from({ length: 50 }, (_, i) => [0.5 + 0.4 * Math.cos((i / 49) * 2 * Math.PI), 0.5 + 0.4 * Math.sin((i / 49) * 2 * Math.PI)] as [number, number])];
check('closed loop survives encoding', decodeStrokes(fromB64(toB64(encodeStrokes(loop))))[0]!.length >= 12);
check('dots and tiny drawings are rejected', normalize([[[0.5, 0.5], [0.501, 0.5]]]) === null);

// Store-level behaviour with the in-memory store.
const st = memStore();
const now = EPOCH + 9 * 86_400_000 + 3_600_000; // day 10
const s10 = shapeForDay(10);
const square: Stroke[] = [[[0.1, 0.1], [0.9, 0.1], [0.9, 0.9], [0.1, 0.9], [0.1, 0.1]]];
const a = await submit(st, now, 'u1', 'alice', { day: 10, strokes: square, ms: 1000 });
const b = await submit(st, now, 'u1', 'alice', { day: 10, strokes: [[[0, 0], [1, 0], [1, 1]]], ms: 1000 });
check('double submit keeps the first play', a.ok && b.ok && a.state.you!.score === b.state.you!.score && b.state.players === 1);
check('square scores the box baseline', a.ok && a.state.you!.score === scoreOf(BOX, targetMask(s10)));
check('future day rejected', !(await submit(st, now, 'u2', 'bob', { day: 11, strokes: square, ms: 1 })).ok);
check('logged-out submit rejected', !(await submit(st, now, null, null, { day: 10, strokes: square, ms: 1 })).ok);
check('empty drawing rejected', !(await submit(st, now, 'u3', 'c', { day: 10, strokes: [], ms: 1 })).ok);
check('garbage input rejected', !(await submit(st, now, 'u3', 'c', { day: 10, strokes: [[['x', 1]]], ms: 1 })).ok);
const c = await submit(st, now, 'u4', 'dee', { day: 10, strokes: square, ms: 1 });
check('hive counts both players', c.ok && c.state.reveal!.players === 2 && c.state.players === 2);
check('a drawing at or below par is scored but kept out of the hive', c.ok && !c.state.reveal!.inHive && c.state.reveal!.hivePlayers === 0 && c.state.reveal!.hive.replace(/A/g, '').length < 4);
{
  const trace10: Stroke[] = s10.parts.map((p) => p.outer.map(([x, y]) => [x / s10.w, y / s10.h] as [number, number]));
  const t = await submit(st, now, 'u6', 'fay', { day: 10, strokes: trace10, ms: 1 });
  check('a drawing above par goes into the hive', t.ok && t.state.reveal!.inHive && t.state.reveal!.hivePlayers === 1 && t.state.reveal!.players === 3);
  const rc = await recapText(st, 11);
  check('recap counts only hive drawings and says how many stayed out', !!rc && rc.includes('3 players drew') && rc.includes('2 that did not beat par stayed out of the hive'));
  const par10 = parOf(s10).par;
  check('a score within 5 points of par is "on par" and stays out of the hive; 6 over goes in', !inHive(par10 + 5, s10) && inHive(par10 + 6, s10) && !inHive(par10, s10));
}
{
  // the clock on the server
  const s1 = await start(st, now, 'c1', { day: 10 });
  const s2 = await start(st, now + 5000, 'c1', { day: 10 });
  const ds = await dayState(st, now + 6000, 10, 'c1', 'clk');
  check('first touch starts the clock on the server; a second start resumes it', s1.ok && s1.startedAgo === 0 && s2.ok && s2.startedAgo === 5000 && ds.startedAgo === 6000);
  const ok = await submit(st, now + 12_000, 'c1', 'clk', { day: 10, strokes: square, ms: 1 });
  check('the time kept is the server clock, not what the client sends', ok.ok && ok.state.you!.ms === 12_000);
  await start(st, now, 'c2', { day: 10 });
  const late = await submit(st, now + 60_000, 'c2', 'late', { day: 10, strokes: square, ms: 20_000 });
  check('a drawing sent long after the first touch is refused', !late.ok && late.status === 409);
  const again = await start(st, now + 61_000, 'c2', { day: 10 });
  check('after a try runs out, the next touch starts a fresh 30 s', again.ok && again.startedAgo === 0);
}
const fresh = await dayState(st, now, 10, 'u5', 'eve');
check('outline hidden before you play', fresh.reveal === null && fresh.you === null);
check('streak starts at 1 on today', c.ok && c.state.streak === 1);
const next = await submit(st, now + 86_400_000, 'u4', 'dee', { day: 11, strokes: square, ms: 1 });
check('streak grows on the next day', next.ok && next.state.streak === 2);

// Re-scoring an old (area-only) play gives the same score as a fresh submit of the same strokes.
{
  const st2 = memStore();
  const r0 = await submit(st2, now, 'u9', 'old', { day: 10, strokes: square, ms: 1 });
  const raw = JSON.parse((await st2.hGet('d:10:u', 'u9'))!);
  raw.s = 7; delete raw.v;
  await st2.hSet('d:10:u', { u9: JSON.stringify(raw) });
  await st2.hIncrBy('d:10:hist', String(r0.ok ? r0.state.you!.score : 0), -1);
  await st2.hIncrBy('d:10:hist', '7', 1);
  const n1 = await rescoreAll(st2, now);
  const n2 = await rescoreAll(st2, now);
  const after = await dayState(st2, now, 10, 'u9', 'old');
  check('re-score restores the current score once', n1 === 1 && n2 === 0 && r0.ok && after.you!.score === r0.state.you!.score && after.reveal!.hist.reduce((a3, b3) => a3 + b3, 0) === 1);
}

// Schedule: weekday difficulty curve.
const firstWeeks = Array.from({ length: 28 }, (_, i) => i + 1).map((d) => ({ day: d, tier: tierOf(d), shape: shapeForDay(d).id }));
check('schedule tier matches shape tier', firstWeeks.every((x) => SHAPES.find((s) => s.id === x.shape)!.tier === x.tier));

// Voting on tomorrow's place.
{
  const vs = memStore();
  const t0 = EPOCH + 9 * 86_400_000 + 3_600_000; // day 10
  const sq: Stroke[] = [[[0.1, 0.1], [0.9, 0.1], [0.9, 0.9], [0.1, 0.9], [0.1, 0.1]]];
  const before = await dayState(vs, t0, 10, 'p1', 'p1');
  const opts = before.vote?.options ?? [];
  check('tomorrow has a ballot of 3 places of its tier', opts.length === 3 && opts.every((o) => SHAPES.find((s) => s.id === o.id)!.tier === tierOf(11)));
  check('with no votes the first place is the fixed schedule', opts[0]?.id === shapeForDay(11).id);
  check('vote needs a play today first', !(await vote(vs, t0, 'p1', { shape: opts[2]!.id })).ok);
  await submit(vs, t0, 'p1', 'p1', { day: 10, strokes: sq, ms: 1 });
  await submit(vs, t0, 'p2', 'p2', { day: 10, strokes: sq, ms: 1 });
  check('vote for a place off the ballot is refused', !(await vote(vs, t0, 'p1', { shape: 'not-a-place' })).ok);
  check('logged-out vote is refused', !(await vote(vs, t0, null, { shape: opts[2]!.id })).ok);
  const v1 = await vote(vs, t0, 'p1', { shape: opts[2]!.id });
  const v1b = await vote(vs, t0, 'p1', { shape: opts[1]!.id });
  check('one vote per player: a second vote keeps the first', v1.ok && v1b.ok && v1b.vote.total === 1 && v1b.vote.yours === opts[2]!.id);
  // the night passes: the most-voted place becomes the day's place, and stays it
  const t1 = t0 + 86_400_000;
  const d11 = await dayState(vs, t1, 11, 'p3', 'p3');
  check('the most-voted place is the next day', d11.shape.id === opts[2]!.id);
  const recap = (await recapText(vs, 11)) ?? '';
  check('the recap says the players picked the place', recap.includes(`${opts[2]!.name}, was picked by the players: 1 of 1 vote.`), recap.split('\n').pop());
  await vote(vs, t0, 'p2', { shape: opts[1]!.id }); // a vote counted after the day is locked changes nothing
  await vote(vs, t0, 'p1', { shape: opts[1]!.id });
  check('a locked day does not change', (await places(vs, 11)).of(11).id === opts[2]!.id);
  check('a voted place is not on the next same-tier ballot', tierOf(16) === tierOf(11) && (await places(vs, 11)).ballot(16).every((s) => s.id !== opts[2]!.id));
  check('days before voting keep the fixed schedule', VOTE_FROM > 1 && (await places(vs, 11)).of(VOTE_FROM - 1).id === shapeForDay(VOTE_FROM - 1).id);
  // with no votes at all, every day follows the fixed schedule
  const quiet = memStore();
  const pq = await places(quiet, 40);
  check('no votes: 40 days follow the fixed schedule', Array.from({ length: 40 }, (_, i) => i + 1).every((d) => pq.of(d).id === shapeForDay(d).id));
}

{
  const ring = (cx: number, cy: number, r: number, n = 40): Stroke => Array.from({ length: n + 1 }, (_, i) => [cx + r * Math.cos((i / n) * 2 * Math.PI), cy + r * Math.sin((i / n) * 2 * Math.PI)] as [number, number]);
  const eight: Stroke = Array.from({ length: 81 }, (_, i) => { const t = (i / 80) * 2 * Math.PI; return [0.5 + 0.4 * Math.sin(t), 0.5 + 0.3 * Math.sin(2 * t)] as [number, number]; });
  check('a tiny closed circle in a corner is accepted', fillOf([ring(0.05, 0.05, 0.03)]) >= MIN_FILL);
  check('a closed figure eight is accepted', fillOf([eight]) >= MIN_FILL);
  check('a bare diagonal line is not accepted as an outline', fillOf([[[0.1, 0.1], [0.5, 0.5], [0.9, 0.9]]]) < MIN_FILL);
  check('a near-flat line is refused', fillOf([[[0.1, 0.5], [0.9, 0.51]]]) < MIN_FILL);
}

{
  const drawn = (r: number) => [Array.from({ length: 91 }, (_, i) => [0.5 + r * Math.cos(-Math.PI / 2 + (2 * Math.PI * i) / 90), 0.5 + r * Math.sin(-Math.PI / 2 + (2 * Math.PI * i) / 90)] as [number, number])];
  const bad = perShape.filter((r) => r.parKind === 'oval' && scoreOf(drawingMask(drawn(0.47))!, targetMask(SHAPES.find((s) => s.id === r.id)!)) !== r.par).map((r) => r.id);
  check('a plain oval drawn on the pad (90 points, any size) scores exactly par on every oval-par shape', bad.length === 0, bad.join(',') || undefined);
  const off = perShape.map((r) => ({ id: r.id, d: Math.abs(scoreOf(drawingMask(drawn(0.3))!, targetMask(SHAPES.find((s) => s.id === r.id)!)) - r.oval) })).filter((x) => x.d > 1);
  check('an oval drawn smaller scores the same oval score within 1 point', off.length === 0, off.map((x) => x.id).join(',') || undefined);
}

{
  // half an outline (the part left of the middle, closed with a straight edge) must not be stretched into a whole one
  const drops = SHAPES.map((s) => {
    const big = s.parts.reduce((a2, p) => (p.outer.length > a2.outer.length ? p : a2), s.parts[0]!);
    const full: Stroke = big.outer.map(([x, y]) => [x / s.w, y / s.h] as [number, number]);
    const half: Stroke = full.filter(([x]) => x <= 0.5);
    const t = targetMask(s);
    return scoreOf(drawingMask([full])!, t) - (half.length > 3 ? scoreOf(drawingMask([half])!, t) : 0);
  }).sort((x, y) => x - y);
  const med = drops[Math.floor(drops.length / 2)]!;
  check('half an outline is not stretched into a whole one: the left half of a perfect trace scores at least 15 points less (median over shapes)', med >= 15, `median drop ${med}`);
  const nul = await submit(st, now, 'u9', 'n', null).catch(() => null);
  const num = await submit(st, now, 'u9', 'n', 42).catch(() => null);
  check('a request body of null or a number is refused with a message, not a crash', !!nul && !nul.ok && !!num && !num.ok);
}

// junk that fills the frame (a scribble, a 12-stroke zigzag, 13 parallel lines) must not beat par
const ZIG: Stroke[] = [Array.from({ length: 13 }, (_, i) => [i % 2 ? 1 : 0, i / 12] as [number, number])];
const SCRIBBLE: Stroke[] = [Array.from({ length: 200 }, (_, i) => [0.5 + 0.45 * Math.sin(i * 0.37), 0.5 + 0.45 * Math.cos(i * 0.53)] as [number, number])];
const HATCH: Stroke[] = Array.from({ length: 13 }, (_, i) => [[0, i / 12], [1, i / 12]] as Stroke);
const junk = SHAPES.map((s) => {
  const t = targetMask(s);
  const par = parOf(s).par;
  const worst = Math.max(...[ZIG, SCRIBBLE, HATCH].map((d) => scoreOf(drawingMask(d)!, t)));
  return { id: s.id, over: worst - par };
});
const beat = junk.filter((j) => j.over > 0);
const enter = junk.filter((j) => j.over > 5);
check('a scribble, a zigzag or a page of parallel lines reaches the hive (beats par by more than 5) on at most 5% of the shapes', enter.length <= 0.05 * junk.length, `reaches the hive on ${enter.length} of ${junk.length}: ${enter.map((b) => b.id + ' +' + b.over).join(', ')}`);
check('a scribble, a zigzag or a page of parallel lines does not beat par on at least 90% of the shapes (archipelagos and thin countries are the exceptions)', junk.length - beat.length >= 0.9 * junk.length, `beats par on ${beat.length} of ${junk.length}: ${beat.map((b) => b.id + ' +' + b.over).join(', ')}`);

{
  // crude straight-line shapes (any triangle on the frame's edge, a box, a 4-sided blob) never shape the hive, whatever they score
  const P = (k: number): [number, number] => { const t = (k / 8) * 4, g = Math.floor(t), u = t - g; return ([[u, 0], [1, u], [1 - u, 1], [0, 1 - u]] as [number, number][])[g]!; };
  const crude: Stroke[][] = [[[[0, 0.1], [0.7, 0], [1, 1], [0.3, 0.8], [0, 0.1]]], [[[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]]]];
  for (let a = 0; a < 8; a++) for (let b = a + 1; b < 8; b++) for (let c = b + 1; c < 8; c++) crude.push([[P(a), P(b), P(c), P(a)]]);
  const inn = SHAPES.flatMap((s) => crude.filter((d) => inHive(scoreOf(drawingMask(d)!, targetMask(s)), s, d)).map(() => s.id));
  check(`a triangle, a box or a 4-sided blob never reaches the hive (${crude.length} crude shapes x ${SHAPES.length} places)`, inn.length === 0, inn.slice(0, 10).join(',') || undefined);
  const thin = SHAPES.filter((s) => {
    const big = s.parts.reduce((a2, p) => (p.outer.length > a2.outer.length ? p : a2), s.parts[0]!);
    const full: Stroke = big.outer.map(([x, y]) => [x / s.w, y / s.h] as [number, number]);
    full.push(full[0]!);
    return corners([full]) < MIN_CORNERS + 1;
  });
  check(`a perfect trace of every place has more than ${MIN_CORNERS} corners, so the corner rule never keeps a real outline out`, thin.length === 0, thin.map((s) => s.id).join(',') || undefined);
}

const pars = perShape.map((r) => r.par).sort((x, y) => x - y);
const byTier = [1, 2, 3].map((t) => {
  const rows = perShape.filter((r) => r.tier === t);
  return { tier: t, shapes: rows.length, meanPar: Math.round(rows.reduce((a2, r) => a2 + r.par, 0) / rows.length) };
});

const out = {
  measured_at: new Date().toISOString(),
  commit: process.env.GIT_COMMIT ?? 'uncommitted',
  method: 'Drawing fitted to the frame (long side fills it, short side stretched at most 1.3x as much), target stretched to the frame; the region the drawn lines enclose is filled solid; both rasterised on a 64x64 grid and scored 0-100 as the mean of area overlap (intersection over union) and outline match (F0.5 of precision = share of every drawn line within 2 cells of the real edge, and recall = share of the real edge within 2 cells of the drawing\'s edge). Baselines: an oval inscribed in the frame and the full frame (box); par = the stronger of the two per shape.',
  grid: 64,
  cells: CELLS,
  shapes: perShape.length,
  time_limit_s: TIME_LIMIT_MS / 1000,
  film_drawing: { shape: 'italy', file: 'tools/film-drawing.json', note: 'the drawing played in the demo film: a crude Italy authored by hand from memory, not traced from the real outline', ...scoreParts(drawingMask(filmDrawing as Stroke[])!, targetMask(SHAPES.find((s) => s.id === 'italy')!)) },
  par_median: pars[Math.floor(pars.length / 2)],
  par_min: pars[0],
  par_max: pars[pars.length - 1],
  by_tier: byTier,
  per_shape: perShape,
  schedule_first_28_days: firstWeeks,
  checks,
  all_checks_pass: checks.every((x) => x.ok),
};
console.log(JSON.stringify(out, null, 2));
if (!out.all_checks_pass) process.exitCode = 1;
