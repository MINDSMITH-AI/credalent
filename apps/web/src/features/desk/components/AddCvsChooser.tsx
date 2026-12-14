'use client';
// AIV-P1-489: My desk's "Add CVs" (the view's one primary button). CVs are added to a job, so with one open job it goes
// straight to that job's Add CVs page; with several it asks "Which job?" and each answer is that job's own link.
// Deviations from R-Desk.dc.html, which draws one "Add CVs" button with no destination:
// - with several open jobs the button opens the shared Dialog "Which job?" (the artboard has no chooser), because CVs are
//   added to one job; each answer is that job's own link, titled as My desk titles it (two jobs of one title read apart);
// - with one open job there is no dialog: the button is a link straight to that job's Add CVs page;
// - the Inbox's "Add CVs from this chat" opens the same dialog (AIV-P1-530).

import { useTranslations } from '@credalent/i18n/react';
import { Button, buttonClassName, Dialog, UploadIcon } from '@credalent/ui';
import type { Route } from 'next';
import Link from 'next/link';
import type { ComponentProps } from 'react';

// The hrefs are built from opaque ids, which typed routes cannot check.
const href = (id: string) => `/app/jobs/${id}/import` as Route;

export function AddCvsChooser({
  jobs,
  ...dialog
}: {
  jobs: readonly { id: string; title: string }[];
  /** Given, the page opens it and it draws no button of its own. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  onCloseAutoFocus?: ComponentProps<typeof Dialog>['onCloseAutoFocus'];
}) {
  const t = useTranslations('desk.simple');
  const [only] = jobs;
  const label = (
    <>
      <UploadIcon />
      {t('addCvs')}
    </>
  );
  const controlled = dialog.open !== undefined;
  if (!controlled && jobs.length === 1 && only)
    return (
      <Link href={href(only.id)} className={buttonClassName('primary')}>
        {label}
      </Link>
    );
  return (
    <Dialog
      {...dialog}
      trigger={controlled ? null : <Button variant="primary">{label}</Button>}
      title={t('addCvsWhich')}
      description={t('addCvsWhichLead')}
      closeLabel={t('addCvsClose')}
    >
      <ul className="flex flex-col gap-2 pb-4">
        {jobs.map((job) => (
          <li key={job.id}>
            <Link href={href(job.id)} className={buttonClassName('secondary', 'wrap')}>
              {job.title}
            </Link>
          </li>
        ))}
      </ul>
    </Dialog>
  );
}
