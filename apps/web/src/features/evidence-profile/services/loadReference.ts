import 'server-only';
import { forbidden, notFound } from 'next/navigation';
import { getEvidence } from '@/server/evidence';
import { getIntake } from '@/server/intake';
import { inActiveWorkspace } from '@/server/workspace';
import { historyInput } from '../domain/history.ts';
import { citation } from '../domain/evidenceCards.ts';
import { isReferable, type ReferenceFormData } from '../domain/references.ts';
import { recruits } from '@credalent/workspaces';

export async function loadReference(candidateId: string, jobId: unknown): Promise<ReferenceFormData> {
  const parsed = historyInput.safeParse({ candidateId, jobId });
  if (!parsed.success) notFound();
  const result = await inActiveWorkspace(async (ctx) => {
    if (!recruits(ctx.role)) forbidden();
    const job = parsed.data.jobId;
    const application = (await getIntake().listApplicationsForJob(ctx, job)).find((a) => a.personId === candidateId);
    if (!application) notFound();
    const evidence = await getEvidence().listEvidenceForCandidate(ctx, candidateId, job);
    const options = evidence
      .filter((i) => isReferable(i, job))
      .map((i) => ({ id: i.id, excerpt: i.excerpt, source: citation(i.source, i.excerptSpan) }));
    return { ...parsed.data, name: application.displayName, options, today: new Date().toISOString().slice(0, 10) };
  });
  if (!result) forbidden();
  return result.value;
}
