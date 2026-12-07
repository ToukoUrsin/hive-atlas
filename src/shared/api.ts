export type ShapeInfo = {
  id: string;
  name: string;
  kind: string;
  tier: number;
  /** box aspect: width / height */
  aspect: number;
  /** number of separate land masses in the outline (1 = mainland only) */
  parts: number;
};

export type Outline = { w: number; h: number; parts: { outer: [number, number][]; holes: [number, number][][] }[] };

export type YourPlay = {
  score: number;
  /** compact strokes, base64 */
  strokes: string;
  ms: number;
};

export type DayState = {
  type: 'day';
  day: number;
  today: number;
  label: string;
  weekday: string;
  tier: number;
  shape: ShapeInfo;
  /** what a plain oval or box scores on this shape (the stronger of the two) */
  par: number;
  parKind: 'oval' | 'box';
  players: number;
  loggedIn: boolean;
  username: string | null;
  streak: number;
  bestStreak: number;
  flair: boolean;
  you: YourPlay | null;
  /** only after you played (or when looking at a past day): */
  reveal: Reveal | null;
  /** yesterday's crowd picture for the start screen */
  yesterday: { day: number; name: string; players: number; hive: string; hiveScore: number; aspect: number } | null;
  msToNext: number;
  /** tomorrow's ballot (today's puzzle only, from the first voted day on) */
  vote: VoteState | null;
  /** ms since your clock started on the server, while that try is open (a reload resumes it); null otherwise */
  startedAgo: number | null;
};

export type VoteOption = { id: string; name: string; kind: string; votes: number };
export type VoteState = {
  /** the day being voted on (tomorrow) */
  day: number;
  weekday: string;
  tier: number;
  options: VoteOption[];
  /** your pick's shape id, if you voted */
  yours: string | null;
  total: number;
};
/** sent when a drawing arrives before its start call: the server starts the clock then and the client sends the drawing once more */
export const NO_START = 'The clock had not reached the server yet, so it starts now. Send the drawing again.';

export type VoteResponse = { type: 'vote'; vote: VoteState; message: string };

export type Reveal = {
  outline: Outline;
  /** u16 counts per cell, base64 of big-endian bytes */
  hive: string;
  hiveScore: number;
  players: number;
  /** drawings stacked in the hive: players minus those at or below par */
  hivePlayers: number;
  /** your drawing beat par, so it is in the hive (or would be, if saved) */
  inHive: boolean;
  /** why a scored drawing is not in the hive: at or near par, or too few corners */
  hiveBlock: 'par' | 'simple' | null;
  /** histogram of scores in 10-point buckets 0-9, 10-19 ... 90-100 */
  hist: number[];
  rank: number | null;
  /** other players with exactly your score */
  tied: number;
  /** false when this drawing was scored but not saved (logged out, or the preview's per-address limit): it is not in players, the hive or the top list */
  counted: boolean;
  /** share of players you beat (0-100) */
  beat: number | null;
  top: { name: string; score: number }[];
  commented: boolean;
};

export type SubmitRequest = { day: number; strokes: [number, number][][]; ms: number };
export type SubmitResponse = { type: 'submit'; state: DayState };

export type GalleryItem = { name: string; score: number; strokes: string };
export type GalleryResponse = { type: 'gallery'; day: number; items: GalleryItem[] };

export type ArchiveItem = { day: number; label: string; tier: number; name: string; players: number; yourScore: number | null };
export type ArchiveResponse = { type: 'archive'; today: number; items: ArchiveItem[] };

export type StartResponse = { type: 'start'; startedAgo: number };
export type ShareResponse = { type: 'share'; ok: boolean; message: string };
export type FlairResponse = { type: 'flair'; ok: boolean; on: boolean; message: string };
export type ErrorResponse = { status: 'error'; message: string };
