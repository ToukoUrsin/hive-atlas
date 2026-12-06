import { useEffect, useLayoutEffect, useRef, type PointerEvent as RPointerEvent } from 'react';
import { joinStrokes, normalize, type Pt, type Stroke } from '../../shared/geo';

type Props = {
  w: number;
  h: number;
  strokes: Stroke[];
  onStrokes: (s: Stroke[]) => void;
  onStart?: () => void;
  disabled?: boolean;
  /** told about the stroke under the finger (the same array grows as it is drawn), so a time-out mid-stroke can keep it */
  onLive?: (s: Stroke | null) => void;
};

/** Finger/mouse drawing surface. Points are stored in frame units (0..1). */
export function DrawPad({ w, h, strokes, onStrokes, onStart, disabled = false, onLive }: Props) {
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const live = useRef<Stroke | null>(null);
  const strokesRef = useRef(strokes);
  useLayoutEffect(() => {
    strokesRef.current = strokes;
  });

  const paint = () => {
    const c = canvas.current;
    if (!c || !w || !h) return;
    const dpr = window.devicePixelRatio || 1;
    if (c.width !== Math.round(w * dpr)) {
      c.width = Math.round(w * dpr);
      c.height = Math.round(h * dpr);
    }
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const all = live.current ? [...strokesRef.current, live.current] : strokesRef.current;
    // Soft fill of the outlines so far, so the player sees the shape forming.
    if (strokesRef.current.length && normalize(strokesRef.current)) {
      ctx.beginPath();
      for (const p of joinStrokes(strokesRef.current, 0.12 * Math.max(1, w / h))) {
        p.forEach(([x, y], i) => (i ? ctx.lineTo(x * w, y * h) : ctx.moveTo(x * w, y * h)));
        ctx.closePath();
      }
      ctx.fillStyle = 'rgba(228, 87, 46, 0.14)';
      ctx.fill('evenodd');
    }
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#e4572e';
    ctx.lineWidth = 3.5;
    for (const s of all) {
      if (!s.length) continue;
      ctx.beginPath();
      s.forEach(([x, y], i) => (i ? ctx.lineTo(x * w, y * h) : ctx.moveTo(x * w, y * h)));
      if (s.length === 1) ctx.lineTo(s[0]![0] * w + 0.1, s[0]![1] * h);
      ctx.stroke();
    }
  };

  useEffect(paint);

  const toPt = (e: { clientX: number; clientY: number }): Pt => {
    const r = canvas.current!.getBoundingClientRect();
    const x = Math.min(1.05, Math.max(-0.05, (e.clientX - r.left) / r.width));
    const y = Math.min(1.05, Math.max(-0.05, (e.clientY - r.top) / r.height));
    return [x, y];
  };

  return (
    <canvas
      ref={canvas}
      style={{ width: w, height: h, touchAction: 'none' }}
      className="absolute inset-0 block"
      aria-label="Drawing area"
      onPointerDown={(e: RPointerEvent<HTMLCanvasElement>) => {
        if (disabled) return;
        e.preventDefault();
        (e.target as HTMLElement).setPointerCapture(e.pointerId);
        live.current = [toPt(e)];
        onLive?.(live.current);
        onStart?.();
        paint();
      }}
      onPointerMove={(e) => {
        const s = live.current;
        if (!s || disabled) return;
        const events = (e.nativeEvent as PointerEvent).getCoalescedEvents?.() ?? [e.nativeEvent];
        for (const ev of events) {
          const p = toPt(ev);
          const last = s[s.length - 1]!;
          if (Math.hypot((p[0] - last[0]) * w, (p[1] - last[1]) * h) >= 2) s.push(p);
        }
        paint();
      }}
      onPointerUp={() => {
        const s = live.current;
        live.current = null;
        onLive?.(null);
        if (s && s.length > 1) onStrokes([...strokesRef.current, s]);
        else paint();
      }}
      onPointerCancel={() => {
        live.current = null;
        onLive?.(null);
        paint();
      }}
    />
  );
}
