import 'server-only';
import { log } from '@credalent/observability';
import { unstable_rethrow } from 'next/navigation';
import { getEvidence } from '@/server/evidence';
import { inActiveWorkspace } from '@/server/workspace';
import { authorshipRows, type AuthorshipChecksData, type AuthorshipPerson } from '../domain/authorshipChecks.ts';

/**
 * The Evidence page's authorship checks (AIV-P1-106): the stored repository reads of the job's ranked candidates, read
 * after the page's own data so a failure here shows the panel's retry and nothing else of the page is hidden. Evidence
 * checks the job grant itself (a refusal is the 403 page). The log line carries the job id only, never a name, login,
 * email or repository (AGENTS.md 1.2).
 */
export async function loadAuthorshipChecks(
  jobId: string,
  people: readonly AuthorshipPerson[],
): Promise<AuthorshipChecksData> {
  try {
    const result = await inActiveWorkspace((ctx) =>
      getEvidence().listAuthorshipChecks(
        ctx,
        jobId,
        people.map((p) => p.personId),
      ),
    );
    const rows = authorshipRows(result?.value ?? [], people);
    log.info({ area: 'authorship-checks', jobId }, 'authorship checks listed');
    return { status: 'ready', rows };
  } catch (error) {
    unstable_rethrow(error);
    log.error(
      { area: 'authorship-checks', jobId, 'error.type': error instanceof Error ? error.name : 'unknown' },
      'authorship checks failed',
    );
    return { status: 'error' };
  }
}
