import { Card } from '@credalent/ui';
import { useTranslations } from '@credalent/i18n/react';
import { dayAsDate } from '@credalent/jobs';
import Link from 'next/link';
import type { JobCardData } from '../domain/jobs-list.ts';

// AIV-P1-375: the one job card, on the candidate home and /jobs. Deviations from the CHome / CJobs artboards:
// - no "View job" button or chip: the whole card is one link (its title), so keyboard users get one tab stop a card;
// - it adds the job's top three competencies and its pay when disclosed (the artboard shows neither); no pay line
//   at all when undisclosed;
// - job type and posted age sit on one muted line under the facts, separated by middle dots;
// - "Applications close …" ends that line when the job has a close day (AIV-P3-017: no artboard draws the dates).
const SEP = ' · ';

/** One open job: title, who, where and pay, what it needs, job type and posted age. The title link covers the card. */
export function JobCard({ job, headingLevel = 2 }: { job: JobCardData; headingLevel?: 2 | 3 }) {
  const t = useTranslations('candidate.jobs');
  const tDays = useTranslations('applicationDates');
  const Heading = `h${headingLevel}` as const;
  const facts = [job.descriptor, job.location, job.pay].filter(Boolean).join(SEP);
  return (
    <Card
      as="article"
      className="relative w-full min-w-0 transition-[border-color] duration-motion ease-case hover:border-border-strong has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-focus motion-reduce:transition-none"
      contentClassName="flex flex-col gap-1.5"
    >
      <Heading className="text-[17px] leading-6 font-semibold text-balance">
        {/* The stretched link: its ::after covers the card, so a click anywhere opens the job. */}
        <Link
          href={`/jobs/${job.slug}`}
          className="text-text underline-offset-4 outline-none after:absolute after:inset-0 after:content-[''] hover:underline"
        >
          {job.title}
        </Link>
      </Heading>
      <p className="text-text-2">{facts}</p>
      {job.competencies.length > 0 && (
        <p className="font-medium">{t('needs', { skills: job.competencies.join(SEP) })}</p>
      )}
      <p className="text-meta text-text-2">
        {[
          job.jobTypeLabel,
          t('posted', { days: job.postedDays }),
          job.applicationsCloseOn && tDays('closesOn', { day: dayAsDate(job.applicationsCloseOn) }),
        ]
          .filter(Boolean)
          .join(SEP)}
      </p>
    </Card>
  );
}
