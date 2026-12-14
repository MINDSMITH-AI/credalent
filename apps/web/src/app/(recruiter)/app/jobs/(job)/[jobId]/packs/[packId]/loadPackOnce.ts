import { cache } from 'react';
import { loadPack } from '@/features/decision-pack/services/loadPack.ts';

/** One read of the pack per request, shared by the layout (which decides the 404 before the page streams) and the page. */
export const loadPackOnce = cache(loadPack);
