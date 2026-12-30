import { buttonClassName, FormFooter, LockedButton, PageHeader } from '@credalent/ui';
import { Plus } from 'lucide-react';
import Link from 'next/link';

/** The Jobs heading, shared by the page, its loading skeleton and its error state. */
export function JobsHeader({ title, intro }: { title: string; intro: string }) {
  return <PageHeader title={title} description={intro} />;
}

/** "Add a job" in the page's bottom bar (AIV-P1-765); no bar without it. */
export function JobsBar({
  add,
  addLocked,
}: {
  /** Null for roles without `job.create` (hiring owners, interviewers): the server refuses it anyway. */
  add: string | null;
  /** Why "Add a job" is locked, at the plan's live jobs limit (AIV-P5-070). */
  addLocked?: string | null;
}) {
  if (!add) return null;
  return (
    <FormFooter
      main={
        addLocked ? (
          <LockedButton reason={addLocked}>{add}</LockedButton>
        ) : (
          <Link href="/app/jobs/new" className={buttonClassName('primary')}>
            <Plus aria-hidden="true" className="size-4" />
            {add}
          </Link>
        )
      }
    />
  );
}
