'use client';

import { FEEDBACK_MAX } from '@credalent/decisions';
import { useTranslations } from '@credalent/i18n/react';
import {
  Accordion,
  BrandStrip,
  BrandTile,
  Button,
  Chip,
  Label,
  PreviewBanner,
  Ring,
  ScoreWithUncertainty,
  SegmentedControl,
  Textarea,
  Card as SharedCard,
  PageContainer,
} from '@credalent/ui';
import Image from 'next/image';
import { useId, type ReactNode } from 'react';
import { initials } from '@/features/shell/domain/shell.ts';
import { emptyJoin, PAGE_CHOICES, type ClientPage as Page } from '../domain/client.ts';
import type { ClientChoicesView } from '../domain/pack.ts';
import { JoinFields } from './JoinFields.tsx';

// AIV-P1-515: ported to the Credalent Blue artboard K-Shortlist 6.4 (docs/01-design/artboards/K-Shortlist.dc.html),
// keeping every Simple mode rule of S.7 (DESIGN.md "Simple mode"): the title "Your shortlist: N candidates" and its
// line, each card centred with its name and Ring (the backed score, solid), "See the evidence" folding the
// card's findings, and a confirmation of the answers before they are sent ("Send my choices"). Deviations:
// - the answers stay S.7's Interview, Not now and Question (owner, 5 Dec 2026), not the artboard's Interview, Hold and
//   Pass, so the line reads "Choose Interview, Not now or Question.";
// - no "Up to N if open claims hold" under the Ring and no dotted arc: the link stores the backed score only (Simple
//   mode: a claim counts zero); the line says "N of M competencies at your level" and the verified share;
// - no "Backed by evidence / Rests on a claim / Unknown" key: no claim arc is ever drawn here, so only "What the numbers
//   mean" explains the score;
// - "See the evidence" lists each strength's basis in words ("inspected", "shown in interview", "from the CV") and the
//   gap; the stored link holds no excerpt or source line to quote (AGENTS.md 1.9: summaries and sources, never files);
// - the Ring is ink-on-brand from the shared Ring, never the workspace accent, which stays on the header (ADR-016);
// - S.7's "Option N" or "Recommended" badge (the shared Chip), the recruiter's note, "Side by side" (each row the shared
//   ScoreWithUncertainty, backed only), "What the numbers mean" and the sticky footer with "N of M decided" stay;
// - no initials avatar on the cards: Avatar is not in @credalent/ui yet, an open #1461 item;
// - "See the evidence" has no cited excerpt or source line: the stored link holds none (follow-up for the owner).
// AIV-P1-269: the client's shortlist page in Simple mode, from board S.7 (docs/01-design/artboards/SimpleClient.dc.html),
// drawn only from the view stored with the link. Deviations, each with its reason:
// - the header is the workspace's accent band (ADR-016, 4.5:1 text on every accent) with its logo, served through the
//   link (AIV-P1-291), or its initials tile when none was stored with the link; the recruiter's preview shows the
//   saved logo. "Answer
//   by" is left out for links shared before AIV-P1-268;
// - the cards' Interview / Not now / Question is a radio group per person (one Tab stop, arrow keys), not three toggle
//   buttons; Question opens a required field for the question, the board draws no field;
// - each card's verified share is words ("72% verified"), not the five-segment meter, so it is never the only signal;
// - each card's score is the shared ScoreWithUncertainty, "68 of 100 backed by evidence", not the board's match ring
//   (AIV-P1-328: one notation everywhere); the stored view keeps the backed score only, so no "up to" is drawn;
//   strengths say "inspected", "shown in interview" (an interviewer's rating sets the level, AIV-P1-471) or "from the CV"
//   in words, with no icon colour;
// - "Recommended" marks only the people the recruiter chose on send (AIV-P1-471), listed first; the board draws it on
//   the first card, which read the ranking's order as the recruiter's view. The headline says "people on this
//   shortlist" and how many are "not assessed yet", never "worth interviewing" of people nobody judged;
// - "Side by side" bars are ink, not the accent, and each carries its figure;
// - "What the numbers mean" says what owner decision 1 says (a CV's word without proof counts zero; verified is what a
//   second, independent source confirmed); "Contact details and full CVs open after you choose Interview" becomes "are
//   shared only after you choose Interview and the candidate agrees to the introduction" (AGENTS.md 1.9);
// - "Prepared with Credalent." at the foot reads "Powered by Credalent.": the hiring owner sees the same "Powered by
//   Credalent" as on the shared pack and the recruiter's preview (AIV-P2-077, ADR-016);
// - the footer drops "replies to questions within a working day" and "in touch today": promises the product cannot keep;
// - the footer's three progress marks are left out: "{n} of 3 decided" says it in words;
// - the answers are the shared SegmentedControl, 40 px segments in a row with a visible legend ("Your answer for
//   Priya Nair"), not the board's three 44 px buttons in a grid: the shared radio group (one Tab stop, arrow keys) and
//   a group needs its name;
// - the "Recommended" badge, the first card's outline, the match ring and the "Side by side" bars are ink, not the
//   accent: ink carries scores and selection (DESIGN.md); the accent stays on the header band (ADR-016). The strength
//   and gap icons are left out: each line says "proven", "from the CV" or "below what the job needs" in words;
// - type maps to tokens: the 38 px headline is the 28 px title, card names the 18 px section size;
// - the board's people are the repo's cast (personas.md, epic #958): Nadia Farouk is Layla Haddad, Leila is Huda,
//   Tyson Paul is Daniel Novak;
// - with `choices` null (the recruiter's "Preview as Huda", AIV-P1-268), the answers are drawn disabled and nothing
//   sends. A decided pack's link shows the shared pack instead (ClientPack.tsx).

export function ClientPage({
  page,
  choices,
  logoSrc = null,
}: {
  page: Page;
  /** The workspace logo, served through the link (AIV-P1-291); null shows the initials. */
  logoSrc?: string | null;
  /** Null in the recruiter's preview: the answers are drawn, disabled, and nothing sends. */
  choices: ClientChoicesView | null;
}) {
  const t = useTranslations('clientPack.simple');
  const tr = useTranslations();
  const count = page.members.length;
  // Frozen while the answers are shown to confirm, so what is sent is what was confirmed.
  const readOnly = !choices || choices.sentAt !== null || choices.pending || choices.confirming;
  // Inside the recruiter's preview dialog the page is not the document: no banner or main landmark of its own.
  const Header = choices ? 'header' : 'div';
  const main = choices ? 'main' : 'div';
  const alertId = useId();
  // "Send my answers to Layla": the recruiter's first name, as the board says it.
  const firstName = page.recruiter?.split(' ')[0] ?? null;
  return (
    <div className="flex min-h-full flex-col bg-bg text-text">
      <BrandStrip accent={page.accent}>
        <Header className="mx-auto flex w-full max-w-page flex-wrap items-center gap-3.5 px-4 py-5.5 md:px-9">
          <span className="rounded-control ring-2 ring-on-accent">
            <BrandTile
              size="md"
              label={tr('branding.logo.alt', { name: page.workspace })}
              initials={initials(page.workspace)}
              logoSrc={logoSrc}
              accent={page.accent}
            />
          </span>
          <span className="flex flex-col">
            <span className="text-section font-bold">{page.workspace}</span>
            {page.client && <span className="text-meta">{t('shortlistFor', { client: page.client })}</span>}
          </span>
          {page.answerBy && (
            <span className="ms-auto text-body">
              {t.rich('answerBy', {
                date: new Date(`${page.answerBy}T12:00:00Z`),
                nw: nowrap,
              })}
            </span>
          )}
        </Header>
      </BrandStrip>
      <PageContainer as={main} {...(choices && { id: 'content', tabIndex: -1 })} className="flex-1">
        <div className="flex flex-wrap items-end justify-between gap-6">
          <div className="flex max-w-160 flex-col gap-2">
            <span className="text-body text-text-2">
              {page.location ? t('jobAt', { job: page.job, location: page.location }) : page.job}
            </span>
            <h1 className="text-title font-bold tracking-tight text-text">{t('title', { count })}</h1>
            <p className="text-body text-text-2">{t('lead')}</p>
            <p className="text-meta text-text-2">
              {page.applicants === null
                ? t('headingNoApplicants', { count })
                : t('heading', { count, applicants: page.applicants })}
              {page.notAssessed > 0 && t('notAssessed', { count: page.notAssessed })}
            </p>
          </div>
          {page.note && (
            <SharedCard
              as="section"
              aria-label={t('noteLabel')}
              className="max-w-105"
              contentClassName="flex items-start gap-3"
            >
              {page.recruiter && (
                <span
                  aria-hidden="true"
                  className="grid size-10 shrink-0 place-items-center rounded-full bg-surface-subtle font-bold"
                >
                  {initials(page.recruiter)}
                </span>
              )}
              <p className="text-body">
                <b>{page.recruiter ? t('recruiter', { name: page.recruiter }) : t('recruiterNoName')}</b>
                <br />
                <span className="whitespace-pre-line">{page.note}</span>
              </p>
            </SharedCard>
          )}
        </div>
        <ol className="grid gap-4.5 md:grid-cols-3">
          {page.members.map((m, i) => (
            <li key={m.candidateId} className="flex">
              <Card member={m} index={i} choices={choices} readOnly={readOnly} alertId={alertId} />
            </li>
          ))}
        </ol>
        <SharedCard as="section" contentClassName="grid gap-7 md:grid-cols-2">
          <div className="flex flex-col gap-3">
            <h2 className="font-display text-section font-bold">{t('sideBySide')}</h2>
            {page.members.map((m) => (
              <div key={m.candidateId} className="grid grid-cols-[minmax(0,9rem)_minmax(0,1fr)] items-center gap-3">
                <span className="font-bold">{m.name ?? tr('ranking.unnamed')}</span>
                {/* The backed score only: the link stores no claim range, so the bar has no hatched part. */}
                <ScoreWithUncertainty
                  compact
                  backed={m.match}
                  upTo={m.match}
                  backedLabel={(backed) => tr('score.backed', { backed })}
                  captionLabel={(backed) => tr('score.backed', { backed })}
                  upToLabel={(upTo) => tr('score.upToCompact', { upTo })}
                  scaleLabel={(score) => tr('score.ofHundred', { score })}
                  unavailableLabel={tr('score.unavailable')}
                />
              </div>
            ))}
          </div>
          <div className="flex flex-col gap-2.5 text-body text-text-2">
            <h2 className="font-display text-section font-bold text-text">{t('meaning')}</h2>
            <p>
              {t.rich(page.interviewed ? 'matchWithInterviews' : 'match', {
                skills: page.members[0]?.atLevel.of ?? 0,
                b: term,
              })}
            </p>
            <p>{t.rich('verified', { b: term })}</p>
            <p>{t('contact')}</p>
          </div>
        </SharedCard>
        <p className="flex items-center justify-center gap-2 text-meta text-text-2">
          <Image src="/brand/credalent-mark.png" alt="" width={14} height={14} className="rounded-xs" />
          {t('prepared')}
        </p>
      </PageContainer>
      {choices && (
        <footer className="sticky bottom-0 flex flex-wrap items-center gap-4 border-t border-border bg-surface px-4 py-3.5 shadow-pop md:px-9">
          <b className="font-mono">{t('decided', { decided: choices.decided, count })}</b>
          {choices.confirming ? (
            <div className="basis-full">
              <PreviewBanner
                title={t('confirm.title')}
                consequence={t('confirm.consequence')}
                confirmLabel={t('confirm.send')}
                pendingLabel={tr('clientPack.sending')}
                cancelLabel={t('confirm.back')}
                errorMessage={tr('clientPack.error.failed')}
                onConfirm={choices.onConfirm}
                onCancel={choices.onCancel}
              >
                <ul ref={focusHeading} className="flex flex-col gap-1 text-body text-text">
                  {page.members.map((m) => {
                    // Only this page's answers can be confirmed; a stored older "pass" never reaches a confirm.
                    const choice = PAGE_CHOICES.find((c) => c === choices.choices[m.candidateId]);
                    return (
                      <li key={m.candidateId}>
                        {t('confirm.line', {
                          name: m.name ?? tr('ranking.unnamed'),
                          choice: choice ? t(`choices.${choice}`) : '',
                        })}
                      </li>
                    );
                  })}
                </ul>
              </PreviewBanner>
            </div>
          ) : null}
          {choices.sentAt ? (
            <output className="ms-auto font-bold">
              {page.recruiter ? t('sent', { name: page.recruiter }) : t('sentNoName')}
            </output>
          ) : (
            <Button
              variant={choices.confirming ? 'secondary' : 'primary'}
              size="wrap"
              // Wraps: the recruiter's name can be a long unbroken address, which would widen a phone.
              className="ms-auto max-w-full wrap-anywhere"
              disabled={choices.pending}
              onClick={choices.onSend}
            >
              {choices.pending
                ? tr('clientPack.sending')
                : firstName
                  ? t('send', { name: firstName })
                  : t('sendNoName')}
            </Button>
          )}
          <p id={alertId} role="alert" className="basis-full text-meta text-err-text empty:hidden">
            {choices.error
              ? tr(`clientPack.error.${choices.error}`)
              : choices.missing.length > 0
                ? t('missing', { decided: choices.decided, count })
                : choices.needsText.length > 0
                  ? t('questionRequired')
                  : choices.joinToFix.length > 0
                    ? t('join.timeToFix')
                    : null}
          </p>
        </footer>
      )}
    </div>
  );
}

// WCAG 2.4.3: "Send my answers" moves focus to the confirm's heading; PreviewBanner returns it to the send button on
// "Change answers" (the button stays mounted for that). Stable, so a re-render (pending) does not move focus again.
const focusHeading = (list: HTMLUListElement | null) => {
  const heading = list?.closest('section')?.querySelector<HTMLElement>('h2, h3');
  if (!heading) return;
  heading.tabIndex = -1;
  heading.focus();
};

const nowrap = (chunks: ReactNode) => <span className="whitespace-nowrap">{chunks}</span>;
const term = (chunks: ReactNode) => <b className="text-text">{chunks}</b>;

function Card({
  member: m,
  index,
  choices,
  readOnly,
  alertId,
}: {
  member: Page['members'][number];
  index: number;
  choices: ClientChoicesView | null;
  readOnly: boolean;
  /** The footer's message, which says what a send still needs. */
  alertId: string;
}) {
  const t = useTranslations('clientPack.simple');
  const tr = useTranslations();
  const id = useId();
  const name = m.name ?? tr('ranking.unnamed');
  const chosen = choices?.choices[m.candidateId];
  const missing = choices?.missing.includes(m.candidateId) ?? false;
  const noText = choices?.needsText.includes(m.candidateId) ?? false;
  return (
    <SharedCard
      as="article"
      flush
      aria-labelledby={`${id}-name`}
      className={m.recommended ? 'w-full ring-2 ring-text' : 'w-full'}
      contentClassName="flex h-full flex-col"
    >
      {/* SAFETY: "Recommended" only from the recruiter's choice, never the first position (AIV-P1-471, AGENTS.md 1.5). */}
      <Chip tone={m.recommended ? 'info' : 'neutral'} className="mx-6 mt-6 self-center">
        {m.recommended ? t('recommended') : t('option', { n: index + 1 })}
      </Chip>
      <div className="flex flex-1 flex-col items-center gap-3 p-6 text-center">
        <h2 id={`${id}-name`} className="text-section font-bold">
          {name}
        </h2>
        <Ring
          size="summary"
          value={m.match}
          label={tr('score.backed', { backed: m.match })}
          unit={t('backed')}
          unavailableLabel={tr('score.unavailable')}
        />
        <span className="flex flex-col text-meta text-text-2">
          <span>{m.verified === null ? t('verifiedNone') : t('verifiedShare', { percent: m.verified })}</span>
          <span>{t('atLevel', { met: m.atLevel.met, of: m.atLevel.of })}</span>
        </span>
        <div className="mt-auto flex w-full flex-col gap-2 text-start">
          <SegmentedControl
            legend={t('legend', { name })}
            options={PAGE_CHOICES.map((value) => ({ value, label: t(`choices.${value}`) }))}
            value={chosen ?? ''}
            disabled={readOnly}
            onValueChange={(value) => choices?.onChoose(m.candidateId, value as (typeof PAGE_CHOICES)[number])}
            aria-invalid={missing}
            {...(missing && { 'aria-describedby': alertId })}
          />
          {chosen === 'question' && (
            <>
              <Label htmlFor={`${id}-question`}>{t('question', { name })}</Label>
              <Textarea
                id={`${id}-question`}
                rows={2}
                maxLength={FEEDBACK_MAX}
                required
                readOnly={readOnly}
                aria-invalid={noText || undefined}
                aria-describedby={noText ? `${id}-question-error` : undefined}
                value={choices?.feedback[m.candidateId] ?? ''}
                onChange={(event) => choices?.onFeedback(m.candidateId, event.target.value)}
              />
              {noText && (
                <span id={`${id}-question-error`} className="text-meta text-err-text">
                  {t('questionRequired')}
                </span>
              )}
            </>
          )}
          {chosen === 'interview' && choices && (
            <JoinFields
              name={name}
              join={choices.joins[m.candidateId] ?? emptyJoin()}
              sent={choices.sentJoins[m.candidateId]}
              readOnly={readOnly}
              toFix={choices.joinToFix.includes(m.candidateId)}
              onChange={(join) => choices.onJoin(m.candidateId, join)}
            />
          )}
        </div>
      </div>
      {(m.strengths.length > 0 || m.gap) && (
        <Accordion title={t('evidence')} toggleLabel={t('showEvidence', { name })}>
          <ul className="flex flex-col gap-2 text-body text-text">
            {m.strengths.map((s) => (
              <li key={s.name}>
                {t(s.source === 'proven' ? 'proven' : s.source === 'interview' ? 'interview' : 'fromCv', {
                  name: s.name,
                })}
              </li>
            ))}
            {m.gap && <li>{t('gap', { name: m.gap })}</li>}
          </ul>
        </Accordion>
      )}
    </SharedCard>
  );
}
