import { Card, PageHeader } from '@credalent/ui';
import type { Route } from 'next';
import Link from 'next/link';

/**
 * A candidate's address with no `?job=` (a link pasted from chat, AIV-P1-495): which of the jobs the member may see
 * they are on to open their profile for. Only titles and links, never a name, score or contact detail.
 */
export function ChooseJob({
  title,
  lead,
  jobs,
}: {
  title: string;
  lead: string;
  jobs: readonly { jobId: string; title: string; href: string }[];
}) {
  return (
    <>
      <PageHeader title={title} description={lead} />
      <Card>
        <ul className="flex flex-col gap-2">
          {jobs.map((job) => (
            <li key={job.jobId}>
              {/* Built from opaque ids, which typed routes cannot check. */}
              <Link href={job.href as Route} className="text-body font-semibold text-text underline underline-offset-2">
                {job.title}
              </Link>
            </li>
          ))}
        </ul>
      </Card>
    </>
  );
}
