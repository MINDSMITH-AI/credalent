'use client';
// AIV-P1-563 adds a separate skill assessment to this artboard. The default rank stays competency-only.
// AIV-P1-513: the comparison on its Credalent Blue artboard (docs/01-design/artboards/R-Compare.dc.html), keeping every
// Simple mode S.5 decision (AIV-P1-265, docs/01-design/artboards/SimpleCompare.dc.html): title and subtitle, "Change
// candidates" and the one primary send, the assistant strip, one column per candidate (Ring, name, "Top pick" or "Meets
// N of M") on the same skill rows, then a card per candidate with one strength and one gap in words, then "How they
// differ" (the page's `children`, Tradeoffs.tsx, with its own deviations).
// Deviations, each for an owner decision, a rule or a later ticket:
// - each column names the candidate above the Ring, not under it: names come before scores (AIV-P1-787, F106);
// - the title stays "Compare candidates", not "Compare the top 3": the candidates are whoever was ticked, and the page's
//   title names the page, never how many or who (the browser tab reads "Compare · {job}");
// - the subtitle says "scoring guide", not "rubric": one name per thing (DESIGN.md, AIV-P1-337);
// - "Send shortlist to Falcon Pay" names the job's client ("Add these to a shortlist" with none, or for a member who
//   may not see clients) and opens today's add-to-pack preview-confirm (AIV-P1-165 §10) until the send-shortlist page
//   lands (AIV-P1-268): nothing is sent from this page, and it is offered only to members the server lets add to a pack;
// - the assistant strip shows only when the page is given a way to ask (`onAsk`, wired at integration); its question is
//   the drawer's own for this page, naming nobody (AssistantPanel), not the board's "between Hessa and Sara";
// - each skill row is the shared NeedLevelBar on the rubric's 0 to 5 levels (solid proven, striped claim, the need's
//   tick, the proven level beside it) with Simple mode's ★, not the board's 0 to 100 bar: per-skill scores are levels
//   here, and the ★ marks the one candidate strictly highest (a tie marks nobody), on an ink outline with the
//   accessible name "Strongest" (DESIGN.md, Simple mode); each row names its weight and need under the skill;
// - "Top pick" is the computed safest pick (strictly highest match, suggested Interview), so it may be nobody, not
//   always the first column; it is a Chip with a ★ and its word, never colour alone; the review state (SuggestionBadge,
//   "Needs more evidence" and the rest) stays under it, which the board does not draw;
// - the Ring is the shared 112 px summary size, not the board's 96 px (@credalent/ui has 128, 112 and 64);
// - the Ring is the backed score only, its dotted arc the claims, named "68 of 100 backed by evidence · up to 84 if
//   claims hold" (Simple mode's Match); a candidate not yet scored keeps their column, reading "Not yet scored", basis
//   "Not yet available" (AGENTS.md 1.5, 1.7); a line under the table gives the figures' basis, "Observed";
// - the cards under the table have no initials avatar (@credalent/ui has none yet); they keep Simple mode's computed
//   lines (safest pick, "Pick … if … matters most"), skills won and the verified share, which the board does not draw;
//   the strength and gap are computed from proven levels (strengthAndGap), never AI text;
// - 2 to 10 candidates, in rank order (owner decision 26 Nov 2026): the board draws 3; with more, the candidate columns
//   scroll sideways and the skill column stays in view;
// - inside the job's own frame (AIV-P1-495), the title is the page's h2 and the breadcrumb is the job header's, so the
//   page has one h1 and one breadcrumb;
// - printed (AIV-P1-165), the actions and assistant strip are left out and a line under the subtitle reads
//   "Prepared <date> · Confidential": a hand-off the browser prints, nothing sent or generated;
// - the table's header band starts at the card's top edge; the artboard leaves card padding above its white header,
//   which under the grey band read as an empty strip (AIV-P1-776);
// - the sidebar, search and top bar are the shell's.

import { useTranslations } from '@credalent/i18n/react';
import {
  Agent,
  Button,
  buttonClassName,
  Card,
  Chip,
  LevelMeter,
  NeedLevelBar,
  PageHeader,
  Ring,
  ScoreKey,
  SendIcon,
  StatusBadge,
  SuccessBanner,
  ValueBasis,
  PeopleIcon,
} from '@credalent/ui';
import type { Route } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { profileHref } from '@/features/evidence-profile/domain/profile.ts';
import { SKILL_STATE_TONE, skillAnchor } from '@/features/evidence-profile/domain/skillGaps.ts';
import { AddToPack, SuggestionBadge } from '@/features/ranking';
import { packHref, type PackView } from '@/features/ranking/domain/pack.ts';
import { rowName, type CandidateRow } from '@/features/ranking/domain/ranking.ts';
import { SkillFit } from '@/features/ranking';
import { formatScore, scoreOf } from '@/features/ranking/domain/score.ts';
import { verifiedPercent } from '@/features/ranking/domain/simple.ts';
import {
  MAX_COMPARE,
  MIN_COMPARE,
  inSentence,
  recommendations,
  skillsWon,
  strengthAndGap,
  type CompareData,
  type CompareRow,
  type Recommendations,
  type SkillCompareRow,
} from '../domain/compare.ts';

export type CompareView = { status: 'error'; onRetry: () => void } | CompareData;

export function Compare({
  view,
  pack,
  children,
  onAsk,
}: {
  view: CompareView;
  /** Asks Ask Credalent a question (the assistant strip); without it the strip is not shown, so it is never dead. */
  onAsk?: ((question: string) => void) | undefined;
  /** "Send shortlist to …" and its preview-confirm, for a member the server lets add to a pack. */
  pack?: PackView | undefined;
  children?: ReactNode;
}) {
  const t = useTranslations();
  const title = t('compare.title');
  if (view.status === 'error')
    return (
      <>
        <PageHeader step title={title} />
        <div role="alert" className="flex flex-wrap items-center gap-3 text-body text-text">
          {t('compare.error')}
          <Button size="compact" onClick={view.onRetry}>
            {t('access.retry')}
          </Button>
        </div>
      </>
    );
  // Built from opaque ids, which typed routes cannot check.
  const changeSelection = (variant: 'primary' | 'secondary') => (
    <Link href={view.selectionHref as Route} className={buttonClassName(variant)}>
      <PeopleIcon className="size-4 shrink-0" />
      {t('compare.changeSelection')}
    </Link>
  );
  if (view.status !== 'ready')
    return (
      <>
        <PageHeader step title={title} />
        <div className="flex flex-col gap-6">
          <p className="text-body text-text">{t('compare.tooFew', { min: MIN_COMPARE, max: MAX_COMPARE })}</p>
          <div>{changeSelection('primary')}</div>
        </div>
      </>
    );
  const { candidates, rows } = view;
  const lines = recommendations(candidates, rows);
  const nameOf = (row: CandidateRow) => rowName(row, t('ranking.unnamed'), t('ranking.nameNotRead'));
  return (
    <>
      <PageHeader
        step
        title={title}
        description={
          <>
            {rows.length === 0
              ? t('compare.awaitingRubric', { job: view.jobTitle })
              : t('compare.subtitle', { job: view.jobTitle })}
            <span className="hidden text-meta text-text-2 print:block">
              {t('decisionPack.preview.prepared', { date: view.preparedAt })}
            </span>
          </>
        }
        actions={
          <div className="flex flex-wrap gap-2 print:hidden">
            {changeSelection('secondary')}
            {pack && view.packs && (
              // One primary button: this one, until the preview's Confirm is on screen.
              <Button
                variant={pack.preview ? 'secondary' : 'primary'}
                onClick={() => pack.onPreview(candidates.map((row) => row.id))}
              >
                <SendIcon />
                {view.client ? t('compare.simple.send', { client: view.client }) : t('compare.simple.shortlist')}
              </Button>
            )}
          </div>
        }
      />
      <div className="flex flex-col gap-6">
        {onAsk && <Ask onAsk={onAsk} />}
        {pack && (
          <div className="flex flex-col gap-4 print:hidden">
            <SuccessBanner>
              {pack.done && (
                <>
                  {t('ranking.pack.done', { count: pack.done.added, name: pack.done.name })}{' '}
                  {/* packHref builds the path from opaque ids, which typed routes cannot check. */}
                  <Link href={packHref(view.jobId, pack.done.packId) as Route} className="underline underline-offset-3">
                    {t('ranking.pack.open')}
                  </Link>
                </>
              )}
            </SuccessBanner>
            <AddToPack view={pack} />
          </div>
        )}
        <Card className="min-w-0">
          {/* Every column's name is a link and every ★ a stop, so the keyboard reaches (and scrolls to) each one. */}
          {/* AIV-P1-776: the header band starts at the card's edge, with no empty strip of card padding above it. */}
          <div className="-mx-6 -mt-6 overflow-x-auto max-sm:-mt-4 print:overflow-visible">
            <table aria-label={t('compare.simple.tableLabel')} className="w-full border-collapse text-start text-body">
              <thead>
                <tr className="bg-surface-subtle text-label text-text-2">
                  <th
                    scope="col"
                    className="sticky start-0 z-10 min-w-45 bg-surface-subtle px-4 py-3 text-start align-bottom"
                  >
                    <span className="sr-only">{t('compare.simple.skill')}</span>
                    <span className="font-normal">
                      <ScoreKey
                        labels={{
                          backed: t('compare.simple.key.backed'),
                          claim: t('compare.simple.key.claim'),
                          unknown: t('compare.simple.key.unknown'),
                        }}
                        column
                      />
                    </span>
                  </th>
                  {candidates.map((c) => (
                    <th key={c.id} scope="col" className="min-w-64 px-4 py-3 text-center align-top last:pe-4">
                      <Head
                        hasSkills={view.skills.length > 0}
                        row={c}
                        name={nameOf(c)}
                        jobId={view.jobId}
                        topPick={lines.safest?.row.personId === c.personId}
                      />
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.competencyId}>
                    <th
                      scope="row"
                      className="sticky start-0 z-10 border-t border-border bg-surface px-4 py-3 text-start align-middle font-bold text-text"
                    >
                      {row.name}
                      <span className="block text-meta font-normal text-text-2 tabular-nums">
                        {t('compare.simple.rowMeta', {
                          weight: row.weightPercent,
                          needed: t('proficiency.level', { level: row.needed }),
                        })}
                      </span>
                    </th>
                    {candidates.map((c) => (
                      <td key={c.id} className="border-t border-border px-4 py-3 align-middle last:pe-4">
                        <Level row={c} skill={row} strongest={lines.strongest.get(row.name) === c.personId} />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-3 flex flex-wrap items-center gap-2 text-meta text-text-2">
            <ValueBasis basis="observed" label={t('ranking.observed')} />
            {t('ranking.basis')}
          </p>
        </Card>
        <Skills skills={view.skills} candidates={candidates} jobId={view.jobId} nameOf={nameOf} />
        <Cards candidates={candidates} rows={rows} lines={lines} nameOf={nameOf} />
        {children}
      </div>
    </>
  );
}

/**
 * The skills beside the competencies (AIV-P1-564): each one's state and level per candidate, with its evidence on their
 * profile. No combined figure.
 */
function Skills({
  skills,
  candidates,
  jobId,
  nameOf,
}: {
  skills: readonly SkillCompareRow[];
  candidates: readonly CandidateRow[];
  jobId: string;
  nameOf: (row: CandidateRow) => string;
}) {
  const t = useTranslations();
  if (skills.length === 0) return null;
  return (
    <Card as="section" aria-labelledby="compare-skills" className="min-w-0">
      <h2 id="compare-skills" className="font-display text-section text-text">
        {t('compare.skills.title')}
      </h2>
      <p className="mb-3 flex flex-wrap items-center gap-2 text-meta text-text-2">
        <ValueBasis basis="observed" label={t('ranking.observed')} />
        {t('compare.skills.basis')}
      </p>
      <div className="-mx-6 overflow-x-auto print:overflow-visible">
        <table aria-labelledby="compare-skills" className="w-full border-collapse text-start text-body">
          <thead>
            <tr className="bg-surface-subtle text-label text-text-2">
              <th scope="col" className="min-w-45 px-4 py-3 text-start">
                {t('compare.skills.skill')}
              </th>
              {candidates.map((c) => (
                <th key={c.id} scope="col" className="min-w-64 px-4 py-3 text-start">
                  {nameOf(c)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {skills.map((skill) => (
              <tr key={skill.id}>
                <th scope="row" className="border-t border-border px-4 py-3 text-start font-bold text-text">
                  {skill.name}
                  <span className="block text-meta font-normal text-text-2">
                    {t('compare.skills.needed', { level: t('proficiency.level', { level: skill.required }) })}
                  </span>
                </th>
                {candidates.map((c) => {
                  const cell = skill.cells[c.personId];
                  return (
                    <td key={c.id} className="border-t border-border px-4 py-3 align-top">
                      {!cell ? (
                        <span className="text-text-2">{t('skillAssessment.pending')}</span>
                      ) : (
                        <span className="flex flex-col items-start gap-1">
                          <StatusBadge
                            status={SKILL_STATE_TONE[cell.state]}
                            label={t(`skillAssessment.state.${cell.state}`)}
                          />
                          {cell.level !== null && (
                            <span>
                              {t('skillAssessment.shown', {
                                level: t('proficiency.level', { level: cell.level }),
                              })}
                              {' · '}
                              {t('skillAssessment.status', {
                                status:
                                  cell.level > skill.required
                                    ? 'exceeds'
                                    : cell.level === skill.required
                                      ? 'met'
                                      : 'below',
                              })}
                            </span>
                          )}
                          {/* profileHref builds the path from opaque ids, which typed routes cannot check. */}
                          <Link
                            href={`${profileHref(c.personId, jobId)}#${skillAnchor(skill.id)}` as Route}
                            className="inline-flex min-h-11 items-center text-action underline underline-offset-3 print:hidden"
                          >
                            {t('compare.skills.evidence')}
                            <span className="sr-only">
                              {t('compare.skills.evidenceFor', { skill: skill.name, name: nameOf(c) })}
                            </span>
                          </Link>
                        </span>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

/** The assistant strip: this page's own questions, asked in the Ask Credalent drawer; `get_ranking` for an agent. */
function Ask({ onAsk }: { onAsk: (question: string) => void }) {
  const t = useTranslations();
  // The drawer's first question for this page (AssistantPanel), which names nobody.
  const question = t('assistant.suggestions.compare.0');
  return (
    <Agent
      className="print:hidden"
      prompt={t('assistant.strip')}
      suggestions={[{ id: question, label: question }]}
      onSelect={onAsk}
      actions={[t('mcp.titles.get_ranking')]}
    />
  );
}

/** A column's header: the name linking to the profile, the Ring (backed score, claims dotted), and its one mark. */
function Head({
  row,
  name,
  jobId,
  topPick,
  hasSkills,
}: {
  row: CandidateRow;
  name: string;
  jobId: string;
  topPick: boolean;
  /** The guide requires skills: the skill score stands beside the competency score (AIV-P1-564), never added to it. */
  hasSkills: boolean;
}) {
  const t = useTranslations();
  const { score } = row;
  const figures = scoreOf(score);
  return (
    <div className="flex flex-col items-center gap-3">
      {/* profileHref builds the path from opaque ids, which typed routes cannot check. */}
      <Link
        href={profileHref(row.personId, jobId) as Route}
        className="text-card font-bold text-text underline-offset-2 hover:underline"
      >
        {name}
      </Link>
      <div className="flex flex-wrap items-start justify-center gap-4">
        <div className="flex flex-col items-center gap-1">
          {hasSkills && <span className="text-meta text-text-2">{t('skillAssessment.competencyScore')}</span>}
          {figures ? (
            <Ring
              size="summary"
              value={figures.backed}
              upTo={figures.upTo}
              label={formatScore(t, figures).caption}
              unit={t('compare.simple.backedUnit')}
              unavailableLabel={t('score.unavailable')}
            />
          ) : (
            <span className="flex flex-wrap items-center justify-center gap-2 text-body text-text">
              {t('ranking.notScored')}
              <ValueBasis basis="not-available" label={t('ranking.notYetAvailable')} />
            </span>
          )}
          {hasSkills && figures && <ValueBasis basis="observed" label={t('ranking.observed')} />}
        </div>
        {(hasSkills || score?.skillFit) && (
          <div className="flex flex-col items-center gap-1">
            <SkillFit score={score?.skillFit} />
            {score?.skillFit && <ValueBasis basis="observed" label={t('ranking.observed')} />}
          </div>
        )}
      </div>
      {score && (
        <span className="flex flex-wrap justify-center gap-2">
          {topPick ? (
            // SAFETY: the top pick is a ★ and its word on an outlined chip, never colour alone (DESIGN.md, Simple mode).
            <Chip tone="info" icon={<span aria-hidden="true">{'★'}</span>}>
              {t('compare.simple.topPick')}
            </Chip>
          ) : (
            <Chip>
              {t('compare.simple.meets', {
                // The assessment's own count, from proven levels: a claim never meets a need (AGENTS.md 1.6).
                meets: score.meetsNeed,
                count: score.competencyCount,
              })}
            </Chip>
          )}
          <SuggestionBadge score={score} />
        </span>
      )}
    </div>
  );
}

/**
 * A card per candidate: one strength and one gap in words, the computed safest-pick or "pick if" line, skills won and
 * the verified share. Computed from the figures on this page, never AI text.
 */
function Cards({
  candidates,
  rows,
  lines,
  nameOf,
}: {
  candidates: readonly CandidateRow[];
  rows: readonly CompareRow[];
  lines: Recommendations;
  nameOf: (row: CandidateRow) => string;
}) {
  const t = useTranslations();
  if (rows.length === 0) return null;
  const { safest, picks } = lines;
  const bucket = (s: Recommendations['picks'][number]['suggestion']) => inSentence(t(`ranking.suggestion.${s}`));
  return (
    <section aria-labelledby="compare-figures" className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
      {/* The cards' h3s sit under this h2, not straight under the page's h1 (WCAG 1.3.1). */}
      <h2 id="compare-figures" className="sr-only">
        {t('compare.simple.recommendations')}
      </h2>
      {candidates.map((c) => {
        const { strength, gap } = strengthAndGap(c, rows, lines.strongest);
        const pick = picks.find((p) => p.row.personId === c.personId);
        const percent = c.score ? verifiedPercent(c.score) : null;
        return (
          <Card key={c.id} as="article" contentClassName="flex flex-col gap-3">
            <h3 className="text-card text-text">{nameOf(c)}</h3>
            {(strength || gap) && (
              <div className="flex flex-wrap gap-2">
                {strength && (
                  <StatusBadge
                    status="supported"
                    label={t(strength.won ? 'compare.simple.strengthWon' : 'compare.simple.strengthMet', {
                      skill: strength.skill,
                    })}
                  />
                )}
                {gap && <StatusBadge status="needsValidation" label={t('compare.simple.gap', { skill: gap })} />}
              </div>
            )}
            {safest?.row.personId === c.personId && (
              <p className="text-body text-text">
                <b className="block font-bold">{t('compare.simple.safest', { name: nameOf(safest.row) })}</b>
                <span className="text-meta text-text-2">
                  {t('compare.simple.safestDetail', {
                    ahead: safest.ahead,
                    verified: safest.verified,
                    wins: safest.wins,
                    count: rows.length,
                  })}
                </span>
              </p>
            )}
            {pick && (
              <p className="text-body text-text">
                <b className="block font-bold">
                  {t('compare.simple.pickIf', { name: nameOf(pick.row), skill: pick.skill })}
                </b>
                <span className="text-meta text-text-2">
                  {safest
                    ? t(pick.suggestion === 'interview' ? 'compare.simple.pickIfSame' : 'compare.simple.pickIfOther', {
                        safest: nameOf(safest.row),
                        suggestion: bucket(pick.suggestion),
                      })
                    : t('compare.simple.pickIfAlone', { suggestion: bucket(pick.suggestion) })}
                </span>
              </p>
            )}
            <div className="mt-auto flex flex-col gap-2">
              <p className="text-body font-bold text-text">
                {t('compare.simple.won', { count: skillsWon(lines.strongest, c.personId) })}
              </p>
              {percent === null ? (
                <span className="text-meta text-text-2">{t('ranking.simple.verifiedUnavailable')}</span>
              ) : (
                <span className="text-meta">
                  <LevelMeter level={Math.round(percent / 20)} label={t('compare.simple.verified', { percent })} />
                </span>
              )}
            </div>
          </Card>
        );
      })}
    </section>
  );
}

/** One candidate's proven level on one skill, the claim beyond it striped, and the ★ when they alone lead it. */
function Level({ row, skill, strongest }: { row: CandidateRow; skill: CompareRow; strongest: boolean }) {
  const t = useTranslations();
  const s = row.score?.skills.find((k) => k.name === skill.name);
  if (!s) return <span className="text-meta text-text-2">{t('ranking.notYetAvailable')}</span>;
  return (
    <span className="flex items-center gap-3">
      <NeedLevelBar
        className="flex-1"
        proven={s.proven}
        claimed={s.claimed}
        needed={s.levelNeeded}
        text={String(s.proven)}
        label={
          s.claimed > s.proven
            ? t('ranking.simple.panel.barClaimed', {
                name: s.name,
                proven: s.proven,
                claimed: s.claimed,
                needed: t('proficiency.level', { level: s.levelNeeded }),
              })
            : s.proven < s.levelNeeded
              ? t('compare.simple.belowNeed', {
                  name: s.name,
                  proven: t('proficiency.level', { level: s.proven }),
                  needed: t('proficiency.level', { level: s.levelNeeded }),
                })
              : t('ranking.simple.panel.bar', {
                  name: s.name,
                  proven: s.proven,
                  needed: t('proficiency.level', { level: s.levelNeeded }),
                })
        }
        unavailableLabel={t('score.unavailable')}
      />
      {strongest ? (
        // SAFETY: the highlighter marks the strongest with a ★, its name and an ink outline, never alone (DESIGN.md).
        <span
          // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- a drawn mark, named as one image
          role="img"
          aria-label={t('compare.simple.strongest')}
          // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- the ★ is a stop so a keyboard user hears who leads (AIV-P1-265)
          tabIndex={0}
          className="grid size-6 shrink-0 place-items-center rounded-control border border-text bg-hl text-meta font-bold text-hl-text"
        >
          <span aria-hidden="true">{'★'}</span>
        </span>
      ) : (
        <span className="size-6 shrink-0" />
      )}
    </span>
  );
}
