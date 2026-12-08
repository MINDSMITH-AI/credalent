import { buttonClassName, Tooltip } from '@credalent/ui';
import Link from 'next/link';
import { PageHeader } from '@/features/shell/components/PageHeader.tsx';

type HintKey = 'jobsList.guideLabel' | 'jobsList.guideHint' | 'jobsList.observedLabel' | 'jobsList.observedHint';

/** The two definitions the one-line intro points at (AIV-P1-383), reachable by keyboard. */
export const jobsHints = (t: (key: HintKey) => string) => [
  { label: t('jobsList.guideLabel'), text: t('jobsList.guideHint') },
  { label: t('jobsList.observedLabel'), text: t('jobsList.observedHint') },
];

/** The Jobs heading, shared by the page, its loading skeleton and its error state. */
export function JobsHeader({
  title,
  intro,
  hints,
  add,
}: {
  title: string;
  intro: string;
  hints: { label: string; text: string }[];
  add: string | null;
}) {
  return (
    <>
      <PageHeader
        title={title}
        actions={
          // Null for roles without `job.create` (hiring owners, interviewers): the server refuses it anyway.
          add && (
            <Link href="/app/jobs/new" className={buttonClassName('primary')}>
              {add}
            </Link>
          )
        }
      />
      <p className="-mt-3 mb-6 flex max-w-prose flex-wrap items-center gap-x-3 text-body text-text-2">
        {intro}
        {hints.map(({ label, text }) => (
          <Tooltip key={label} content={text}>
            <button type="button" className="cursor-pointer rounded-xs text-text underline underline-offset-2">
              {label}
            </button>
          </Tooltip>
        ))}
      </p>
    </>
  );
}
