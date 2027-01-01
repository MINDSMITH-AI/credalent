'use client';

import { FEEDBACK_MAX } from '@credalent/decisions';
import { useTranslations } from '@credalent/i18n/react';
import {
  Avatar,
  Button,
  Card,
  Chip,
  DataTable,
  Label,
  ScoreWithUncertainty,
  SegmentedControl,
  Textarea,
  type DataTableColumn,
} from '@credalent/ui';
import { useId, useState } from 'react';
import { emptyJoin, PAGE_CHOICES, strongestOf, type ClientPage as Page } from '../domain/client.ts';
import { shownChoice, type ClientChoicesView } from '../domain/pack.ts';
import { ClientDetails } from './ClientDetails.tsx';
import { JoinFields } from './JoinFields.tsx';

// AIV-P1-551: the client's comparison table, one row per candidate (the approved agency report reference, "Client pack"): the name,
// the shared ScoreWithUncertainty (the pack's snapshot), one line of the strongest observed evidence and "Review",
// which opens the details and the hiring owner's feedback. Deviations from the reference:
// - the feedback is the shared SegmentedControl's Interview / Not now / Question (owner, 5 Dec 2026), not a select of
//   Interview / Hold / Pass; a Question needs its text, every other answer takes an optional reason;
// - a row the send found unanswered opens by itself, so the field it names is never hidden;
// - AIV-P1-694: it is the shared DataTable (real table semantics, stacked cards below 768 px); the details are its
//   details row, opened by "Review" or by the send finding the row unanswered;
// - "Recommended" (the recruiter's choice only, AIV-P1-471) stays beside the name; the reference draws none.

type Member = Page['members'][number];

type Headers = [string, string, string, string];

const answerOf = (choices: ClientChoicesView | null, m: Member) =>
  PAGE_CHOICES.find((c) => c === choices?.choices[m.candidateId]);

function NameCell({
  m,
  answer,
  answering,
}: {
  m: Member;
  answer: (typeof PAGE_CHOICES)[number] | undefined;
  answering: boolean;
}) {
  const t = useTranslations('clientPack.report');
  const ts = useTranslations('clientPack.simple');
  const tr = useTranslations();
  return (
    <span className="flex items-center gap-3">
      <Avatar name={m.name ?? ''} />
      <span className="flex min-w-0 flex-col gap-1">
        <strong className="text-body text-text">{m.name ?? tr('ranking.unnamed')}</strong>
        {/* SAFETY: "Recommended" only from the recruiter's choice, never the position (AIV-P1-471, AGENTS.md 1.5). */}
        {m.recommended && (
          <Chip tone="info" className="self-start">
            {ts('recommended')}
          </Chip>
        )}
        {answering && answer && (
          <span className="text-meta text-text-2">
            {t('yourAnswer', { choice: ts(`choices.${shownChoice(answer, m.interviewed ?? false)}`) })}
          </span>
        )}
      </span>
    </span>
  );
}

function ScoreCell({ m }: { m: Member }) {
  const t = useTranslations('clientPack.report');
  const tr = useTranslations();
  const upTo = m.upTo ?? m.match;
  return (
    <span className="flex flex-col gap-1">
      <ScoreWithUncertainty
        compact
        backed={m.match}
        upTo={upTo}
        backedLabel={(backed) => tr('score.backed', { backed })}
        captionLabel={(backed, up) => tr('score.backedUpToCompact', { backed, upTo: up })}
        upToLabel={(up) => tr('score.upToCompact', { upTo: up })}
        scaleLabel={(score) => tr('score.ofHundred', { score })}
        unavailableLabel={tr('score.unavailable')}
      />
      {/* Said only when the range is known: a missing one is not "no claims" (AIV-P1-801). */}
      {m.upTo === m.match && <span className="text-meta text-text-2">{t('noClaim')}</span>}
    </span>
  );
}

function EvidenceCell({ m }: { m: Member }) {
  const t = useTranslations('clientPack.report');
  const ts = useTranslations('clientPack.simple');
  const strongest = strongestOf(m);
  return (
    <span className="text-body text-text">
      {strongest.kind === 'statement'
        ? strongest.text
        : strongest.kind === 'strength'
          ? ts(strongest.strength.source === 'interview' ? 'interview' : 'proven', { name: strongest.strength.name })
          : strongest.kind === 'met'
            ? t('met', { name: strongest.name })
            : t('noInspected')}
    </span>
  );
}

function ReviewButton({ m, shown, onToggle }: { m: Member; shown: boolean; onToggle: () => void }) {
  const t = useTranslations('clientPack.report');
  const tr = useTranslations();
  const name = m.name ?? tr('ranking.unnamed');
  return (
    <Button
      variant="secondary"
      aria-expanded={shown}
      // The details row exists only while shown (DataTable renderDetails).
      aria-controls={shown ? `review-${m.candidateId}` : undefined}
      aria-label={shown ? t('closeName', { name }) : t('reviewName', { name })}
      onClick={onToggle}
    >
      {shown ? t('close') : t('review')}
    </Button>
  );
}

// Built outside render's component definitions, as the ranking table's cells are.
const reportColumns = (
  [candidate, score, evidence, details]: Headers,
  choices: ClientChoicesView | null,
  answering: boolean,
  isShown: (m: Member) => boolean,
  toggle: (m: Member) => void,
): DataTableColumn<Member>[] => [
  {
    id: 'candidate',
    header: candidate,
    cell: (m) => <NameCell m={m} answer={answerOf(choices, m)} answering={answering} />,
  },
  { id: 'score', header: score, cell: (m) => <ScoreCell m={m} /> },
  { id: 'evidence', header: evidence, cell: (m) => <EvidenceCell m={m} /> },
  {
    id: 'details',
    header: details,
    nowrap: true,
    cell: (m) => <ReviewButton m={m} shown={isShown(m)} onToggle={() => toggle(m)} />,
  },
];

export function ClientReportTable({
  page,
  choices,
  readOnly,
  answering,
  alertId,
}: {
  page: Page;
  /** Null in the recruiter's preview: the answers are drawn, disabled. */
  choices: ClientChoicesView | null;
  readOnly: boolean;
  /** False on a decided pack: the recipient reviews, with no feedback to give (AIV-P1-218). */
  answering: boolean;
  alertId: string;
}) {
  const t = useTranslations('clientPack.report');

  const tc = useTranslations('tableCards');
  const [opened, setOpened] = useState<readonly string[]>([]);
  // A row the send found unanswered opens by itself, so the field it names is never hidden.
  const isShown = (m: Member) =>
    opened.includes(m.candidateId) ||
    (choices?.missing.includes(m.candidateId) ?? false) ||
    (choices?.needsText.includes(m.candidateId) ?? false) ||
    (choices?.joinToFix.includes(m.candidateId) ?? false);
  const toggle = (m: Member) =>
    setOpened(isShown(m) ? opened.filter((id) => id !== m.candidateId) : [...opened, m.candidateId]);
  const columns = reportColumns(
    [t('columns.candidate'), t('columns.score'), t('columns.evidence'), t('columns.details')],
    choices,
    answering,
    isShown,
    toggle,
  );
  return (
    <DataTable
      caption={t('tableLabel')}
      columns={columns}
      rows={page.members}
      getRowId={(m) => m.candidateId}
      stackBelow={{
        title: 'candidate',
        action: 'details',
        sortLabel: tc('sortLabel'),
        ascendingLabel: tc('ascending'),
        descendingLabel: tc('descending'),
      }}
      renderDetails={(m) =>
        isShown(m) ? (
          <ClientReportDetails
            member={m}
            page={page}
            choices={choices}
            readOnly={readOnly}
            answering={answering}
            alertId={alertId}
          />
        ) : null
      }
      emptyMessage={t('count', { count: 0 })}
    />
  );
}

/** What "Review" opens: the details and the hiring owner's feedback. */
function ClientReportDetails({
  member: m,
  page,
  choices,
  readOnly,
  answering,
  alertId,
}: {
  member: Member;
  page: Page;
  choices: ClientChoicesView | null;
  readOnly: boolean;
  answering: boolean;
  alertId: string;
}) {
  const t = useTranslations('clientPack.report');
  const ts = useTranslations('clientPack.simple');
  const tr = useTranslations();
  const id = useId();
  const name = m.name ?? tr('ranking.unnamed');
  const chosen = choices?.choices[m.candidateId];
  const missing = choices?.missing.includes(m.candidateId) ?? false;
  const noText = choices?.needsText.includes(m.candidateId) ?? false;
  const toFix = choices?.joinToFix.includes(m.candidateId) ?? false;
  return (
    <Card
      as="section"
      id={`review-${m.candidateId}`}
      tone="inset"
      aria-label={name}
      contentClassName="flex flex-col gap-4 text-start"
    >
      <ClientDetails member={m} decided={page.decided ?? null} nextRound={page.nextRound ?? null} />
      {answering && (
        <div className="flex flex-col gap-2 border-t border-border pt-4 print:hidden">
          <p className="text-meta font-bold text-text-2">{t('feedbackTo', { agency: page.workspace })}</p>
          <SegmentedControl
            legend={ts('legend', { name })}
            options={PAGE_CHOICES.map((value) => ({
              value,
              label: ts(`choices.${shownChoice(value, m.interviewed ?? false)}`),
            }))}
            value={chosen ?? ''}
            disabled={readOnly}
            onValueChange={(value) => choices?.onChoose(m.candidateId, value as (typeof PAGE_CHOICES)[number])}
            aria-invalid={missing}
            {...(missing && { 'aria-describedby': alertId })}
          />
          <Label htmlFor={`${id}-reason`}>
            {chosen === 'question' ? ts('question', { name }) : t('reason', { name })}
          </Label>
          <Textarea
            id={`${id}-reason`}
            rows={2}
            maxLength={FEEDBACK_MAX}
            required={chosen === 'question'}
            readOnly={readOnly}
            aria-invalid={noText || undefined}
            aria-describedby={noText ? `${id}-reason-error` : undefined}
            value={choices?.feedback[m.candidateId] ?? ''}
            onChange={(event) => choices?.onFeedback(m.candidateId, event.target.value)}
          />
          {noText && (
            <span id={`${id}-reason-error`} className="text-meta text-err-text">
              {ts('questionRequired')}
            </span>
          )}
          {chosen === 'interview' && !m.interviewed && choices && (
            <JoinFields
              name={name}
              join={choices.joins[m.candidateId] ?? emptyJoin()}
              sent={choices.sentJoins[m.candidateId]}
              readOnly={readOnly}
              toFix={toFix}
              onChange={(join) => choices.onJoin(m.candidateId, join)}
            />
          )}
        </div>
      )}
    </Card>
  );
}
