import { useState } from 'react';
import { POOL_PAGE, type PoolPerson } from '../domain/pool.ts';

/** The talent pool a page at a time (10), the pool being all in the browser. */
export function usePoolController(people: PoolPerson[]) {
  const [chosen, setChosen] = useState(0);
  const pages = Math.max(1, Math.ceil(people.length / POOL_PAGE));
  const page = Math.min(chosen, pages - 1);
  return { page, pages, shown: people.slice(page * POOL_PAGE, (page + 1) * POOL_PAGE), onPage: setChosen };
}
