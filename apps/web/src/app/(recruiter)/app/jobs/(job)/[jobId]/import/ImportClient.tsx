'use client';

import type { Route } from 'next';
import { useRouter } from 'next/navigation';
import { useAskAssistant } from '@/features/assistant';
import { ApiChannelCard, NeedsReview, useChannelsController, type ChannelsData } from '@/features/channels';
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
import type { JobOutlookView } from '@/features/outlook/domain/outlook.ts';
import { OutlookFolderClient } from './OutlookFolderClient.tsx';

export function ImportClient({
  view,
  channels,
  jobId,
  jobTitle,
  links,
  counts,
  outlook,
}: {
  view: AddCvsView;
  channels: ChannelsData;
  jobId: string;
  jobTitle: string;
  links: ApplicationLinksView | null;
  counts: SourceCounts | null;
  /** Null where Outlook is not set up. */
  outlook: JobOutlookView | null;
}) {
  // Null for members who may not ask: no assistant strip then.
  const onAsk = useAskAssistant();
  const copyLink = useCopyLink();
  const router = useRouter();
  const channel = useChannelsController(jobId, channels, () => router.refresh());
  const { upload, onFiles, onFolder } = useAddCvsController(jobId, view.stage);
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
      <ApiChannelCard view={channel} jobTitle={jobTitle} />
      {outlook && <OutlookFolderClient view={outlook} jobId={jobId} jobTitle={jobTitle} />}
      <NeedsReview view={channel} />
      {links && <ApplicationLinks links={links} copyLink={copyLink} />}
      {counts && <SourceBreakdown counts={counts} />}
    </div>
  );
}
