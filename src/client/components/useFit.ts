import { useEffect, useRef, useState } from 'react';

/** Largest w x h box with the given aspect (w/h) that fits inside the element. */
/** Fits a frame of the given aspect in the element. With bend, the frame leans halfway toward the room's own shape
 *  (geometric mean), so a wide shape on a tall phone still gets a big pad; scoring fits drawings to their own box anyway. */
export function useFit<T extends HTMLElement>(aspect: number, maxW = 560, maxH = 9999, bend = false) {
  const ref = useRef<T | null>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const r = el.getBoundingClientRect();
      // measure the content box: the element's padding is not room for the frame
      const cs = getComputedStyle(el);
      const pw = parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight);
      const ph = parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom);
      const bw = Math.min(r.width - pw, maxW);
      const bh = Math.min(r.height ? r.height - ph : bw / aspect, maxH);
      const a = bend && bh > 0 ? Math.sqrt(aspect * (bw / bh)) : aspect;
      let w = bw;
      let h = w / a;
      if (h > bh) {
        h = bh;
        w = h * a;
      }
      setSize({ w: Math.floor(w), h: Math.floor(h) });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [aspect, maxW, maxH, bend]);
  return [ref, size] as const;
}
