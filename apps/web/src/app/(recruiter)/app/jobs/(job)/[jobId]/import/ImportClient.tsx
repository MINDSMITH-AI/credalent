'use client';

import type { Route } from 'next';
import { useAskAssistant } from '@/features/assistant';
import {
  ApplicationLinks,
  SourceBreakdown,
  useCopyLink,
  type ApplicationLinksView,
  type SourceCounts,
} from '@/features/application-links';
import { AddCvs } from '@/features/import/components/AddCvs.tsx';
import type { AddCvsView } from '@/features/import/domain/addCvs.ts';
import { useAddCvsController } from '@/features/import/hooks/useAddCvsController.ts';
import { jobPageHref } from '@/features/job-header/domain/jobHeader.ts';

export function ImportClient({
  view,
  jobId,
  jobTitle,
  links,
  counts,
}: {
  view: AddCvsView;
  jobId: string;
  jobTitle: string;
  links: ApplicationLinksView | null;
  counts: SourceCounts | null;
}) {
  // Null for members who may not ask: no assistant strip then.
  const onAsk = useAskAssistant();
  const copyLink = useCopyLink();
  const { upload, onFiles, onFolder } = useAddCvsController(jobId, view.stage === 'reading');
  // The paths carry the job's opaque id only; typed routes cannot check a built path.
  const hrefs = {
    results: jobPageHref(jobId, 'candidates') as Route,
    sheet: `${jobPageHref(jobId, 'import')}/sheet` as Route,
    rubric: jobPageHref(jobId, 'rubric') as Route,
    inbox: '/app/inbox?view=needsLook' as Route,
  };
  return (
    <div className="flex flex-col gap-6">
      <AddCvs
        view={view}
        hrefs={hrefs}
        onFiles={onFiles}
        onFolder={onFolder}
        onAsk={onAsk}
        upload={{ ...upload, jobTitle }}
      />
      {links && <ApplicationLinks links={links} copyLink={copyLink} />}
      {counts && <SourceBreakdown counts={counts} />}
    </div>
  );
}
