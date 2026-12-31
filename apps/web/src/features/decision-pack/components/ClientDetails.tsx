'use client';

import { defaultLocale, formatAmount, formatMoney } from '@credalent/i18n';
import { useFormatter, useTranslations } from '@credalent/i18n/react';
import { Card } from '@credalent/ui';
import { useId } from 'react';
import type { ClientDetail, ClientMember } from '../domain/client.ts';
import type { PackPage, PackPreview, PackQuestions } from '../domain/pack.ts';
import { Needs, SummaryText } from './CardSummary.tsx';
import { roundLabels } from './RecordDecisions.tsx';

// AIV-P1-551: what a row's "Review" opens on the client's report, relocated from the hiring owner's card
// (the former PreviewCard, AIV-P1-176): the verified share and competencies at level, the observed evidence with its numbered
// sources, what is still the candidate's word, Credalent's suggestion (never the recruiter's), the stored interview
// questions, what the recruiter knows (not checked by Credalent) and, on a decided pack, the recorded decision. The
// recruiter's draft preview has no pack yet, so it lists Simple mode's strengths and gap in words only.

export function ClientDetails({
  member: m,
  decided,
  nextRound,
}: {
  member: ClientMember;
  decided: PackPreview['decided'];
  nextRound: PackPage['nextRound'];
}) {
  const t = useTranslations();
  const tc = useTranslations('clientPack.simple');
  const detail = m.detail ?? null;
  const summary = detail?.summary;
  // An interviewer's rating is no work anyone inspected, and nobody is told to ask in an interview already held.
  const shown =
    m.countsInterviews && m.findings?.some((f) => f.rating === 'clearly_shown' || f.rating === 'strongly_shown');
  const labels = {
    strengths: t(shown ? 'decisionPack.preview.strengthsInterview' : 'decisionPack.preview.strengths'),
    risks: t(m.interviewed ? 'decisionPack.preview.risksInterviewed' : 'decisionPack.preview.risks'),
  };
  const questions = detail && <Questions questions={detail.questions} />;
  return (
    <div className="flex flex-col gap-4">
      <p className="text-meta text-text-2">
        {m.verified === null ? tc('verifiedNone') : tc('verifiedShare', { percent: m.verified })}
        {' · '}
        {tc('atLevel', { met: m.atLevel.met, of: m.atLevel.of })}
      </p>
      {m.findings && m.findings.length > 0 && <Findings findings={m.findings} />}
      <p className="text-meta font-bold text-text-2">{t('clientPack.report.evidence')}</p>
      {summary?.status === 'ready' ? (
        <SummaryText
          // SAFETY: with nothing inspected, nothing is listed as proven (AGENTS.md 1.6).
          summary={m.match === 0 ? { ...summary.summary, strengths: [] } : summary.summary}
          labels={{
            ...labels,
            // AIV-P1-471: the AI summary is Credalent's suggestion, never the recruiter's or the agency's word.
            recommendation: t('decisionPack.summary.suggestion'),
            ...(m.match === 0 && { noStrengths: t('decisionPack.preview.noProven') }),
          }}
          // The client sees summaries and sources: a source names its item and links nowhere (AGENTS.md 1.9).
          hrefFor={undefined}
        >
          {questions}
        </SummaryText>
      ) : (
        <>
          {summary?.status === 'preparing' && (
            <output className="block text-body text-text-2">{t('clientPack.report.preparing')}</output>
          )}
          {summary?.status === 'unavailable' ? (
            <div className="grid grid-cols-[repeat(auto-fit,minmax(min(240px,100%),1fr))] gap-x-8 gap-y-4">
              <Needs title={labels.strengths} rows={summary.strengths} empty={t('decisionPack.preview.noStrengths')} />
              <Needs title={labels.risks} rows={summary.risks} empty={t('decisionPack.preview.noRisks')} />
            </div>
          ) : (
            (m.strengths.length > 0 || m.gap) && (
              <ul className="flex flex-col gap-1 text-body text-text">
                {m.strengths.map((s) => (
                  <li key={s.name}>
                    {tc(s.source === 'proven' ? 'proven' : s.source === 'interview' ? 'interview' : 'fromCv', {
                      name: s.name,
                    })}
                  </li>
                ))}
                {m.gap && <li>{tc('gap', { name: m.gap })}</li>}
              </ul>
            )
          )}
          {questions}
        </>
      )}
      {detail && <Facts facts={detail.facts} />}
      {detail?.decision && <Decided decision={detail.decision} decided={decided} next={nextRound} />}
    </div>
  );
}

/** What each interview found, per competency, with the interview as its source (AIV-P1-785): never a note or a name. */
function Findings({ findings }: { findings: NonNullable<ClientMember['findings']> }) {
  const t = useTranslations('decisionPack');
  const tRound = useTranslations('interviews');
  const titleId = useId();
  return (
    <div className="flex flex-col gap-1">
      <span id={titleId} className="text-meta font-bold text-text-2">
        {t('findings.title')}
      </span>
      <ul aria-labelledby={titleId} className="flex flex-col gap-1 text-body text-text">
        {findings.map((f) => {
          const round = f.roundName ?? tRound('roundNumber', { n: f.round });
          return (
            <li key={`${f.round}:${f.competency}:${f.rating}`}>
              {t('findings.line', { name: f.competency, rating: f.rating, round })}{' '}
              <span className="text-meta text-text-2">
                {t('summary.source', { label: t('summary.interviewSource', { round }) })}
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** "Questions worth asking": the stored suggestions, read only; no model is called here. */
function Questions({ questions }: { questions: PackQuestions }) {
  const t = useTranslations('decisionPack.preview');
  const tAll = useTranslations();
  const titleId = useId();
  return (
    <div className="flex flex-col gap-1">
      <span id={titleId} className="text-meta font-bold text-text-2">
        {t('questions')}
      </span>
      {questions.status === 'suggested' ? (
        <ol aria-labelledby={titleId} className="flex list-decimal flex-col gap-2 ps-5 text-body text-text">
          {questions.questions.map((q, i) => (
            // The model may repeat a question, and questions are never reordered.
            <li key={`${i}:${q.text}`}>
              {q.text}
              <span className="block text-meta text-text-2">
                {[
                  ...q.sources.map((label) => label ?? tAll('suggestedQuestions.rubric')),
                  ...(q.code ?? []).map((c) =>
                    tAll(c.startLine === c.endLine ? 'codeReading.line' : 'codeReading.lines', {
                      file: c.file,
                      start: String(c.startLine),
                      end: String(c.endLine),
                    }),
                  ),
                ]
                  .map((label) => tAll('decisionPack.summary.source', { label }))
                  .join(' · ')}
              </span>
            </li>
          ))}
        </ol>
      ) : (
        <p className="text-body text-text">{t(`questionsState.${questions.status}`)}</p>
      )}
    </div>
  );
}

/** "From the recruiter · not checked by Credalent" (AIV-P1-174): shown as given; none of it reaches a score or rank. */
function Facts({ facts }: { facts: ClientDetail['facts'] }) {
  const t = useTranslations('decisionPack.preview.known');
  const tAll = useTranslations();
  const format = useFormatter();
  const titleId = useId();
  const notGiven = t('notGiven');
  const given =
    facts &&
    (facts.notice !== null || facts.salary || facts.location || facts.languages.length > 0 || facts.availability);
  const rows: [string, string][] = facts
    ? [
        [t('notice'), facts.notice === null ? notGiven : t('days', { days: facts.notice })],
        [
          t('salary'),
          !facts.salary
            ? notGiven
            : facts.salary.minMinor === facts.salary.maxMinor
              ? tAll('money.monthly', {
                  amount: formatMoney(
                    { amountMinor: facts.salary.minMinor, currency: facts.salary.currency },
                    defaultLocale,
                  ),
                })
              : tAll('money.monthlyRange', {
                  // Money from integer minor units (AGENTS.md 3.8).
                  min: formatMoney(
                    { amountMinor: facts.salary.minMinor, currency: facts.salary.currency },
                    defaultLocale,
                  ),
                  max: formatAmount(
                    { amountMinor: facts.salary.maxMinor, currency: facts.salary.currency },
                    defaultLocale,
                  ),
                }),
        ],
        [t('location'), facts.location ?? notGiven],
        [t('languages'), facts.languages.length ? format.list(facts.languages, { type: 'unit' }) : notGiven],
        [t('availability'), facts.availability ?? notGiven],
      ]
    : [];
  return (
    <Card tone="inset" contentClassName="flex flex-col gap-2">
      <span id={titleId} className="text-meta font-bold text-text-2">
        {t('title')}
      </span>
      {given ? (
        <dl aria-labelledby={titleId} className="flex flex-col gap-1 text-body">
          {rows.map(([label, value]) => (
            <div key={label} className="flex flex-wrap gap-x-3">
              <dt className="min-w-40 text-text-2">{label}</dt> <dd className="text-text">{value}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className="text-body text-text">{t('none')}</p>
      )}
    </Card>
  );
}

/** The recorded decision on a decided pack (AIV-P1-218): a person's, in words, who and when, never the reason. */
function Decided({
  decision,
  decided,
  next,
}: {
  decision: NonNullable<PackPreview['members'][number]['decision']>;
  decided: PackPreview['decided'];
  next: PackPage['nextRound'];
}) {
  const t = useTranslations('decisionPack');
  const tRecord = useTranslations('decisionPack.record');
  const tRound = useTranslations('interviews');
  return (
    <div className="flex flex-col gap-1 border-t border-border pt-4">
      <span className="text-body font-bold text-text">
        {t('preview.decision', {
          decision:
            decision === 'advance' ? roundLabels(tRecord, tRound, next).advance : t(`record.options.${decision}`),
        })}
      </span>
      {decided && (
        <span className="text-meta text-text-2">
          {decided.by
            ? t('preview.decidedBy', { name: decided.by, date: decided.at })
            : t('preview.decidedOn', { date: decided.at })}
        </span>
      )}
    </div>
  );
}
