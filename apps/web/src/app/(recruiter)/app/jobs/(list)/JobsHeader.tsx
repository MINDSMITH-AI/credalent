import { buttonClassName, PageHeader, Tooltip } from '@credalent/ui';
import { Info } from 'lucide-react';
import Link from 'next/link';

/** The Jobs heading, shared by the page, its loading skeleton and its error state. */
export function JobsHeader({
  title,
  lead,
  intro,
  moreLabel,
  add,
}: {
  title: string;
  lead: string;
  intro: string;
  moreLabel: string;
  add: string | null;
}) {
  return (
    <PageHeader
      title={title}
      description={
        <span className="inline-flex items-center gap-1.5">
          {lead}
          <Tooltip content={intro}>
            <button type="button" aria-label={moreLabel} className="rounded-control text-text-2 hover:text-text">
              <Info aria-hidden className="size-4" />
            </button>
          </Tooltip>
        </span>
      }
      actions={
        // Null for roles without `job.create` (hiring owners, interviewers): the server refuses it anyway.
        add && (
          <Link href="/app/jobs/new" className={buttonClassName('primary')}>
            {add}
          </Link>
        )
      }
    />
  );
}
