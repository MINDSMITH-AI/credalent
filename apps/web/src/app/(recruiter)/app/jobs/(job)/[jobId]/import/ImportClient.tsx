'use client';

import type { Route } from 'next';
import { AddCvs } from '@/features/import/components/AddCvs.tsx';
import type { AddCvsView } from '@/features/import/domain/addCvs.ts';
import { useAddCvsController } from '@/features/import/hooks/useAddCvsController.ts';
import { jobPageHref } from '@/features/job-header/domain/jobHeader.ts';

export function ImportClient({
  view,
  jobId,
  jobTitle,
  onAsk,
}: {
  view: AddCvsView;
  jobId: string;
  jobTitle: string;
  /** Opens Ask Credalent with a question; composed at integration, unwired until then. */
  onAsk?: ((question: string) => void) | undefined;
}) {
  const { upload, onFiles } = useAddCvsController(jobId, view.stage === 'reading');
  // The paths carry the job's opaque id only; typed routes cannot check a built path.
  const hrefs = {
    results: jobPageHref(jobId, 'candidates') as Route,
    sheet: `${jobPageHref(jobId, 'import')}/sheet` as Route,
    rubric: jobPageHref(jobId, 'rubric') as Route,
    inbox: '/app/inbox?view=needsLook' as Route,
  };
  return <AddCvs view={view} hrefs={hrefs} onFiles={onFiles} onAsk={onAsk} upload={{ ...upload, jobTitle }} />;
}
