'use server';

import { log } from '@credalent/observability';
import { unstable_rethrow } from 'next/navigation';
import { consoleSearch, platformOperator } from '@/server/operator';
import { consoleTermSchema, NO_RESULTS, type ConsoleResults } from '../domain/consoleSearch.ts';

/**
 * The console's top-bar search (AIV-P5-063). Operators only: anyone else gets a 403 and nothing. The term travels in the
 * request body, never a URL, and is never logged: a failure logs the error's name alone. Null when it could not run.
 */
export async function searchConsole(input: unknown): Promise<ConsoleResults | null> {
  await platformOperator('console.open');
  const term = consoleTermSchema.safeParse(input);
  if (!term.success) return NO_RESULTS;
  try {
    return await consoleSearch(term.data);
  } catch (error) {
    unstable_rethrow(error);
    log.error({ area: 'ops', 'error.type': error instanceof Error ? error.name : 'unknown' }, 'console search failed');
    return null;
  }
}
