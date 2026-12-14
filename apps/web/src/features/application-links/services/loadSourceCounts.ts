import 'server-only';
import { getIntake } from '@/server/intake';
import { inActiveWorkspace } from '@/server/workspace';
import type { SourceCounts } from '../domain/sourceCounts.ts';

/** The job's applications by source. Intake checks the member's role and job scope; null with no workspace. */
export async function loadSourceCounts(jobId: string): Promise<SourceCounts | null> {
  const result = await inActiveWorkspace(async (ctx) => ({
    total: await getIntake().countApplications(ctx, jobId),
    bySource: await getIntake().countApplicationsBySource(ctx, jobId),
  }));
  return result?.value ?? null;
}
