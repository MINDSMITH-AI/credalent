import { useTranslations } from '@credalent/i18n/react';
import { dayAsDate, type Contract, type WorkPattern } from '@credalent/jobs';
import { Button, buttonClassName, LevelMeter, Card, PageHeader, Checkbox } from '@credalent/ui';
import Link from 'next/link';
import { cvCheckHref } from '@/features/candidate-shell/domain/links.ts';
import { candidateEvidenceText } from '../domain/jobs-list.ts';

import { JobBanner } from './JobBanner.tsx';
import { Preparation, type PreparationProps } from './Preparation.tsx';

// CJob554: actual account headline and local wording check only. No assessed candidate portfolio exists.
// Real sessions replace the demo switch. No fit ring or portfolio ratings without a candidate-owned assessment.
// Keep profile, CV and checklist inline beside sticky Apply so requirements remain visible without changing tabs.
// Use the token banner, public descriptor and existing application flow. Save remains local to the board
// until cross-page bookmarks have account storage. Pasted CV wording stays private on this device.
// Ported from CJob.dc.html … CJob5.dc.html (AIV-P3-005, AIV-P1-374). Deviations:
// - "You need a free account to apply." beside Apply, by owner decision (AIV-P3-016).
// - Apply sits in a card at the side that stays in view, a bar held at the bottom on phones (AIV-P1-374), instead of
//   the header button the artboard draws, so the side column holds Apply; "How you will be judged" stays an uncarded
//   section in the main column (as since AIV-P3-005) rather than the artboard's side card.
// - "The job" is "About the job" (not the ticket's "About the role": the glossary never says "role" for a job,
//   AIV-P1-350), with the job family, contract and pattern; its text is the body size, not the artboard's 16/25.
// - The header names the employer by its descriptor only (AIV-P1-015) and says nothing about what it does not hold: no
//   "Company not shown" and no "Pay band not disclosed", as the description may state both (AIV-P1-802).
// - The general evidence line is said once above the list, not on every row (AIV-P1-802).
// - Kept from AIV-P3-005: "What this job needs" heads a bordered list rather than one card holding its heading; the
//   meta is two lines (employer, then family, pay and posted) instead of one; the h1 is the shared PageHeader's, not the
//   artboard's clamp(30–40px); no "Jobs / title" breadcrumb, as the shared public header (#1268) leads back to Jobs.
// - No artboard draws the application days (AIV-P3-017): "Applications close …" sits under Apply, and once closed
//   "Applications closed on …" takes Apply's place.

export type JobDetailProps = {
  profile?: string | null;
  preparation?: PreparationProps;
  title: string;
  descriptor: string;
  location: string | null;
  /** The job type's name from the published catalogue. */
  jobTypeLabel: string;
  /** "AED 35,000 to 48,000 a month", formatted on the server; null with no pay band. */
  pay: string | null;
  postedDays: number;
  /** The job's public slug: Apply opens `/jobs/<slug>/apply` (AIV-P3-008). */
  slug: string;
  /** Signed out, the page says applying needs a free account (AIV-P3-016). */
  signedIn: boolean;
  /** "About the job": null when the employer added none. */
  description: string | null;
  contract: Contract | null;
  workPattern: WorkPattern | null;
  /** The candidate-facing wording only (AIV-P1-374); null words a fallback, never the recruiter's text. */
  competencies: { name: string; candidateEvidence: string | null; levelNeeded: number }[];
  /** The last day applications are taken (AIV-P3-017); null for no limit. */
  applicationsCloseOn: string | null;
  /** The close day has passed: the page says so and offers no Apply. */
  closed: boolean;
};

const section = 'font-display text-section tracking-tight';

export function JobDetail(props: JobDetailProps) {
  const t = useTranslations();
  const { title, descriptor, location, jobTypeLabel, pay, postedDays, slug, signedIn, competencies } = props;
  const { description, contract, workPattern, applicationsCloseOn, closed } = props;
  const closeDay = applicationsCloseOn && dayAsDate(applicationsCloseOn);
  const check = closed ? undefined : props.preparation;
  const prep = useTranslations('candidate.job.prepare');
  const facts = [
    [t('candidate.job.family'), jobTypeLabel],
    ...(contract ? [[t('candidate.job.contractLabel'), t(`candidate.job.contracts.${contract}`)]] : []),
    ...(workPattern ? [[t('candidate.job.patternLabel'), t(`candidate.job.patterns.${workPattern}`)]] : []),
  ];
  return (
    <article className="flex flex-col gap-8">
      <JobBanner>
        <PageHeader
          title={title}
          description={
            <div className="flex flex-col gap-2 border-b border-border-strong pb-4 text-text-2">
              <p className="text-body">
                {location ? t('candidate.jobs.descriptorAndLocation', { descriptor, location }) : descriptor}
              </p>
              <p className="flex flex-wrap gap-x-4">
                <span>{jobTypeLabel}</span>
                {pay && <span>{pay}</span>}
                <span>{t('candidate.jobs.posted', { days: postedDays })}</span>
              </p>
            </div>
          }
        />
      </JobBanner>

      <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
        <div className="flex min-w-0 flex-col gap-6 lg:flex-[7]">
          <Card as="section" aria-labelledby="about" contentClassName="flex flex-col gap-3">
            <h2 id="about" className={section}>
              {t('candidate.job.aboutTitle')}
            </h2>
            {description ? (
              <p className="max-w-[68ch] text-body whitespace-pre-line">{description}</p>
            ) : (
              <p className="text-text-2">{t('candidate.job.noDescription')}</p>
            )}
            <dl className="flex flex-wrap gap-x-8 gap-y-2">
              {facts.map(([term, value]) => (
                <div key={term} className="flex flex-col">
                  <dt className="text-meta text-text-2">{term}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
          </Card>

          {check && competencies.length > 0 && (
            <Preparation
              profile={props.signedIn ? (props.profile ?? null) : null}
              competencies={competencies}
              {...check}
            />
          )}
          <section aria-labelledby="needs" className="flex flex-col gap-3">
            <h2 id="needs" className={section}>
              {t('candidate.job.needsTitle')}
            </h2>
            <p className="text-text-2">{t('candidate.job.needsIntro')}</p>
            {competencies.some((c) => !candidateEvidenceText(c)) && (
              <p className="text-text-2">{t('candidate.job.evidenceGeneral')}</p>
            )}
            {check && competencies.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <strong aria-live="polite">{prep('tasks', { count: check.tasks.length })}</strong>
                <span className="text-meta text-text-2">{prep('guide')}</span>
              </div>
            )}
            <Card flush>
              <ul className="divide-y divide-border">
                {competencies.map((c, i) => (
                  <li
                    key={i}
                    className="flex flex-col gap-1 p-4 sm:flex-row sm:items-start sm:justify-between sm:gap-6"
                  >
                    <div className="min-w-0">
                      <h3 className="text-card text-text">{c.name}</h3>
                      {check?.matches && (
                        <p className="mt-1 text-label text-brand-text">
                          {check.matches[i]?.length
                            ? prep('seen', { terms: check.matches[i]?.join(', ') })
                            : prep('missing')}
                        </p>
                      )}
                      {candidateEvidenceText(c) && (
                        <p className="mt-1 text-text-2">
                          <span className="sr-only">{t('candidate.job.evidence')} </span>
                          {candidateEvidenceText(c)}
                        </p>
                      )}
                      {check && (
                        <Checkbox
                          className="text-meta"
                          label={prep('add')}
                          aria-label={prep('addSkill', { name: c.name })}
                          checked={check.tasks.includes(i)}
                          onChange={() => check.onToggle(i)}
                        />
                      )}
                    </div>
                    <p className="shrink-0">
                      <span className="sr-only">{t('candidate.job.levelLabel')} </span>
                      <LevelMeter level={c.levelNeeded} label={t('proficiency.level', { level: c.levelNeeded })} />
                    </p>
                  </li>
                ))}
              </ul>
            </Card>
          </section>

          <section aria-labelledby="judged" className="flex flex-col gap-3">
            <h2 id="judged" className={section}>
              {t('candidate.job.judgedTitle')}
            </h2>
            <ul className="flex list-disc flex-col gap-2 ps-5 text-text">
              <li>{t('candidate.job.judgedWork')}</li>
              <li>{t('candidate.job.judgedClaims')}</li>
              <li>{t('candidate.job.judgedPerson')}</li>
            </ul>
          </section>
        </div>

        {/* One primary button, always in view: at the side on wide screens; on phones a bar held at the bottom that
            settles above the footer at the end of the job, so it never covers content or the footer's links. */}
        <Card
          as="aside"
          tone="dock"
          data-apply-bar
          aria-labelledby="apply-card"
          className="sticky bottom-0 z-10 lg:top-6 lg:bottom-auto lg:flex-[4]"
          contentClassName="flex flex-col gap-2 lg:gap-3"
        >
          <h2 id="apply-card" className="sr-only lg:not-sr-only lg:font-display lg:text-section">
            {t('candidate.job.applyTitle')}
          </h2>
          {closed && closeDay ? (
            <p className="font-bold">{t('applicationDates.closedOn', { day: closeDay })}</p>
          ) : (
            <>
              <Link href={`/jobs/${slug}/apply`} className={buttonClassName('primary', 'large')}>
                {t('candidate.job.apply')}
              </Link>
              {closeDay && <p className="text-meta text-text-2">{t('applicationDates.closesOn', { day: closeDay })}</p>}
              {!signedIn && <p className="text-meta text-text-2">{t('candidate.job.accountNeeded')}</p>}
            </>
          )}
          {/* A closed job is not offered to check against, so it links to the check alone. */}
          <Link href={closed ? cvCheckHref : `${cvCheckHref}?job=${slug}`} className={buttonClassName('ghost')}>
            {t('candidate.job.checkCv')}
          </Link>
        </Card>
      </div>
    </article>
  );
}

/** The job could not be read (error.tsx): a way to try again, and back to the list. */
export function JobDetailFailed({ onRetry }: { onRetry: () => void }) {
  const t = useTranslations('candidate.job');
  return (
    <div className="flex flex-col items-start gap-3">
      <p role="alert" className="text-text-2">
        {t('failed')}
      </p>
      <div className="flex flex-wrap gap-2">
        <Link href="/jobs" className={buttonClassName('ghost')}>
          {t('allJobs')}
        </Link>
        <Button onClick={onRetry}>{t('retry')}</Button>
      </div>
    </div>
  );
}
