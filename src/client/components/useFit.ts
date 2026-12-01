import { useEffect, useRef, useState } from 'react';

/** Largest w x h box with the given aspect (w/h) that fits inside the element. */
export function useFit<T extends HTMLElement>(aspect: number, maxW = 560, maxH = 9999) {
  const ref = useRef<T | null>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const r = el.getBoundingClientRect();
      const bw = Math.min(r.width, maxW);
      const bh = Math.min(r.height || bw / aspect, maxH);
      let w = bw;
      let h = w / aspect;
      if (h > bh) {
        h = bh;
        w = h * aspect;
      }
      setSize({ w: Math.floor(w), h: Math.floor(h) });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [aspect, maxW, maxH]);
  return [ref, size] as const;
}
