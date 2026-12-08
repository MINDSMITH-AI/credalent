import { useEffect, useState } from 'react';

/**
 * The settings section in view (AIV-P1-108), for the sections nav's `aria-current`: the last section whose top has
 * passed the upper third of the viewport. A short section at the end never gets there, so once the page can scroll no
 * further, the section the address names (a nav link just followed) wins.
 */
export function useSectionInView(ids: readonly string[]) {
  const [current, setCurrent] = useState(ids[0] ?? '');
  const key = ids.join(' ');
  useEffect(() => {
    const list = key.split(' ');
    const update = () => {
      const line = window.innerHeight / 3;
      let found = list[0] ?? '';
      for (const id of list) {
        const top = document.getElementById(id)?.getBoundingClientRect().top;
        if (top !== undefined && top <= line) found = id;
      }
      const named = window.location.hash.slice(1);
      const end = document.getElementById(list.at(-1) ?? '')?.getBoundingClientRect().bottom ?? Infinity;
      if (list.indexOf(named) > list.indexOf(found) && end <= window.innerHeight + 1) found = named;
      setCurrent(found);
    };
    update();
    // Captured, so the scroll of whichever box holds the page is heard; the hash change follows a nav link.
    document.addEventListener('scroll', update, { capture: true, passive: true });
    window.addEventListener('hashchange', update);
    return () => {
      document.removeEventListener('scroll', update, { capture: true });
      window.removeEventListener('hashchange', update);
    };
  }, [key]);
  return current;
}
