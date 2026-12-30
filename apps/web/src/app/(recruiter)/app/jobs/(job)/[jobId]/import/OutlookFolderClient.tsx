'use client';

import { useRouter } from 'next/navigation';
import { OutlookFolderCard, useOutlookFolderController, type JobOutlookView } from '@/features/outlook';
import {
  linkOutlookFolder,
  listOutlookFolders,
  previewOutlookFolder,
  unlinkOutlookFolder,
} from '@/features/outlook/services/linkFolder.ts';

const services = {
  folders: listOutlookFolders,
  preview: previewOutlookFolder,
  link: linkOutlookFolder,
  unlink: unlinkOutlookFolder,
};

export function OutlookFolderClient({
  view,
  jobId,
  jobTitle,
}: {
  view: JobOutlookView;
  jobId: string;
  jobTitle: string;
}) {
  const router = useRouter();
  const { dialog, stop } = useOutlookFolderController(
    jobId,
    services,
    view.link !== null && view.link.importing && !view.link.problem && view.connection === 'connected',
    () => router.refresh(),
  );
  return <OutlookFolderCard view={view} jobTitle={jobTitle} dialog={dialog} stop={stop} />;
}
