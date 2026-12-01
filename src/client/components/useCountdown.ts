import { useEffect, useState } from 'react';

export function useCountdown(msToNext: number) {
  const [left, setLeft] = useState(msToNext);
  useEffect(() => {
    const t0 = Date.now();
    const id = setInterval(() => setLeft(Math.max(0, msToNext - (Date.now() - t0))), 1000);
    return () => clearInterval(id);
  }, [msToNext]);
  const h = Math.floor(left / 3_600_000);
  const m = Math.floor((left % 3_600_000) / 60_000);
  return h > 0 ? `${h} h ${m} min` : `${m} min`;
}
