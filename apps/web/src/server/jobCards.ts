import 'server-only';
import { defaultLocale, defaultTimeZone, formatAmount, formatMoney, getTranslations } from '@credalent/i18n';
import { dayAsDate, jobTypeLabel, type PublicJob } from '@credalent/jobs';
import { postedDaysAgo, type JobCardData } from '@/features/public-jobs/domain/jobs-list.ts';

const TOP_COMPETENCIES = 3;

type Catalogue = Parameters<typeof jobTypeLabel>[0];

/** The pay band worded for the candidate site; one place for the job card and the job page. */
export async function payLine(band: NonNullable<PublicJob['payBand']>): Promise<string> {
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return t('money.monthlyRange', {
    min: formatMoney({ amountMinor: band.minMinor, currency: band.currency }, defaultLocale),
    max: formatAmount({ amountMinor: band.maxMinor, currency: band.currency }, defaultLocale),
  });
}

/**
 * Public listings as job cards (candidate home and /jobs): only the public read model's fields, so nothing personal or
 * internal reaches the card. Competencies come from the job's approved rubric (none, when it has none).
 */
export function toJobCards(jobs: readonly PublicJob[], catalogue: Catalogue): Promise<JobCardData[]> {
  // shortcut: the system clock, not the injected Clock port (AGENTS.md 3.9); take it from the port when the web app
  // has one.
  const now = new Date();
  return Promise.all(
    jobs.map(async (job) => ({
      slug: job.slug,
      title: job.title,
      descriptor: job.descriptor,
      location: job.location,
      pay: job.payBand ? await payLine(job.payBand) : null,
      competencies: job.competencies.slice(0, TOP_COMPETENCIES).map(({ name }) => name),
      jobTypeLabel: jobTypeLabel(catalogue, job.jobType),
      postedDays: postedDaysAgo(job.postedAt, now),
      applicationsCloseOn: job.applicationsCloseOn === null ? null : dayAsDate(job.applicationsCloseOn),
    })),
  );
}

/** The jobs list's cards (/jobs and its saved jobs): each with what the desktop preview beside the list shows. */
export async function toListCards(jobs: readonly PublicJob[], catalogue: Catalogue): Promise<JobCardData[]> {
  const cards = await toJobCards(jobs, catalogue);
  return cards.map((card, i) => ({
    ...card,
    preview: { description: jobs[i]?.description ?? null, competencies: jobs[i]?.competencies ?? [] },
  }));
}
