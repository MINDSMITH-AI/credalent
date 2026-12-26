// AIV-P1-531: owner-approved CHome revision. Keep live jobs, feed failure and the pay rule, omit unbuilt Plus actions.
// Lead with three requirements, then show the full illustrative criteria in the accessible dialog.
import { useTranslations } from '@credalent/i18n/react';
import { Dialog, Card, CardHead } from '@credalent/ui';
import { ArrowRight } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { cvCheckHref, plansHref } from '@/features/candidate-shell/domain/links.ts';
import { JobCard, JobSearch, type JobCardData } from '@/features/public-jobs/index.ts';
import { Benefits, Hero, HowItWorks, TrustAndPilot, type Selection } from '@/features/marketing-home/index.ts';
import { column, more } from '@/features/marketing-home/domain/layout.ts';

export type CandidateHomeProps = Selection & { newJobs: JobCardData[] | null; signedIn: boolean };
const sample = [
  ['llm', 4],
  ['retrieval', 4],
  ['python', 3],
  ['product', 3],
] as const;
const mark = (chunks: ReactNode) => <span className="text-score-fill">{chunks}</span>;
const mint = (chunks: ReactNode) => <span className="text-brand-mint">{chunks}</span>;
const line = (chunks: ReactNode) => <span className="block">{chunks}</span>;

function SampleRole() {
  const t = useTranslations();
  const rows = sample.map(([key, level]) => (
    <li className="flex justify-between gap-2" key={key}>
      <span>{t(`candidate.home.sample.${key}`)}</span>
      <strong className="shrink-0 text-brand-text">{t('proficiency.level', { level })}</strong>
    </li>
  ));
  const title = t('candidate.home.sampleTitle');
  const label = t('candidate.home.sampleExample');
  return (
    <Card as="section" flush aria-labelledby="sample-label sample-role" className="mk-sample">
      <div className="flex items-start justify-between gap-1">
        <div>
          <h2 id="sample-role">{title}</h2>
          <p>{t('candidate.home.location')}</p>
        </div>
        <span className="mk-tag" id="sample-label">
          {label}
        </span>
      </div>
      <div className="mt-4 border-t border-border pt-3 text-body">
        <b>{t('candidate.home.sampleJob')}</b>
        <ul className="mt-2 grid gap-2 text-text-2">{rows.slice(0, 3)}</ul>
      </div>
      <Dialog
        title={title}
        closeLabel={t('home.tour.close')}
        description={label}
        trigger={
          <button className={more} type="button">
            {t('candidate.home.explore')}
            <ArrowRight size={17} aria-hidden className="rtl:-scale-x-100" />
          </button>
        }
      >
        <p>{t('candidate.home.sampleBody')}</p>
        <h3 className="my-4 text-section">{t('candidate.home.sampleJob')}</h3>
        <ul className="grid gap-3">{rows}</ul>
        <p className="my-4 text-text-2">{t('candidate.job.needsIntro')}</p>
        <p className="text-meta text-text-2">{t('candidate.home.sampleNote')}</p>
        <Link className={more} href="/jobs">
          {t('candidate.home.browse')}
        </Link>
      </Dialog>
    </Card>
  );
}

export function CandidateHome({ newJobs, signedIn, ...selection }: CandidateHomeProps) {
  const t = useTranslations();
  const home = useTranslations('candidate.home');
  const examples = {
    read: (
      <>
        <h3>{home('sample.retrieval')}</h3>
        <p>{home('required', { level: t('proficiency.level', { level: sample[1][1] }) })}</p>
        <blockquote>{home('exampleQuestion')}</blockquote>
        <Link href="/jobs" className={more}>
          {home('browse')}
        </Link>
      </>
    ),
    describe: (
      <>
        <h3>{home('exampleTitle')}</h3>
        <blockquote>{home('example')}</blockquote>
        <p>{home('include')}</p>
      </>
    ),
    share: (
      <>
        <h3>{home('before')}</h3>
        <ul className="my-4 grid list-disc gap-2 ps-5 text-text-2">
          {(['part', 'links', 'private'] as const).map((key) => (
            <li key={key}>{home(`checks.${key}`)}</li>
          ))}
        </ul>
        <Link href="/jobs" className={more}>
          {home('browse')}
        </Link>
      </>
    ),
  };
  return (
    <div className="mk-page">
      <Hero
        candidate
        eyebrow={home('eyebrow')}
        headline={home.rich('title', { mark, line })}
        lead={home('lead')}
        actions={<JobSearch hero />}
        note={
          <>
            <span>{home('free')}</span>
            <Link href="/jobs" className="font-bold text-brand-text hover:underline">
              {home('browse')}
            </Link>
            <Link href={cvCheckHref} className="font-bold text-brand-text hover:underline">
              {home('checkCv')}
            </Link>
          </>
        }
      >
        <SampleRole />
      </Hero>
      <Benefits
        candidate
        label={home('principlesTitle')}
        items={(['needs', 'work', 'person'] as const).map((key) => ({
          title: home(`principles.${key}.title`),
          body: home(`principles.${key}.body`),
        }))}
      />
      <HowItWorks
        {...selection}
        id="your-application"
        eyebrow={home('how')}
        title={home.rich('guide', { mark })}
        jobTitle={home('sampleTitle')}
        sample={home('sampleApplication')}
        steps={(['read', 'describe', 'share'] as const).map((key) => ({
          title: home(`steps.${key}.title`),
          caption: home(`steps.${key}.caption`),
          example: examples[key],
        }))}
      />
      <div className={column}>
        <Card as="section" flush aria-labelledby="new-jobs" className="min-w-0">
          <CardHead
            id="new-jobs"
            level={2}
            title={t('candidate.home.newTitle')}
            action={
              <Link
                href="/jobs"
                className="inline-flex min-h-11 items-center font-normal text-text underline underline-offset-4"
              >
                {t('candidate.home.allJobs')}
              </Link>
            }
          />
          {newJobs === null ? (
            <p role="alert" className="border-t border-border px-5 py-4.5 text-text-2">
              {t('candidate.jobs.failed')}
            </p>
          ) : newJobs.length === 0 ? (
            <p className="border-t border-border px-5 py-4.5 text-text-2">{t('candidate.home.noNew')}</p>
          ) : (
            // The same JobCard as /jobs (AIV-P1-375), so one job reads the same on both pages.
            <ul className="grid gap-3 border-t border-border p-5 md:grid-cols-3">
              {newJobs.map((job) => (
                <li key={job.slug} className="flex">
                  <JobCard job={job} headingLevel={3} />
                </li>
              ))}
            </ul>
          )}
        </Card>

        <p className="mt-4 text-body text-text-2">
          {home('plusBody')} {home('payRule')}{' '}
          <Link href={plansHref} className="text-text underline underline-offset-4">
            {home('plusLink')}
          </Link>
        </p>
      </div>
      <TrustAndPilot
        id="candidate-faq"
        eyebrow={home('questions')}
        trustTitle={home.rich('faqTitle', { mark })}
        principles={(['portfolio', 'cost', 'decision', 'privacy'] as const).map((key) => ({
          title: home(`faq.${key}.title`),
          body: home(`faq.${key}.body`),
        }))}
        pilotTitle={home.rich('ready', { mark: mint })}
        pilotBody={home(signedIn ? 'resume' : 'create')}
        action={t(signedIn ? 'candidate.shell.myApplications' : 'candidate.shell.createAccount')}
        href={signedIn ? '/candidates/me' : '/candidates/signup'}
      />
    </div>
  );
}
