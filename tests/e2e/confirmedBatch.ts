import type { IntakeContract, ReceiveApplicationInput } from '@credalent/intake';
import type { WorkspaceContext } from '@credalent/workspaces';

/**
 * One arrival added under a confirmed batch, as "Add applicants" files it (AIV-P1-104), then released (AIV-P2-160): the
 * specs that use it assess these people. Synthetic seed data only.
 */
export async function receiveConfirmed(
  intake: Pick<IntakeContract, 'receiveBatch' | 'release'>,
  ctx: WorkspaceContext,
  { jobId, ...arrival }: ReceiveApplicationInput,
) {
  const { applications } = await intake.receiveBatch(ctx, {
    jobId,
    rightToProcessConfirmed: true,
    wordingKey: 'import.rightToProcess.v1',
    arrivals: [arrival],
  });
  const [first] = applications;
  if (!first) throw new Error('The batch added nobody.');
  await intake.release(ctx, [{ candidateId: first.personId, jobId }]);
  return first;
}
