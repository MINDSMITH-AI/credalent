import { cache } from 'react';
import { seesInterview } from '@/features/scorecard/services/loadScorecard.ts';

/** One answer per request, shared by the layout (which decides the 404 before the page streams) and the page's title. */
export const seesInterviewOnce = cache(seesInterview);
