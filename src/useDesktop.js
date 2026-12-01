// True on screens at least 1024px wide (laptops / desktops). Phones and tablets in portrait keep the mobile layout.
import { useEffect, useState } from 'react';

// A computer: any screen 1024px+ wide, or 768px+ with a mouse (laptops with display scaling are often under 1024px)
export const DESKTOP_QUERY = '(min-width: 1024px), (min-width: 768px) and (hover: hover) and (pointer: fine)';

export function useIsDesktop() {
  const get = () => typeof window !== 'undefined' && window.matchMedia(DESKTOP_QUERY).matches;
  const [desk, setDesk] = useState(get);
  useEffect(() => {
    const mq = window.matchMedia(DESKTOP_QUERY);
    const on = () => setDesk(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return desk;
}
