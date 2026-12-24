import { buttonClassName, LockedButton, PageHeader } from '@credalent/ui';
import { Plus } from 'lucide-react';
import Link from 'next/link';

/** The Jobs heading, shared by the page, its loading skeleton and its error state. */
export function JobsHeader({
  title,
  intro,
  add,
  addLocked,
}: {
  title: string;
  intro: string;
  add: string | null;
  /** Why "Add a job" is locked, at the plan's live jobs limit (AIV-P5-070). */
  addLocked?: string | null;
}) {
  return (
    <PageHeader
      title={title}
      description={intro}
      // Null for roles without `job.create` (hiring owners, interviewers): the server refuses it anyway.
      actions={
        add &&
        (addLocked ? (
          <LockedButton reason={addLocked}>{add}</LockedButton>
        ) : (
          <Link href="/app/jobs/new" className={buttonClassName('primary')}>
            <Plus aria-hidden="true" className="size-4" />
            {add}
          </Link>
        ))
      }
    />
  );
}
