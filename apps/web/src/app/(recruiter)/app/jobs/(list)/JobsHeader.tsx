import { buttonClassName, PageHeader } from '@credalent/ui';
import { Plus } from 'lucide-react';
import Link from 'next/link';

/** The Jobs heading, shared by the page, its loading skeleton and its error state. */
export function JobsHeader({ title, intro, add }: { title: string; intro: string; add: string | null }) {
  return (
    <PageHeader
      title={title}
      description={intro}
      // Null for roles without `job.create` (hiring owners, interviewers): the server refuses it anyway.
      actions={
        add && (
          <Link href="/app/jobs/new" className={buttonClassName('primary')}>
            <Plus aria-hidden="true" className="size-4" />
            {add}
          </Link>
        )
      }
    />
  );
}
