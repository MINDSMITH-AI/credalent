import { useTranslations } from '@credalent/i18n/react';
import { ArrowRightIcon, Button, buttonClassName, SparkleIcon, Tooltip } from '@credalent/ui';
import type { Route } from 'next';
import Link from 'next/link';
import { useEffect, useRef } from 'react';
import type { CalibrateData, CardsView } from '../domain/calibrate.ts';
import type { DraftView } from '../domain/draft.ts';
import type { SuggestionController } from '../domain/suggestion.ts';
import { CalibrateCard } from './CalibrateCard.tsx';
import { DraftPreview } from './DraftPreview.tsx';
import { SuggestedChange } from './SuggestedChange.tsx';

type Ready = Extract<CalibrateData, { status: 'ready' }>;

// The job pages are built from an opaque job id, which typed routes cannot check.
const interviews = (jobId: string) => `/app/jobs/${jobId}/interviews` as Route;

/** "Skip to Interviews" and "Go to Interviews": an arrow-right icon, the word in the tooltip and the `aria-label`. */
function ToInterviews({ jobId, label }: { jobId: string; label: string }) {
  return (
    <Tooltip content={label}>
      <Link href={interviews(jobId)} aria-label={label} className={buttonClassName('secondary', 'iconOnly')}>
        <ArrowRightIcon />
      </Link>
    </Tooltip>
  );
}

/** "Agreement so far": the member's own count, each other person's, and the candidates they moved the same way. */
export function AgreementSummary({ data }: { data: Ready }) {
  const t = useTranslations('calibrate.agreement');
  const { mine, others, movedTogether } = data;
  return (
    <section
      aria-labelledby="calibrate-agreement"
      className="flex flex-col gap-3 rounded-card border border-border bg-surface p-5 shadow-1"
    >
      <h2 id="calibrate-agreement" className="font-display text-section text-text">
        {t('title')}
      </h2>
      <div className="flex items-center gap-3">
        <span className="font-display text-title whitespace-nowrap text-text tabular-nums">{t('count', mine)}</span>
        <span className="text-meta text-text-2">
          {t('by', { name: mine.name })}
          {mine.drafted > 0 && ` · ${t('drafted', { count: mine.drafted })}`}
          {others.map((other) => (
            <span key={other.name} className="block">
              {t('other', other)}
            </span>
          ))}
        </span>
      </div>
      {/* shortcut: "Both of you" names two people; word it by count when a third person calibrates one job. */}
      {movedTogether.map((m) => (
        <p key={m.rank} className="text-text-2">
          {t('moved', { name: m.name ?? t('unnamed'), view: m.view, rank: m.rank })}
        </p>
      ))}
    </section>
  );
}

/**
 * The Calibrate page (Calibrate artboard, AIV-P2-071), optional and never a gate. Deviations, each from the owner's
 * word of 10 Dec 2026 unless noted: "Skip to Interviews" beside the title and "Go to Interviews" are icon-only with a
 * tooltip; the view radios are icon-only with a tooltip and the chosen view is also in words on the card; the title is
 * "Calibrate", the step's name, not "Calibrate the ranking" (one name per step, AIV-P1-337), over a one-line intro (the
 * 72ch cap); the intro says the step is optional; "Calibrate with AI" (sparkle and words, the one
 * primary button), its failure line and its preview of the drafted views (DraftPreview, AIV-P2-142) are not on the
 * artboard; the AI count shows only when above 0. The "Suggested rubric change" section's own deviations are listed in
 * SuggestedChange (#514). The app's own header, sidebar and assistant stay the shell's.
 */
export function Calibrate({
  data,
  cards,
  draft,
  canDraft,
  suggestion,
}: {
  data: CalibrateData;
  cards: CardsView;
  draft: DraftView;
  /** Whether "Calibrate with AI" can run here: off, the button is not shown (no dead control). */
  canDraft: boolean;
  suggestion: SuggestionController;
}) {
  const t = useTranslations('calibrate');
  // Discard, Escape and "Confirm all" close the preview, which replaced the button: focus returns to it (WCAG 2.4.3).
  const ai = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(false);
  useEffect(() => {
    if (wasOpen.current && draft.status !== 'open') ai.current?.focus();
    wasOpen.current = draft.status === 'open';
  }, [draft.status]);
  return (
    <section aria-labelledby="calibrate-title" className="flex flex-col gap-6 self-stretch">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h2 id="calibrate-title" className="font-display text-section text-text">
            {t('title')}
          </h2>
          <p className="text-body text-text-2">{t('intro')}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canDraft && data.status === 'ready' && draft.status !== 'open' && (
            <Button
              ref={ai}
              variant="primary"
              aria-busy={draft.status === 'drafting' || undefined}
              onClick={draft.onDraft}
            >
              <SparkleIcon />
              {draft.status === 'drafting' ? t('aiPending') : t('ai')}
            </Button>
          )}
          <ToInterviews jobId={data.jobId} label={t('skip')} />
        </div>
      </div>
      {draft.status === 'failed' && (
        <p role="alert" className="text-body text-err-text">
          {t('aiFailed')}
        </p>
      )}
      {data.status === 'ready' ? (
        <div className="flex flex-wrap items-start gap-6">
          <ReadyBody data={data} cards={cards} draft={draft} suggestion={suggestion} />
        </div>
      ) : (
        <p className="max-w-[72ch] text-body text-text-2">
          {t(data.status === 'awaitingRubric' ? 'awaitingRubric' : 'nobody')}
        </p>
      )}
    </section>
  );
}

function ReadyBody({
  data,
  cards,
  draft,
  suggestion,
}: {
  data: Ready;
  cards: CardsView;
  draft: DraftView;
  suggestion: SuggestionController;
}) {
  const t = useTranslations('calibrate');
  const six = data.cards.length === 6;
  return (
    <>
      <section
        aria-labelledby="calibrate-six"
        className="min-w-0 flex-[7_1_35rem] rounded-card border border-border bg-surface shadow-1"
      >
        <div className="flex flex-col gap-1 px-5 pt-5 pb-3">
          <h2 id="calibrate-six" className="font-display text-section text-text">
            {t('six')}
          </h2>
          <p className="text-meta text-text-2">{t(six ? 'sixIntro' : 'fewer')}</p>
        </div>
        {draft.status === 'open' ? (
          <DraftPreview
            six={data.cards}
            cards={draft.cards}
            confirmable={draft.confirmable}
            onConfirm={draft.onConfirm}
            onDiscard={draft.onDiscard}
            onEdit={draft.onEdit}
            onLeaveOut={draft.onLeaveOut}
            onChoose={draft.onChoose}
            onReason={draft.onReason}
          />
        ) : (
          <ol className="m-0 list-none p-0">
            {data.cards.map((card) => (
              <CalibrateCard
                key={card.candidateId}
                card={card}
                state={cards.state(card.candidateId)}
                focusReason={cards.focus?.candidateId === card.candidateId ? cards.focus : null}
                onChoose={(view, focus) => cards.onChoose(card.candidateId, view, focus)}
                onReason={(text) => cards.onReason(card.candidateId, text)}
                onLeave={() => cards.onLeave(card.candidateId)}
                onRetry={() => cards.onRetry(card.candidateId)}
              />
            ))}
          </ol>
        )}
      </section>
      <div className="flex min-w-0 flex-[4_1_20rem] flex-col gap-6">
        <AgreementSummary data={data} />
        <SuggestedChange controller={suggestion} canPropose={data.canPropose} />
        <section
          aria-labelledby="calibrate-done"
          className="flex flex-col gap-3 rounded-card border border-border bg-surface p-5 shadow-1"
        >
          <h2 id="calibrate-done" className="font-display text-section text-text">
            {t('done.title')}
          </h2>
          <p className="text-text-2">{t('done.body')}</p>
          <div>
            <ToInterviews jobId={data.jobId} label={t('go')} />
          </div>
        </section>
      </div>
    </>
  );
}
