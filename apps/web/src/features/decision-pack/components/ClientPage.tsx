'use client';

import { useTranslations } from '@credalent/i18n/react';
import {
  Accordion,
  BrandScope,
  BrandStrip,
  BrandTile,
  Button,
  PreviewBanner,
  ScoreKey,
  ValueBasis,
} from '@credalent/ui';
import Image from 'next/image';
import { useId, type ReactNode } from 'react';
import { initials } from '@/features/shell/domain/shell.ts';
import { PAGE_CHOICES, type ClientBrand, type ClientPage as Page } from '../domain/client.ts';
import type { ClientChoicesView, ShareDates } from '../domain/pack.ts';
import { BrandMotif } from './BrandMotif.tsx';
import { ClientReportRow } from './ClientReportRow.tsx';

// AIV-P1-551: the client's shortlist as an agency-branded report, from the owner-approved agency reference ("Client
// pack", 15 Dec 2026), replacing the Simple mode cards of K-Shortlist 6.4 / board S.7. One component draws the shared
// link (/share/[token]), its decided review, the recruiter's "Preview as the hiring owner sees it" (PackPreview.tsx) and
// the draft preview before sending (SendShortlist.tsx), so a preview is the page itself. The header band is the agency's
// own colour (BrandScope, ADR-016 point 8) with text in its computed `--on-agency`, or the workspace accent without one;
// buttons stay Credalent Blue and scores, claims, strength, status, AI and cited evidence never take the brand.
// Deviations from the reference, each with its reason:
// - the sheet is the theme's surface, not fixed white "paper": the tokens keep its contrast in both themes;
// - the band's contour motif is decorative: aria-hidden, hidden in forced-colours, drawn in the band's own text colour at
//   20% opacity, so it never changes which colour the text is (contrast stays black or white on the agency colour,
//   ADR-016 point 8); the title weight is 700, not the reference's 800 (Inter ships two weights);
// - "Shortlist for <client>" and the prepared date sit under the job; "Answer by" (AIV-P1-268) is kept beside them;
// - the note's attribution names the recruiter when the link stored one, else "Your recruiter";
// - the legend is the shared ScoreKey, so it names the empty track too; "Unverified claims count zero" is said in words;
// - the scoring guide is the shared Accordion, not the browser's details; "Required" shows only on views stored since
//   AIV-P1-551 (earlier links did not store it);
// - the answers stay Interview / Not now / Question (owner, 5 Dec 2026), each with an optional reason (a Question needs
//   its text), and "Review feedback" shows them to confirm before anything is sent (AIV-P1-515);
// - the four tiles and the competency-by-person table of the old shared pack (PackOverview.tsx) are not drawn: the
//   comparison table replaces them; "What the numbers mean" stays under it;
// - the score is the pack's snapshot only, labelled "At pack creation": the client view stores no later score, so it
//   never mentions one (`scoreNow` stays on the recruiter's pack page);
// - "Powered by Credalent. People decide, nobody is rejected automatically." closes the sheet on every view; it cannot
//   be hidden;
// - printed, the footer bar and the feedback controls are left out; a row prints as it is shown (open or folded).

export function ClientPage({
  page,
  choices,
  logoSrc = null,
  brand = { color: null, onColor: null },
  share,
  decided = false,
}: {
  /** The pack's decisions are recorded now (AIV-P1-218), even when the stored view predates them: review only. */
  decided?: boolean;
  /** The shared link's dates (AIV-P2-013): until when it works, on the link's own page only. */
  share?: ShareDates;
  page: Page;
  /** The workspace logo, served through the link (AIV-P1-291); null shows the initials. */
  logoSrc?: string | null;
  /** The agency's own colour (AIV-P1-551); nulls draw the workspace accent. */
  brand?: ClientBrand;
  /** Null in the recruiter's previews: the answers are drawn, disabled, and nothing sends. */
  choices: ClientChoicesView | null;
}) {
  const t = useTranslations('clientPack.report');
  const ts = useTranslations('clientPack.simple');
  const tr = useTranslations();
  const count = page.members.length;
  // A decided pack is reviewed, not answered (AIV-P1-218).
  const answering = !decided && !page.decided;
  // Frozen while the answers are shown to confirm, so what is sent is what was confirmed.
  const readOnly = !choices || choices.sentAt !== null || choices.pending || choices.confirming;
  // Inside the recruiter's frame or dialog the page is not the document: no landmarks of its own, one heading level down.
  const doc = choices !== null;
  const Header = doc ? 'header' : 'div';
  const Main = doc ? 'main' : 'div';
  const H1 = doc ? 'h1' : 'h2';
  const H2 = doc ? 'h2' : 'h3';
  const alertId = useId();
  const branded = Boolean(brand.color && brand.onColor);
  const required = page.competencies?.filter((c) => c.required).length ?? 0;
  const stored = page.competencies?.some((c) => c.required !== undefined) ?? false;
  return (
    <div className="flex min-h-full flex-col bg-bg text-text">
      {/* A plain container, so the header, main and footer stay the page's own landmarks on the shared link. */}
      <div className="mx-auto my-0 w-full max-w-page overflow-hidden bg-surface md:my-6 md:rounded-card md:shadow-1">
        <BrandScope color={brand.color} onColor={brand.onColor}>
          <BrandStrip accent={page.accent} brand={branded}>
            <Header className="relative isolate flex flex-col gap-8 overflow-hidden px-5 pt-6 pb-8 md:px-10 md:pt-7 md:pb-9">
              <BrandMotif className="pointer-events-none absolute -end-16 -top-1/4 -z-10 h-[165%] w-auto opacity-20 forced-colors:hidden" />
              <div className="flex flex-wrap items-center gap-3">
                <span className={branded ? undefined : 'rounded-control ring-2 ring-on-accent'}>
                  <BrandTile
                    size="md"
                    label={tr('branding.logo.alt', { name: page.workspace })}
                    initials={initials(page.workspace)}
                    logoSrc={logoSrc}
                    accent={page.accent}
                    brand={branded && 'inverse'}
                  />
                </span>
                <span className="text-section font-bold tracking-tighter">{page.workspace}</span>
                <span className="ms-auto text-meta font-bold tracking-widest uppercase">{t('confidential')}</span>
              </div>
              <div className="flex flex-col gap-1.5">
                <H1 className="text-masthead tracking-tighter">
                  {page.location ? ts('jobAt', { job: page.job, location: page.location }) : page.job}
                </H1>
                <p className="flex flex-wrap gap-x-2 text-body">
                  <span>{page.client ? t('shortlistFor', { client: page.client }) : t('shortlist')}</span>
                  {page.preparedAt && <span>{t('preparedOn', { date: page.preparedAt })}</span>}
                  {share && <span>{t('expiresOn', { date: share.expiresAt })}</span>}
                  {page.answerBy && (
                    <span>{t.rich('answerBy', { date: new Date(`${page.answerBy}T12:00:00Z`), nw: nowrap })}</span>
                  )}
                </p>
              </div>
            </Header>
          </BrandStrip>
        </BrandScope>
        <Main {...(doc && { id: 'content', tabIndex: -1 })} className="flex flex-col gap-6 px-5 py-6 md:px-10">
          {page.note && (
            // The recruiter's opinion, set apart from the evidence: a signed quote, never mixed into the table.
            <BrandScope color={brand.color} onColor={brand.onColor}>
              <figure
                aria-label={t('noteLabel')}
                className={`max-w-195 border-s-4 ps-4 ${branded ? 'border-agency' : 'border-border-strong'}`}
              >
                <blockquote className="font-serif text-section leading-snug tracking-tight whitespace-pre-line text-text md:text-title">
                  {page.note}
                </blockquote>
                <figcaption className="mt-2 text-meta text-text-2">
                  {t('noteBy', { name: page.recruiter ?? ts('recruiterNoName') })}
                </figcaption>
              </figure>
            </BrandScope>
          )}
          <section aria-labelledby={`${alertId}-count`} className="flex flex-col gap-2">
            <div className="flex flex-wrap items-baseline gap-3">
              <H2 id={`${alertId}-count`} className="font-display text-title font-bold tracking-tight">
                {t('count', { count })}
              </H2>
              <span className="ms-auto flex items-center gap-2 text-meta text-text-2">
                <ValueBasis basis="observed" label={tr('ranking.observed')} />
                {t('atCreation')}
              </span>
            </div>
            <p className="text-meta text-text-2">
              {page.applicants === null
                ? ts('headingNoApplicants', { count })
                : ts('heading', { count, applicants: page.applicants })}
              {page.notAssessed > 0 && ts('notAssessed', { count: page.notAssessed })}
            </p>
            <ScoreKey labels={{ backed: t('legend.backed'), claim: t('legend.claim'), unknown: t('legend.unknown') }} />
            <p className="text-meta text-text-2">{t('claimsZero')}</p>
            {page.competencies && page.competencies.length > 0 && (
              <Accordion
                title={
                  stored
                    ? t('guideRequired', { count: page.competencies.length, required })
                    : t('guide', { count: page.competencies.length })
                }
              >
                <ul className="flex flex-col divide-y divide-border text-body">
                  {page.competencies.map((c) => (
                    <li key={c.competencyId} className="flex flex-wrap items-center gap-3 py-2">
                      <span className="text-text">{c.name}</span>
                      {c.required !== undefined && (
                        <span className="text-meta text-text-2">{c.required ? t('required') : t('optional')}</span>
                      )}
                      <b className="ms-auto font-mono tabular-nums">{t('weight', { weight: c.weightPercent })}</b>
                    </li>
                  ))}
                </ul>
              </Accordion>
            )}
            <div
              aria-hidden="true"
              className="hidden grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)_minmax(0,1.4fr)_auto] gap-x-4.5 pt-2 text-meta font-bold text-text-2 md:grid"
            >
              <span>{t('columns.candidate')}</span>
              <span>{t('columns.score')}</span>
              <span>{t('columns.evidence')}</span>
              <span>{t('columns.details')}</span>
            </div>
            <ol className="flex flex-col">
              {page.members.map((m) => (
                <ClientReportRow
                  key={m.candidateId}
                  member={m}
                  page={page}
                  choices={choices}
                  readOnly={readOnly}
                  answering={answering}
                  alertId={alertId}
                />
              ))}
            </ol>
          </section>
          <section className="flex flex-col gap-2.5 border-t border-border pt-5 text-body text-text-2">
            <H2 className="font-display text-section font-bold text-text">{ts('meaning')}</H2>
            <p>
              {ts.rich(page.interviewed ? 'matchWithInterviews' : 'match', {
                skills: page.members[0]?.atLevel.of ?? 0,
                b: term,
              })}
            </p>
            <p>{ts.rich('verified', { b: term })}</p>
            <p>{ts('contact')}</p>
            {!answering && <p>{tr('clientPack.notContacted')}</p>}
          </section>
        </Main>
        <footer className="flex flex-wrap items-center gap-x-2 gap-y-1 border-t border-border px-5 py-4 text-meta text-text-2 md:px-10">
          <b className="text-text">{page.workspace}</b>
          {page.client && <span>{t('preparedFor', { client: page.client })}</span>}
          <span className="flex items-center gap-2 md:ms-auto">
            <Image src="/brand/credalent-mark.png" alt="" width={14} height={14} className="rounded-xs" />
            {ts('prepared')}
          </span>
        </footer>
      </div>
      {choices && answering && <Footer page={page} choices={choices} alertId={alertId} />}
    </div>
  );
}

/** "N of M reviewed", "Review feedback" and its confirm, the only path that sends (AIV-P1-515). */
function Footer({ page, choices, alertId }: { page: Page; choices: ClientChoicesView; alertId: string }) {
  const t = useTranslations('clientPack.report');
  const ts = useTranslations('clientPack.simple');
  const tr = useTranslations();
  const count = page.members.length;
  return (
    <div className="sticky bottom-0 flex flex-wrap items-center gap-4 border-t border-border bg-surface px-4 py-3.5 shadow-pop md:px-9 print:hidden">
      <b className="font-mono" aria-live="polite">
        {t('reviewed', { reviewed: choices.decided, count })}
      </b>
      {choices.confirming && (
        <div className="basis-full">
          <PreviewBanner
            title={t('feedbackTo', { agency: page.workspace })}
            consequence={ts('confirm.consequence')}
            confirmLabel={ts('confirm.send')}
            pendingLabel={tr('clientPack.sending')}
            cancelLabel={ts('confirm.back')}
            errorMessage={tr('clientPack.error.failed')}
            onConfirm={choices.onConfirm}
            onCancel={choices.onCancel}
          >
            <ul ref={focusHeading} className="flex flex-col gap-1 text-body text-text">
              {page.members.map((m) => {
                // Only this page's answers can be confirmed; a stored older "pass" never reaches a confirm.
                const choice = PAGE_CHOICES.find((c) => c === choices.choices[m.candidateId]);
                const reason = choices.feedback[m.candidateId]?.trim();
                const line = {
                  name: m.name ?? tr('ranking.unnamed'),
                  choice: choice ? ts(`choices.${choice}`) : '',
                };
                return (
                  <li key={m.candidateId}>
                    {reason ? t('confirmLineReason', { ...line, reason }) : t('confirmLine', line)}
                  </li>
                );
              })}
            </ul>
          </PreviewBanner>
        </div>
      )}
      {choices.sentAt ? (
        <output className="ms-auto font-bold">
          {page.recruiter ? ts('sent', { name: page.recruiter }) : ts('sentNoName')}
        </output>
      ) : (
        <Button
          variant={choices.confirming ? 'secondary' : 'primary'}
          className="ms-auto"
          disabled={choices.pending}
          onClick={choices.onSend}
        >
          {choices.pending ? tr('clientPack.sending') : t('reviewFeedback')}
        </Button>
      )}
      <p id={alertId} role="alert" className="basis-full text-meta text-err-text empty:hidden">
        {choices.error
          ? tr(`clientPack.error.${choices.error}`)
          : choices.missing.length > 0
            ? t('missing', { reviewed: choices.decided, count })
            : choices.needsText.length > 0
              ? ts('questionRequired')
              : choices.joinToFix.length > 0
                ? ts('join.timeToFix')
                : null}
      </p>
    </div>
  );
}

// WCAG 2.4.3: "Review feedback" moves focus to the confirm's heading; PreviewBanner returns it to the button on "Change
// answers" (the button stays mounted for that). Stable, so a re-render (pending) does not move focus again.
const focusHeading = (list: HTMLUListElement | null) => {
  const heading = list?.closest('section')?.querySelector<HTMLElement>('h2, h3');
  if (!heading) return;
  heading.tabIndex = -1;
  heading.focus();
};

const nowrap = (chunks: ReactNode) => <span className="whitespace-nowrap">{chunks}</span>;
const term = (chunks: ReactNode) => <b className="text-text">{chunks}</b>;
