'use client';

import { useCvRetryController, useLiveRefresh } from '@/features/evidence-profile';
import { IN_PROGRESS } from '@/features/evidence-profile/domain/cvStatus.ts';
import { WaitingCvs } from '@/features/job-evidence/components/WaitingCvs.tsx';
import type { WaitingCv } from '@/features/job-evidence/domain/jobEvidence.ts';

/** The CVs not read yet (AIV-P1-705): the page re-reads while one is being read, so its row becomes the person. */
export function WaitingCvsLive({ rows }: { rows: WaitingCv[] }) {
  // Held people too: they are not assessed, but their CV is read all the same.
  useLiveRefresh(rows.some(({ cv }) => IN_PROGRESS.includes(cv.state)));
  const retry = useCvRetryController();
  return <WaitingCvs rows={rows} retry={retry} />;
}
