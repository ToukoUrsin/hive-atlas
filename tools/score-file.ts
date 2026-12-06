import { drawingMask, scoreParts } from '../src/shared/geo';
import { SHAPES, targetMask, parOf } from '../src/server/core/game';
import { readFileSync } from 'node:fs';
const s = SHAPES.find((x) => x.id === process.argv[2])!;
const st = JSON.parse(readFileSync(process.argv[3], 'utf8'));
console.log(JSON.stringify({ ...scoreParts(drawingMask(st)!, targetMask(s)), par: parOf(s).par }));
