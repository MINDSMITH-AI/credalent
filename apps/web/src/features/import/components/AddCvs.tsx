'use client';
// AIV-P1-267, ported to R-Intake in Credalent Blue (AIV-P1-509; docs/01-design/artboards/R-Intake.dc.html), at
// /app/jobs/[jobId]/import. Deviations, each for a rule, a missing back end or a later ticket:
// - AIV-P1-509: the page's H2 stays "Add CVs" (the job step's one name, AIV-P1-337), not "Bring in candidates", under the
//   job header's own H1, and its fourth step reads "Score against scoring guide" (the app never says rubric); the
//   artboard's second line ("Three ways in...") sits under it without the count, as only two are cards here;
// - "Share one link" is the Application links panel (AIV-P3-018) under these cards, not a card in the grid, with a direct
//   and a LinkedIn link and the LinkedIn how-to; shown only while the job is published and the candidate site is open (the
//   CV upload link is made from ChatGPT or Claude: get_cv_upload_link);
// - "Import an export" says "From a CSV or Excel file", the exports the sheet import reads, not "your ATS, LinkedIn";
// - the progress card has no "About 2 minutes left" (no measured basis, AGENTS.md 1.7) and no Mix: "Evidence links
//   found" reads "Not yet available", as nothing counts them; the cards stay on the page after a save, so "Add more CVs"
//   and the earlier drop-zone-only stage are gone; "Just scored", the Ring and the suggestion Kpis are kept from S.2;
//   the hand-built bucket bar and legend are dropped: the Kpis state each count with its basis;
// - "From your ATS", "Forward by email", "Use the 21 sample CVs" and "Keep it open" are not shown: no ATS connector, no
//   inbound address and no sample set exist, and "Keep it open" waits for the owner to say what it means;
// - the drop card reads "PDF, Word, JPG or PNG, or a zip or folder of PDF and Word files, up to 1,000 at once."
//   (images: AIV-P1-757, not drawn) with "Up to 10 MB each." at the button, and adds a "Choose a folder" button (AIV-P2-166); the Add CVs dialog it opens states the limits again;
// - dropped or chosen files open the existing Add CVs dialog (AIV-P1-019, AIV-P1-102, AIV-P1-104): the source, the
//   check before adding and the right-to-process confirmation stay, so nothing is added until the recruiter confirms;
// - the upload icon sits on the subtle surface in ink, not on the highlighter, which marks cited evidence only
//   (DESIGN.md); the "Just scored" rows carry no green tick, as status colour never travels alone;
// - "about a minute left. You can leave this page. We email you when it is ready." is dropped: there is no measured
//   basis for the time (AGENTS.md 1.7) and no completion email; the page refreshes itself while CVs are assessed
//   or while it is empty (useLiveRefresh, as the ranking does), not through TanStack Query, which the app does not use;
// - "N need a look" links to the Inbox's "CV needs a look" view, which lists every open job's new applications whose CV
//   a person must read, not this job's alone; the done line counts the CVs assessed, with its "Observed" marker, and
//   has no tick icon; the share done is drawn with the shared Ring, its word "done" under the figure;
// - applicants with no CV on record ten minutes after arriving (a sheet row without a CV link) do not keep the page on
//   "Reading";
// - the done summary's suggestions are four shared Kpis, each marked Observed (AGENTS.md 1.7): "Ready to interview",
//   "To verify first" ("Strong match, little of it verified", as on Results, AIV-P1-263), the highest score, and
//   "Needs evidence" with the maybes beside it, so the lower buckets stay visible (AGENTS.md 1.5, epic AIV-P1-E16);
//   "People" counts the people of the latest save, not the job's, and says so;
// - "From a CSV or Excel file" (AIV-P1-103) is the "Import an export" card beside the drop card; the job picker of the
//   earlier page is gone: the Jobs list and the job header choose the job;
// - while a job's scoring guide is not approved, a note says scoring starts once it is, with a link to it;
// - the prototype's "Skip ahead to the result" is not built; the shell (navigation, search, assistant) is the app's;
// - AIV-P1-284: a line the board does not draw sums up the newest add, "20 people · 2 merged in this batch · 3 possible
//   duplicates to check" (AIV-P1-474: each clause only when not zero), by the results page's duplicate rule, the
//   count a link to the results page.

import { useTranslations } from '@credalent/i18n/react';
import {
  Agent,
  ArrowRightIcon,
  buttonClassName,
  Card,
  FilePicker,
  Kpi,
  Link as TextLink,
  Ring,
  Steps,
  Tile,
  UploadIcon,
  ValueBasis,
  Button,
} from '@credalent/ui';
import type { Route } from 'next';
import Link from 'next/link';
import { useRef, type ComponentProps, type ReactNode } from 'react';
import { AddApplicantsDialog } from '@/features/add-applicants';
import type { AddCvsView, BatchSummary } from '../domain/addCvs.ts';

export type AddCvsProps = {
  view: AddCvsView;
  hrefs: { results: Route; sheet: Route; inbox: Route; rubric: Route };
  /** Files dropped or chosen: the page opens the Add CVs dialog with them. */
  onFiles: (files: File[]) => void;
  onFolder: ComponentProps<typeof AddApplicantsDialog>['onSelectFolder'];
  /** The Add CVs dialog's state, from its controller; it has no trigger of its own here. */
  upload: Omit<ComponentProps<typeof AddApplicantsDialog>, 'trigger' | 'onCloseAutoFocus'>;
  /** A suggestion of the assistant strip: opens Ask Credalent with that question. */
  onAsk?: ((question: string) => void) | null | undefined;
};

export function AddCvs({ view, hrefs, onFiles, onFolder, upload, onAsk }: AddCvsProps) {
  const t = useTranslations('importPage.simple');
  const titles = useTranslations('mcp.titles');
  // Focus returns to "Choose files" when the dialog closes, else to the heading.
  const chooser = useRef<HTMLButtonElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1.5">
        <h2 ref={heading} tabIndex={-1} className="font-display text-section text-text">
          {t('title')}
        </h2>
        <p className="text-body text-text-2">{t('subtitle')}</p>
      </div>
      <AddApplicantsDialog
        {...upload}
        trigger={null}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          (chooser.current ?? heading.current)?.focus();
        }}
      />
      {onAsk && (
        <Agent
          prompt={t('agent.prompt')}
          suggestions={[{ id: 'addCvs', label: titles('add_cvs_from_chat') }]}
          // The dialog's preview and confirmation stay: nothing is added until the recruiter confirms.
          onSelect={() => upload.onOpenChange(true)}
          actions={[titles('get_cv_upload_link')]}
          confirmNote={t('agent.confirmNote')}
        />
      )}
      {view.awaitingRubric && (
        <p className="flex flex-wrap items-baseline gap-x-2 text-body text-text">
          {view.stage === 'waiting' && <span>{t('waiting', { count: view.received })}</span>}
          <span>{t('awaitingRubric')}</span>
          <Link href={hrefs.rubric} className="underline underline-offset-3">
            {t('approveGuide')}
          </Link>
        </p>
      )}
      <div className="grid grid-cols-[repeat(auto-fit,minmax(280px,1fr))] gap-4">
        <Card as="section" aria-labelledby="way-drop" contentClassName="flex flex-col items-start gap-3">
          <Tile className="size-12">
            <UploadIcon className="size-5" />
          </Tile>
          <h3 id="way-drop" className="text-card text-text">
            {t('wayDrop')}
          </h3>
          <p className="text-meta text-text-2">{t('wayDropHint')}</p>
          <FilePicker
            label={t('choose')}
            hint={t('dropHint')}
            accept={upload.accept}
            multiple
            buttonRef={chooser}
            dropText={t('drop')}
            onSelect={onFiles}
            folder={{ label: t('chooseFolder'), onSelect: onFolder }}
          />
        </Card>
        <Card as="section" aria-labelledby="way-sheet" contentClassName="flex flex-col items-start gap-3">
          <Tile className="size-12">
            <UploadIcon className="size-5" />
          </Tile>
          <h3 id="way-sheet" className="text-card text-text">
            {t('waySheet')}
          </h3>
          <p className="text-meta text-text-2">{t('fromSheet')}</p>
          <Link href={hrefs.sheet} className={buttonClassName('secondary')}>
            {t('chooseFile')}
          </Link>
        </Card>
      </div>
      {view.batch && view.stage !== 'empty' && <Batch batch={view.batch} results={hrefs.results} />}
      {view.stage !== 'empty' && <Progress view={view} hrefs={hrefs} />}
    </div>
  );
}

/** The newest add's summary (AIV-P1-284), by the results page's duplicate rule; a possible duplicate merges nothing. */
function Batch({ batch, results }: { batch: BatchSummary; results: Route }) {
  const t = useTranslations('importPage.simple');
  const link = (chunks: ReactNode) => (
    <Link href={results} className="underline underline-offset-3">
      {chunks}
    </Link>
  );
  return (
    <p className="text-body text-text">
      {t('batch', { people: batch.people })}
      {batch.merged > 0 && t('batchMerged', { merged: batch.merged })}
      {batch.matched > 0 && t.rich('batchMatched', { matched: batch.matched, results: link })}
    </p>
  );
}

function NeedLook({ count, inbox }: { count: number; inbox: Route }) {
  const t = useTranslations('importPage.simple');
  if (count === 0) return null;
  return (
    <Link href={inbox} className="text-body font-bold text-text underline underline-offset-3">
      {t('needLook', { count })}
    </Link>
  );
}

/** Read, merge, find evidence, score: where the job's CVs stand, every figure observed (AGENTS.md 1.7). */
function Progress({ view, hrefs }: { view: AddCvsView; hrefs: AddCvsProps['hrefs'] }) {
  const t = useTranslations('importPage.simple');
  const reading = view.stage === 'reading';
  const done = view.stage === 'done' ? view.done : null;
  const tile = { basis: 'observed' as const, basisLabel: t('observed'), notAvailableLabel: t('notYetAvailable') };
  // Read and merged once a CV is in; scoring waits for the guide, else it is the one step running. Someone held stops
  // after "Merge duplicates" until a person picks them (AIV-P2-161).
  const current =
    view.notAssessed > 0 ? 2 : view.stage === 'done' ? 4 : view.assessed > 0 || view.awaitingRubric ? 3 : 2;
  return (
    <Card as="section" aria-labelledby="progress-title" contentClassName="flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-6">
        {reading && (
          <Ring
            size="summary"
            value={view.percentDone}
            label={t('percentDone', { percent: view.percentDone })}
            unit={t('doneUnit')}
            percentSign={t('percentSign')}
            unavailableLabel={t('notYetAvailable')}
          />
        )}
        <div className="flex flex-[1_1_300px] flex-col gap-1.5">
          {/* <output> is a polite status: each new count is announced, not every refresh. */}
          <output id="progress-title" className="flex flex-col gap-0.5">
            <span className="font-display text-section font-bold text-text">
              {done && view.notAssessed > 0 && view.assessed === 0
                ? t('readNotAssessed', { count: view.notAssessed })
                : done
                  ? done.took
                    ? t('done', { count: view.assessed, ...done.took })
                    : t('doneNone')
                  : t('reading', { count: view.received })}
            </span>
            <span className="text-body text-text-2">{t('assessedCount', { count: view.finished })}</span>
            {view.notAssessed > 0 && <span className="text-body text-text-2">{t('notAssessedHint')}</span>}
          </output>
          {done?.took && <ValueBasis basis="observed" label={t('observed')} />}
          <NeedLook count={view.needLook} inbox={hrefs.inbox} />
        </div>
      </div>
      <Steps
        steps={[t('stepRead'), t('stepMerge'), t('stepEvidence'), t('stepScore')]}
        current={current}
        label={t('steps')}
        doneLabel={t('stepDone')}
      />
      <div className="grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-4">
        <Kpi label={t('cvsRead')} value={String(view.received)} {...tile} />
        <Kpi
          label={t('people')}
          value={view.batch ? String(view.batch.people) : null}
          detail={view.batch ? t('duplicatesMerged', { count: view.batch.merged }) : undefined}
          {...tile}
        />
        <Kpi label={t('evidenceLinks')} value={null} {...tile} />
        <Kpi label={t('scoredSoFar')} value={String(view.assessed)} {...tile} />
      </div>
      {view.justScored.length > 0 && (
        <section aria-labelledby="just-scored" className="flex flex-col gap-2">
          <h3 id="just-scored" className="text-card text-text">
            {t('justScored')}
          </h3>
          <ul className="flex flex-col">
            {view.justScored.map((s) => (
              <li key={s.id} className="flex items-center gap-2.5 border-t border-border py-2 text-body text-text">
                <span className="flex-1">{s.name ?? t('unnamed')}</span>
                <span className="font-bold tabular-nums">{t('match', { value: s.match })}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {done && !(view.notAssessed > 0 && view.assessed === 0) && <Suggestions done={done} />}
      <div className="flex flex-wrap items-center gap-4">
        {done && (
          <Link href={hrefs.results} className={buttonClassName('primary')}>
            {t('seeResults')}
          </Link>
        )}
        <TextLink href="/app/inbox">
          {t('openInbox')}
          <ArrowRightIcon />
        </TextLink>
      </div>
    </Card>
  );
}

function Suggestions({ done }: { done: NonNullable<AddCvsView['done']> }) {
  const t = useTranslations('importPage.simple');
  const tile = { basis: 'observed' as const, basisLabel: t('observed'), notAvailableLabel: t('notYetAvailable') };
  return (
    <div className="grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-4">
      <Kpi label={t('ready')} value={String(done.buckets.interview)} detail={t('readyDetail')} {...tile} />
      <Kpi
        label={t('verifyFirst')}
        value={String(done.buckets.verifyFirst)}
        detail={t('verifyFirstDetail')}
        {...tile}
      />
      <Kpi
        label={t('moreEvidence')}
        value={String(done.buckets.moreEvidence)}
        detail={t('moreEvidenceDetail', { maybe: done.buckets.maybe })}
        {...tile}
      />
      <Kpi
        label={t('best')}
        value={done.best ? t('match', { value: done.best.match }) : null}
        detail={done.best ? (done.best.name ?? t('unnamed')) : t('noBest')}
        {...tile}
      />
    </div>
  );
}

/** loading.tsx: the title, and a card announcing the load. */
export function AddCvsLoading() {
  const t = useTranslations('importPage.simple');
  return (
    <div className="flex flex-col gap-6">
      <h2 className="font-display text-section text-text">{t('title')}</h2>
      <Card loading loadingLabel={t('loading')} />
    </div>
  );
}

/** error.tsx: the page could not be read; the title stays, with a way to try again. */
export function AddCvsFailed({ onRetry }: { onRetry: () => void }) {
  const t = useTranslations('importPage.simple');
  return (
    <div className="flex flex-col items-start gap-3">
      <h2 className="font-display text-section text-text">{t('title')}</h2>
      <p role="alert" className="text-body text-text">
        {t('failed')}
      </p>
      <Button onClick={onRetry}>{t('retry')}</Button>
    </div>
  );
}
