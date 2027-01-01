'use client';
// AIV-P1-563 adds a separate skill assessment to this artboard. The default rank stays competency-only.
// Candidate profile redesign: the page is board 5.2c (docs/01-design/artboards/CandidateNew.dc.html): the header, the ink
// band (Glance.tsx), "Against what the job needs" (AgainstNeed.tsx), "How the score got here" (ScoreTimeline.tsx), then
// "Why", "Ask in the interview" and "Notes" beside "The evidence behind it" (EvidenceCards.tsx), each with its deviations.
// It replaces AIV-P1-264's Simple mode page (board S.4), whose "Where {name} stands" and "Skills" the board does not draw:
// the rank is a figure of the band, and the skills are the rows of "Against what the job needs". Deviations here:
// - the board's "Ask Credalent" button and assistant panel, search box and "Synthetic demo data" chip are the shell's
//   (AIV-P2-028 for the panel);
// - the header keeps "Previous candidate", "Next candidate" and "Start interview" or "Open scorecard" beside "Compare
//   with #2 and #3" (AIV-P1-165 §11, §12), and the job line adds the application's stage and "Correct name";
// - "Compare with #2 and #3" compares with the two highest-ranked other assessed candidates, so a candidate who is not
//   #1 reads "Compare with #1 and #2"; none is offered before the candidate is assessed;
// - "On this page" links each section, which the board does not draw (AIV-P1-165 §11);
// - below the evidence, "Full detail" keeps what the board does not draw: the fit with the full ScoreWithUncertainty
//   line and "Why they are ranked here" with its cited phrases (every score cites its evidence, AGENTS.md 1.6), listed
//   profiles, duplicate notes and their resolution (on the evidence cards), "Correct name", the CV's status and "Try
//   again", and "Across your jobs". Its deviations follow;
// - "Notes" (NotesPanel) is a card in the left column, as the board draws it, with its own team-notes controls;
// - "The evidence behind it" is EvidenceCards' accordion, one card per competency with its sources, limits and cited
//   words, not the board's one-line rows, because a score must show the exact source it rests on (AGENTS.md 1.6).
// Deviation (AIV-P1-202): "Correct name" sits after the job line in the shared header, not beside the name.
// Deviation (AIV-P1-165 §15): copy follows the plain-words pass ("scoring guide", "evidence score", provenance in
// plain words, "N of 100"), not the artboard's terms.
// Deviation (AIV-P1-469): no artboard draws "Add a work link" (beside Archive) or the links members added (with the
// listed profiles under "Full detail"); see AddWorkLink and ListedProfiles.
// Deviations from R-Candidate (AIV-P1-511; the owner keeps this 5.2c layout, so these stay open on #1468): no violet Note
// "Suggested question." with its two buttons (the questions are the "Ask in the interview" card), and no one
// "Competencies" card of Score-bar rows (EvidenceCards' accordion carries each competency's Score bar and each item's
// Chain; AgainstNeed keeps its own rows); the band keeps the ink panel in light mode (data-theme="dark") where
// R-Candidate draws a white card header with the ring, and its tiles are Kpi cards, not the artboard's flat Stat pair.
// The Score bar is the level bar (0 to 5, the same bar at 8 px for competency levels), not the artboard's 0 to 100: no
// per-competency percentage is stored. A Chain says "Verified" only for an item a second source confirms (AGENTS.md 1.6).
// Deviation (AIV-P2-140): no artboard draws Archive; the header carries the shared Archived chip (icon and word) and an
// Archive (destructive) or Restore item in the header's Actions menu (AIV-P1-694), opening the shared preview-confirm card.
// AIV-P2-162: while ARCHIVE_SHOWN is false, only archived people have these controls (no Archive item).

import { useTranslations } from '@credalent/i18n/react';
import {
  Agent,
  ArchiveIcon,
  Breadcrumb,
  Button,
  buttonClassName,
  Card,
  Chip,
  Empty,
  EvidenceHighlight,
  IconButton,
  Menu,
  type MenuItem,
  Note,
  PageHeader,
  ScoreWithUncertainty,
  Skeleton,
  StatusBadge,
  SuccessBanner,
  ValueBasis,
} from '@credalent/ui';
import { Archive, ArchiveRestore, Ellipsis, Link2, Pencil, TriangleAlert } from 'lucide-react';
import type { Route } from 'next';
import { catchError } from 'next/error';
import { Suspense, use, type ReactNode } from 'react';
import Link from 'next/link';
import { AiFeedback, type FeedbackTarget, type FeedbackView } from '@/features/ai-feedback';
import { jobPageHref } from '@/features/job-header/domain/jobHeader.ts';
import { StageLine } from '@/features/ranking';
import { offJob, rankOf, type CandidateRow } from '@/features/ranking/domain/ranking.ts';
import { ARCHIVE_SHOWN } from '@/features/people/domain/archive.ts';
import type { ProfileActions } from '../domain/actions.ts';
import { IN_PROGRESS, inProgressCv, type CvRetryView, type CvView } from '../domain/cvStatus.ts';
import type { ContradictionView } from '../domain/contradictions.ts';
import type { DuplicateView } from '../domain/duplicates.ts';
import type { NameView } from '../domain/name.ts';
import type { RereadView } from '../domain/reread.ts';
import { evidenceAnchor, SECTIONS, type Fit, type ProfileData, type ProfileExplanation } from '../domain/profile.ts';
import { findingsOf, type HistoryView, type RolesView } from '../domain/history.ts';
import { CvCard } from './CvCard.tsx';
import { FilesRead } from './FilesRead.tsx';
import { ReferencePanel, GitHubChecks } from './ReferencePanel.tsx';
import { AcrossJobs } from './AcrossJobs.tsx';
import { AgainstNeed } from './AgainstNeed.tsx';
import { CorrectName } from './CorrectName.tsx';
import { CvStatusLine } from './CvStatusLine.tsx';
import { EvidenceCards } from './EvidenceCards.tsx';
import { compareItem, GlanceActions, GlanceSummary, GlanceWhy, goesOn } from './Glance.tsx';
import { ListedProfiles } from './ListedProfiles.tsx';
import { SkillAssessment } from './SkillAssessment.tsx';
import { ScoreTimeline } from './ScoreTimeline.tsx';

// Deviation (AIV-P1-256, owner's word, 4 Dec 2026): the Fit card opens with one status line (the shared StatusBadge:
// icon, words and colour), the same as on the candidate's ranking row. The artboard draws none on the fit block. It is
// never a verdict, never the error or the amber status, and never highlighted (AGENTS.md 1.5, 1.6).
// Deviation (AIV-P1-256, scope widened by the owner, 4 Dec 2026): above it, what the CV itself says (CvFacts: the
// current position, and the CV statements this job does not score), marked as CV statements, not verified; and a
// GitHub profile not read yet is listed like one that could not be read (ListedProfiles). The artboard draws none.

// AIV-P1-043: the top of the candidate evidence profile, from the Candidate artboard
// (docs/01-design/artboards/Candidate.dc.html): breadcrumb, name, subtitle, the fit block and "Why she is ranked here".
// "Against what the job needs" under it is AgainstNeed (AIV-P1-044) and "Competency by competency" is EvidenceCards
// (AIV-P1-045), each with its own deviations.
// Deviations, each for a later ticket or a rule:
// - no "Compare" button: a comparison starts from the candidates ticked on the ranking (AIV-P1-047), and one
//   candidate alone is nothing to compare;
// - no "Request evidence" button, preview card or "sent" note: the drafted preview is AIV-P1-038 (#102) and sending is
//   AIV-P1-039 (#103); no preview is faked here;
// - the one primary button is the summary's "Choose for interview", beside "Add to shortlist" (AIV-P1-264): each opens
//   the ranking's own preview (`banner`), and nothing changes until a person confirms;
// - "Previous candidate" and "Next candidate", in the ranking's order, "Start interview" or "Open scorecard" for a
//   candidate with an open interview, "Correct name" and the "On this page" links, none of which the artboard draws
//   (AIV-P1-165 §8, §11, §12);
// - "Candidates" in the breadcrumb links to Candidates (all jobs, AIV-P1-048) only for members who may open it (admins and
//   recruiters); for a hiring owner or interviewer it stays text; opened from the Inbox, the trail is "Inbox / name";
// - the subtitle is the job and the application's intake stage ("Senior AI Engineer · New"), not "Round 1 complete · in
//   the Round 2 shortlist pack": rounds are AIV-P2-007 (#121) and the pack line AIV-P2-011 (#125);
// - the feature folder is `evidence-profile`, not the ticket's `candidate-profile`: every `features/candidate-*` folder is
//   candidate-site code to the architecture rules (ADR-009), which may not read the recruiter session;
// - "Roles without an approved rubric are not assessed." says "Jobs": the catalogue never calls a job a role
//   (packages/i18n/test/copy.test.ts);
// - "her" and "she" are "their" and "they": a person's gender is not recorded (ticket: pronoun-neutral copy);
// - "#1 of 64" ("Tied #7–19 of 64" in a shared claims-only band, AIV-P2-164) counts the candidates the ranking lists (assessed on the approved rubric version), as the ranked table does;
// - a cited phrase is highlighted under its statement with its source's label, not inside the sentence: statements
//   cite an evidence item's quoted words (AIV-P1-033). It links to that item on its evidence card (AIV-P1-045), the
//   first card that cites it when it backs two competencies, and stays plain text if no card cites the item;
// - "Summary written from the evidence" shows when the explanation is the template (AIV-P1-033), which the artboard does not draw;
//   nor "Explanation unavailable, try again" when it could not be read or stored this time (AIV-P1-421), nor the two
//   loading lines while it is still being written (AIV-P1-779);
// - the fit line sits beside the big score, under the bar, not under both: it is the shared ScoreWithUncertainty's caption;
// - a line under the fit gives the figures' basis, "Observed" (AGENTS.md 1.7), which the artboard does not draw;
// - the big score is the 28 px title size, not 40 px, and the card's padding is the shared Card's 16 px, not 24 px:
//   the tokens and @credalent/ui have neither;
// - the subtitle is the 14/20 px body size, not 15/22 px, and the "Why" heading the 16 px card size, not 15 px: the
//   tokens have no 15 px step;
// - a candidate not yet scored on the approved rubric shows where their CV is ("Reading the CV…", "We could not read
//   this CV. Try again.", AIV-P1-165 §7 and AIV-P1-134) with a secondary "Try again" for admins and recruiters, or
//   "Not yet scored", basis "Not yet available" (AGENTS.md 1.7), when nothing is known of a CV;
// - until a name is read from the CV, the name is the uploaded file's name (admins and recruiters), never "Unnamed
//   applicant" (AIV-P1-165 §7);
// - a line under the fit card says how many CV lines were read but could not be used (AIV-P1-156, AIV-P1-782), which the
//   artboard does not draw;
// - "Needs live verification" is the page's `children`, SuggestedQuestions (AIV-P1-113), headed "Interview questions"
//   (AIV-P1-165 §11), with its own deviations;
// - the score history (AIV-P1-046) is ScoreTimeline, "How the score got here", and "Across your roles" (AcrossJobs, headed
//   "Across your jobs") is a full-width card in "Full detail" (AIV-P1-046), each with its own deviations;
// - a GitHub profile the CV lists that could not be read is a claim card under the evidence (ListedProfiles,
//   AIV-P1-179), with its own deviations;
// - no Credalent assistant panel or "Ask Credalent": AIV-P2-028 (#142); the sidebar, search and top bar are the shell's;
// - "Helpful", "Not helpful" and "Correct…" under the fit line and under "Why they are ranked here" (AiFeedback,
//   AIV-P1-126), for members other than interviewers, which the artboard does not draw: awaiting the owner's or
//   designer's approval.

/** Simple mode's figures (AIV-P1-264): the candidate's ranking row, null when the ranking does not list them, and every row. */
type GlanceData = { row: CandidateRow | null; rows: CandidateRow[] };

/** The "On this page" label of each section: Simple mode's headings, then the full detail's. */
const INDEX_LABEL = {
  questions: 'evidenceProfile.simple.ask',
  evidence: 'evidenceProfile.simple.proof',
  detail: 'evidenceProfile.simple.detail',
  needs: 'candidateProfile.index.needs',
  history: 'candidateProfile.index.history',
  notes: 'candidateProfile.index.notes',
  roles: 'candidateProfile.index.roles',
} as const;

export type CandidateProfileView =
  { status: 'loading' } | { status: 'error'; onRetry: () => void } | ({ status: 'ready' } & ProfileData);

export function CandidateProfile({
  view,
  linkCandidates = false,
  fromInbox = false,
  retry,
  reread,
  actions,
  rename,
  resolve,
  contradictions,
  target,
  onTargetClosed,
  banner,
  planNext,
  removal,
  children,
  history,
  notes,
  facts,
  answers,
  roles,
  feedback,
  glance = { row: null, rows: [] },
  onArchive,
  addLink,
  ask = null,
}: {
  view: CandidateProfileView;
  /** Simple mode's summary, the band and "Why" read the job's ranking (AIV-P1-264). */
  glance?: GlanceData;
  /** The server's answer to whether this member may open Candidates (all jobs). */
  linkCandidates?: boolean;
  /** Opened from the Inbox by a member who may open it: the breadcrumb leads back there, not to the job's ranking. */
  fromInbox?: boolean;
  /** "Try again" on a CV that could not be read or assessed; offered only where the server put a retry on the CV. */
  retry?: CvRetryView | undefined;
  /** "Re-read CV and links" on the CV card (AIV-P1-703); offered only where the server put it on a CV. */
  reread?: RereadView | undefined;
  /** The primary action, the interview and Previous / Next (AIV-P1-165 §11, §12). */
  actions?: ProfileActions | undefined;
  /** "Correct name", for the members the server allows it (admins and recruiters, AIV-P1-165 §8). */
  rename?: NameView | undefined;
  /** "Archive" or "Restore" (AIV-P2-140), opening its preview; for admins and recruiters, decided on the server. */
  onArchive?: (() => void) | undefined;
  /** "Add a work link" (AIV-P1-469), from the feature that owns it: its menu action and its dialog (no trigger of its own); for admins and recruiters, decided on the server. */
  addLink?: { onOpen: () => void; dialog: ReactNode } | false | undefined;
  /** Opens the assistant drawer with a question (the shell's `useAskAssistant`, read in the page); null: no strip is drawn. */
  ask?: ((question: string) => void) | null | undefined;
  /** "Resolve" on an "Also submitted by another applicant" note (AIV-P1-133); the server shows notes only to those who may. */
  resolve?: DuplicateView | undefined;
  /** "Resolve" on a flagged contradiction (AIV-P2-063), for those who may. */
  contradictions?: ContradictionView | undefined;
  /** The element id the address's #fragment names: the competency that holds it is opened (AIV-P1-257). */
  target?: string | undefined;
  /** The competency holding `target` was closed by hand (AIV-P1-257): the page drops the fragment. */
  onTargetClosed?: (() => void) | undefined;
  /** The primary action's preview and its success message, from the feature that owns the action. */
  /** "Plan Round 2" (AIV-P1-784), with `actions.nextRound`: the summary's one primary button. */
  planNext?: ReactNode;
  /** "Remove from job" or "Restore to job" (AIV-P1-465): a secondary action in the summary's own row, after its buttons. */
  removal?: ReactNode;
  banner?: ReactNode;
  /** "Interview questions"; absent when the candidate has no result on the approved rubric. */
  children?: ReactNode;
  /** "How the score got here" (AIV-P1-046), newest first; none drawn while it is empty. */
  history?: HistoryView | null | undefined;
  /** "Notes" (AIV-P1-208), the job's team notes on the candidate; absent with no workspace. */
  notes?: ReactNode;
  /** "Practical facts" (AIV-P2-163), below "Notes"; absent with no workspace. */
  facts?: ReactNode;
  /** "Answers to your request" (AIV-P1-276), under "The proof behind it"; absent when no request was sent. */
  answers?: ReactNode;
  /** "Across your jobs" (AIV-P1-046): the jobs the member may see that the person applied to. */
  roles?: RolesView | null | undefined;
  /** Feedback on the rank line and the explanation (AIV-P1-126); absent for a member who may not give it. */
  feedback?: ((target: FeedbackTarget) => FeedbackView) | undefined;
}) {
  const t = useTranslations();
  if (view.status !== 'ready')
    return (
      <>
        <PageHeader
          breadcrumb={<Breadcrumb label={t('breadcrumb.label')} items={[t('shell.nav.candidates')]} />}
          title={t('candidateProfile.title')}
        />
        {view.status === 'loading' ? (
          <Card loading loadingLabel={t('candidateProfile.loading')} />
        ) : (
          <Card flush>
            <Empty
              level={2}
              title={t('errors.title')}
              error={{
                icon: <TriangleAlert aria-hidden="true" className="size-5" />,
                retryLabel: t('errors.retry'),
                onRetry: view.onRetry,
                lost: t('errors.nothingLost'),
              }}
            />
          </Card>
        )}
      </>
    );
  // "Unnamed applicant" on every page; the file tells two such people apart (AIV-P1-800).
  const name = view.fileName
    ? t('ranking.nameNotReadFile', { file: view.fileName })
    : (view.name ?? t('ranking.unnamed'));
  const score = glance.row?.score ?? null;
  // No score is on its way by itself now: the summary says where the CV stopped, and the Fit card does not repeat it.
  const stopped =
    view.fit.status === 'not_scored' &&
    !!view.cv &&
    !view.cv.held &&
    !IN_PROGRESS.includes(view.cv.state) &&
    !view.hired &&
    !glance.row?.noEvidence;
  const notShared = view.needs.some((need) => need.notShared && need.proven < need.needed);
  const hasLeft = Boolean(score || children || notes || facts);
  return (
    // An empty success banner is a live region waiting for its words: taken out of the flow, it adds no gap above the
    // Fit card, as the artboard spaces it (AIV-P1-172), and is still in place to announce them.
    <>
      <PageHeader
        breadcrumb={
          <Breadcrumb
            label={t('breadcrumb.label')}
            items={
              fromInbox
                ? [
                    <Link key="inbox" href="/app/inbox">
                      {t('shell.nav.inbox')}
                    </Link>,
                    name,
                  ]
                : [
                    linkCandidates ? (
                      <Link key="candidates" href="/app/candidates">
                        {t('shell.nav.candidates')}
                      </Link>
                    ) : (
                      t('shell.nav.candidates')
                    ),
                    // jobPageHref builds the path from the job id, which typed routes cannot check.
                    <Link key="ranking" href={jobPageHref(view.jobId, 'candidates') as Route}>
                      {t('candidateProfile.backToRanking', { job: view.jobTitle })}
                    </Link>,
                    name,
                  ]
            }
          />
        }
        title={name}
        description={
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <span>
              {[view.jobTitle, view.client].flatMap((part) => (part ? [`${part} · `] : []))}
              {view.hired ? t('people.all.only.hired') : <StageLine row={view} assessed={view.assessed === true} />}
            </span>
            {/* AIV-P2-140: the profile still opens for an archived person; the icon and the word say so. */}
            {view.archived && <Chip icon={<ArchiveIcon />}>{t('candidateProfile.archived')}</Chip>}
          </div>
        }
        actions={
          <HeaderActions
            actions={actions}
            compare={score ? glance : null}
            jobId={view.jobId}
            more={[
              ...(rename
                ? [
                    {
                      id: 'name',
                      label: t('candidateProfile.name.open'),
                      icon: <Pencil aria-hidden="true" className="size-4" />,
                      onSelect: () => rename.onOpenChange(true),
                    },
                  ]
                : []),
              ...(onArchive && (view.archived || ARCHIVE_SHOWN)
                ? [
                    {
                      id: 'archive',
                      label: t(view.archived ? 'people.archive.restore' : 'people.archive.archive'),
                      icon: view.archived ? (
                        <ArchiveRestore aria-hidden="true" className="size-4" />
                      ) : (
                        <Archive aria-hidden="true" className="size-4" />
                      ),
                      destructive: !view.archived,
                      onSelect: onArchive,
                    },
                  ]
                : []),
              ...(addLink
                ? [
                    {
                      id: 'link',
                      label: t('evidence.addLink.open'),
                      icon: <Link2 aria-hidden="true" className="size-4" />,
                      onSelect: addLink.onOpen,
                    },
                  ]
                : []),
            ]}
          />
        }
      />
      {rename && <CorrectName view={rename} />}
      {addLink && addLink.dialog}
      <div className="flex flex-col gap-6 [&>output:empty]:absolute">
        {ask && (
          <Agent
            prompt={t('candidateProfile.agent.prompt')}
            suggestions={[{ id: 'weakest', label: t('candidateProfile.agent.weakest') }]}
            onSelect={() => ask(t('candidateProfile.agent.weakest'))}
            actions={[t('mcp.titles.get_candidate_evidence')]}
          />
        )}
        <nav aria-label={t('candidateProfile.index.label')}>
          <ul className="flex flex-wrap gap-x-4 gap-y-1 text-meta">
            {SECTIONS.filter(
              (section) =>
                section === 'detail' ||
                (section === 'needs' && view.needs.length > 0) ||
                (section === 'evidence' && (view.competencies.length > 0 || view.notes.length > 0)) ||
                (section === 'questions' && Boolean(children)) ||
                (section === 'history' && Boolean(history?.length)) ||
                (section === 'notes' && Boolean(notes)) ||
                (section === 'roles' && Boolean(roles?.jobs.length)),
            ).map((section) => (
              <li key={section}>
                <a
                  href={`#${section}`}
                  className="rounded-xs text-text underline underline-offset-2"
                  // The heading takes focus, so the next Tab and a screen reader start from the section (WCAG 2.4.3).
                  onClick={() => document.getElementById(section)?.focus()}
                >
                  {t(INDEX_LABEL[section])}
                </a>
              </li>
            ))}
          </ul>
        </nav>
        {view.closed && <Note className="max-w-none">{t('jobHeader.closedBanner')}</Note>}
        {rename && <SuccessBanner>{rename.done && t('candidateProfile.name.done')}</SuccessBanner>}
        {banner}
        <GlanceSummary
          row={glance.row}
          rows={glance.rows}
          name={name}
          hired={view.hired}
          cvFacts={view.cvFacts}
          cv={stopped ? view.cv : null}
          retry={retry}
          onAddName={
            rename && view.fileName && !(view.cv && inProgressCv(view.cv)) ? () => rename.onOpenChange(true) : undefined
          }
          requestedAt={actions?.requestedAt}
          requestState={actions?.requestState}
          requestFailure={actions?.requestFailure}
          nextRound={actions?.nextRound}
          mayAsk={!!actions?.requestEvidence}
          notShared={notShared}
          actions={
            actions && (
              <GlanceActions
                assess={actions.assess}
                invite={actions.invite}
                shortlist={actions.shortlist}
                planNext={planNext}
                requestEvidence={actions.requestEvidence}
                focusRequestEvidence={actions.focusRequestEvidence}
                removal={removal}
                // A candidate with no evidence to score has nothing backed either: Request evidence leads (AIV-P1-325),
                // unless a request already waits for them (AIV-P1-466), their answer waits to be reviewed (AIV-P2-165) or
                // they said they cannot share something (AIV-P1-783).
                nothingBacked={
                  !view.hired &&
                  // Off the job, nothing is asked first (AIV-P1-782): "Restore to job" comes before that.
                  !(glance.row && offJob(glance.row.stage)) &&
                  !actions.requestedAt &&
                  actions.requestState !== 'answered' &&
                  !notShared &&
                  !(glance.row && goesOn(glance.row)) &&
                  (glance.row?.noEvidence === true || score?.backedScore === 0)
                }
              />
            )
          }
        />
        {view.needs.length > 0 && <AgainstNeed rows={view.needs} onRequest={actions?.requestCompetency} />}
        {history && history.length > 0 && <ScoreTimeline steps={history} headingId="history" />}
        <div className={`grid items-start gap-6 ${hasLeft ? 'lg:grid-cols-2' : ''}`}>
          {hasLeft && (
            <div className="flex min-w-0 flex-col gap-6">
              {score && <GlanceWhy skills={score.skills} />}
              {children}
              {notes}
              {facts}
            </div>
          )}
          <div className="flex min-w-0 flex-col gap-6">
            {(view.competencies.length > 0 || view.notes.length > 0) && (
              <EvidenceCards
                cards={view.competencies}
                notes={view.notes}
                resolve={resolve}
                contradictions={contradictions}
                target={target}
                onTargetClosed={onTargetClosed}
                findings={findingsOf(history)}
                upTo={view.fit.status === 'scored' ? view.fit.upperBound : null}
                needs={view.needs}
                readings={view.codeReadings}
              />
            )}
            {view.githubChecks && (
              <GitHubChecks
                checks={view.githubChecks}
                read={view.readRepositories ?? []}
                name={view.name}
                onRequest={actions?.requestEvidence}
              />
            )}
            {view.cvDownloads && (
              <CvCard cvs={view.cvDownloads} name={view.name ?? t('ranking.unnamed')} reread={reread} />
            )}
            {view.filesRead && <FilesRead repositories={view.filesRead} />}
            {(view.referenceHref || view.references) && <ReferencePanel view={view} />}
            {answers}
          </div>
        </div>
        <section aria-labelledby="detail" className="flex flex-col gap-6 border-t border-border pt-6">
          <h2 id="detail" tabIndex={-1} className="scroll-mt-6 font-display text-section text-text">
            {t('evidenceProfile.simple.detail')}
          </h2>
          <Card>
            <div className="flex flex-wrap items-start gap-x-10 gap-y-6">
              <section className="flex min-w-0 flex-[1_1_280px] flex-col gap-3">
                <h2 id="fit" tabIndex={-1} className="scroll-mt-6 font-display text-section text-text">
                  {t('candidateProfile.fitTitle', { job: view.jobTitle })}
                </h2>
                <FitBlock fit={view.fit} cv={stopped ? null : view.cv} name={name} retry={retry} />
                {feedback && view.resultId && (
                  <AiFeedback view={feedback({ subjectKind: 'ranking', subjectId: view.resultId })} />
                )}
              </section>
              {view.fit.status === 'scored' && (
                <section className="flex min-w-0 flex-[2_1_420px] flex-col gap-2">
                  <h3 className="text-card text-text">{t('candidateProfile.whyTitle')}</h3>
                  {/* Keyed by the result: a refresh after a new assessment shows the loading lines, where React would
                      otherwise hold the old page until the model answers (AIV-P1-779). */}
                  <WhyBoundary key={view.resultId}>
                    <Suspense fallback={<WhyLoading />}>
                      <Why
                        explanation={view.explanation}
                        onCards={new Set(view.competencies.flatMap((card) => card.items.map((item) => item.id)))}
                        feedback={
                          feedback && view.resultId
                            ? feedback({ subjectKind: 'explanation', subjectId: view.resultId })
                            : null
                        }
                      />
                    </Suspense>
                  </WhyBoundary>
                </section>
              )}
            </div>
          </Card>
          <SkillAssessment
            sources={view.skillSources}
            score={view.skillScore}
            cards={view.competencies}
            gaps={view.skillGaps}
            onAsk={actions?.requestSkill}
            {...(view.fit.status === 'scored' && {
              fit: { backed: view.fit.backedScore, upTo: view.fit.upperBound },
            })}
          />
          {view.uncitedLinkCount > 0 && (
            <p className="flex max-w-[72ch] items-start gap-2 text-body text-text">
              <svg
                aria-hidden="true"
                viewBox="0 0 16 16"
                className="mt-1 size-3.5 shrink-0"
                fill="none"
                stroke="currentColor"
              >
                <path strokeWidth="1.75" d="M8 7v4.5M8 4.5v.25M14 8A6 6 0 1 1 2 8a6 6 0 0 1 12 0" />
              </svg>
              {t('candidateProfile.uncited', { count: view.uncitedLinkCount })}
            </p>
          )}
          {(view.listedProfiles.length > 0 ||
            view.unavailableRepositories.length > 0 ||
            view.addedLinks.length > 0 ||
            view.cvLinks.length > 0 ||
            view.cvLinksNotRead > 0) && (
            <ListedProfiles
              claims={view.listedProfiles}
              unavailableRepositories={view.unavailableRepositories}
              addedLinks={view.addedLinks}
              cvLinks={view.cvLinks}
              cvLinksNotRead={view.cvLinksNotRead}
              onRequestEvidence={actions?.requestEvidence ?? null}
              onRequestLink={actions?.requestLink ?? null}
            />
          )}
          {roles && roles.jobs.length > 0 && <AcrossJobs roles={roles} />}
        </section>
      </div>
    </>
  );
}

/** "Previous candidate" or "Next candidate": at either end of the ranking it stays in place, disabled. */
function Neighbour({ href, label }: { href: string | null; label: string }) {
  return href ? (
    // profileHref builds the path from opaque ids, which typed routes cannot check.
    <Link href={href as Route} className={buttonClassName('secondary', 'compact')}>
      {label}
    </Link>
  ) : (
    <Button size="compact" disabled>
      {label}
    </Button>
  );
}

/**
 * The header's actions (AIV-P1-694): the interview as the one primary (or, with none, nothing), Previous / Next in the
 * ranking's order, and "More actions" for Compare and the actions on the candidate's record. A header holds actions only.
 */
function HeaderActions({
  actions,
  compare,
  jobId,
  more,
}: {
  actions: ProfileActions | undefined;
  compare: GlanceData | null;
  jobId: string;
  more: readonly (Extract<MenuItem, { onSelect: () => void }> & { id: string })[];
}) {
  const t = useTranslations();
  const ts = useTranslations('evidenceProfile.simple');
  const interview = actions?.interview;
  const compareTo = compareItem(ts, compare?.rows ?? [], compare?.row?.personId ?? '', jobId);
  const items: MenuItem[] = [...(compareTo ? [compareTo] : []), ...more];
  return (
    <div className="flex flex-wrap items-center gap-2 md:justify-end">
      {interview?.kind === 'start' ? (
        <Button disabled={interview.pending} onClick={interview.onStart}>
          {t('interviews.start')}
        </Button>
      ) : interview?.kind === 'open' ? (
        // interview.href is built from opaque ids, which typed routes cannot check.
        <Link href={interview.href as Route} className={buttonClassName('secondary')}>
          {t('interviews.openScorecard')}
        </Link>
      ) : null}
      {actions && (
        <>
          <Neighbour href={actions.previous} label={t('candidateProfile.previous')} />
          <Neighbour href={actions.next} label={t('candidateProfile.next')} />
        </>
      )}
      {items.length > 0 && (
        <Menu
          trigger={
            <IconButton
              label={t('candidateProfile.actions')}
              icon={<Ellipsis aria-hidden="true" className="size-4" />}
            />
          }
          items={items}
        />
      )}
    </div>
  );
}

function FitBlock({
  fit,
  cv,
  name,
  retry,
}: {
  fit: Fit;
  cv: CvView | null;
  name: string;
  retry: CvRetryView | undefined;
}) {
  const t = useTranslations();
  const tRank = useTranslations('ranking');
  if (fit.status === 'awaiting_rubric')
    return (
      <>
        <p className="text-body text-text-2">{t('candidateProfile.awaitingRubric')}</p>
        {cv && cv.state !== 'afterApproval' && <CvStatusLine cv={cv} name={name} retry={retry} />}
      </>
    );
  if (fit.status === 'not_scored' && cv) return <CvStatusLine cv={cv} name={name} retry={retry} />;
  if (fit.status === 'not_scored')
    return (
      <p className="flex flex-wrap items-center gap-2 text-body text-text">
        {t('ranking.notScored')}
        <ValueBasis basis="not-available" label={t('ranking.notYetAvailable')} />
      </p>
    );
  // "68 of 100 backed by evidence · up to 84 if their two open claims hold · at the needed level on 4 of 6 competencies · #1 of 64"
  const line = (backed: number, upTo?: number) =>
    [
      t('score.backed', { backed }),
      upTo !== undefined && t('candidateProfile.upTo', { upTo, claims: fit.openClaims }),
      t('candidateProfile.meetsNeed', { meets: fit.meetsNeed, count: fit.competencyCount }),
      !fit.removed &&
        t('candidateProfile.rank', {
          position: rankOf(tRank, { ...fit, claimsOnly: fit.backedScore === 0 }, fit.ranked),
          notAssessed: fit.notAssessed,
        }),
    ]
      .filter(Boolean)
      .join(' · ');
  return (
    <>
      {/* SAFETY: a status orders attention only; it is the ranking row's own line, never a verdict (AGENTS.md 1.5). */}
      {fit.glance && (
        <p>
          <StatusBadge
            status={fit.glance.status}
            label={t(`ranking.glance.${fit.glance.key}`, { meets: fit.glance.meets, count: fit.glance.count })}
          />
        </p>
      )}
      <div className="flex items-start gap-4">
        {/* The line beside the bar says the number again, with its meaning, so this one is for the eye only. */}
        {/* Drawn only for values ScoreWithUncertainty accepts, so no number ever stands beside "Score unavailable". */}
        {fit.backedScore >= 0 && fit.backedScore <= fit.upperBound && fit.upperBound <= 100 && (
          <span aria-hidden="true" className="font-display text-title tracking-tight text-text tabular-nums">
            {fit.backedScore}
          </span>
        )}
        <span className="min-w-0 flex-1 pt-2">
          <ScoreWithUncertainty
            backed={fit.backedScore}
            upTo={fit.upperBound}
            backedLabel={(backed) => line(backed)}
            captionLabel={line}
            upToLabel={(upTo) => t('score.upToCompact', { upTo })}
            unavailableLabel={t('score.unavailable')}
          />
        </span>
      </div>
      <p className="flex flex-wrap items-center gap-2 text-meta text-text-2">
        <ValueBasis basis="observed" label={t('ranking.observed')} />
        {t('ranking.basis')}
      </p>
    </>
  );
}

function WhyLoading() {
  const t = useTranslations('candidateProfile');
  return (
    <output className="flex flex-col gap-2">
      <span className="sr-only">{t('explanationLoading')}</span>
      <Skeleton className="h-4 w-full" />
      <Skeleton className="h-4 w-full" />
      <Skeleton className="h-4 w-3/4" />
    </output>
  );
}

// A stream cut while the explanation is on its way rejects its promise: the line says so, and the rest of the profile
// stays. `catchError` lets Next's own 403, 404 and redirect errors through.
const WhyBoundary = catchError(function WhyFailed() {
  return <RankingWhy explanation="unavailable" onCards={new Set()} />;
});

/** The explanation once it is here, with its feedback; suspends while it is still being written (AIV-P1-779). */
function Why({
  explanation,
  onCards,
  feedback,
}: {
  explanation: ProfileData['explanation'];
  onCards: ReadonlySet<string>;
  feedback: FeedbackView | null;
}) {
  // By its `then`, not `instanceof`: a promise sent from a server component need only be a thenable.
  const value =
    explanation && typeof explanation === 'object' && 'then' in explanation ? use(explanation) : explanation;
  return (
    <>
      <RankingWhy explanation={value} onCards={onCards} />
      {feedback && value !== 'unavailable' && value?.statements.length ? <AiFeedback view={feedback} /> : null}
    </>
  );
}

/** "Why they are ranked here" (AIV-P1-033): each statement with its cited words; an item on `onCards` links to its card. */
export function RankingWhy({
  explanation,
  onCards,
}: {
  explanation: ProfileExplanation;
  onCards: ReadonlySet<string>;
}) {
  const t = useTranslations('candidateProfile');
  if (explanation === 'unavailable') return <p className="text-body text-text-2">{t('explanationUnavailable')}</p>;
  if (!explanation || explanation.statements.length === 0)
    return <p className="text-body text-text-2">{t('noExplanation')}</p>;
  return (
    <>
      <ul className="flex list-disc flex-col gap-2 ps-5 text-body text-text">
        {explanation.statements.map((statement, i) => (
          // The model may repeat a sentence, and statements are never reordered.
          <li key={`${i}:${statement.text}`}>
            {statement.text}
            {/* A citation with no item is the snapshot's own figures, which the statement already states. */}
            {statement.citations.map(({ itemId, label, quote }) => {
              if (!itemId) return null;
              const mark = (
                <EvidenceHighlight
                  text={quote}
                  citations={[{ start: 0, end: quote.length, sourceId: itemId }]}
                  markLabel={t('markLabel')}
                  source={t('source', { label })}
                />
              );
              return (
                <span key={itemId + quote} className="mt-1 flex flex-wrap items-baseline gap-x-2 gap-y-1">
                  {/* A plain in-page link: the browser scrolls to the item's card and moves the keyboard's place there. */}
                  {onCards.has(itemId) ? (
                    <a href={`#${evidenceAnchor(itemId)}`} className="rounded-xs">
                      {mark}
                    </a>
                  ) : (
                    <span>{mark}</span>
                  )}
                </span>
              );
            })}
          </li>
        ))}
      </ul>
      {explanation.source === 'template' && <p className="text-meta text-text-2">{t('withoutAi')}</p>}
    </>
  );
}
