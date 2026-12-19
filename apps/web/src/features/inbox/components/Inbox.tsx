'use client';
// AIV-P1-509: the Inbox, ported to R-Inbox (docs/01-design/artboards/R-Inbox.dc.html) in Credalent Blue.
// Deviations, each for a rule, data Credalent does not hold, or a later ticket:
// - the four stage cells (New, Awaiting evidence, Assessed, Not taken forward) are the Inbox's own views as
//   FilterTabs ("Worth your time today", "Needs evidence", "CV needs a look", ...): the Inbox lists new
//   applications only, and the views are saved in the URL; nothing is invented for "Assessed" or "Not taken
//   forward", which live on the ranking;
// - the avatar is a Tile with initials (a people icon with no name), not a circle: no shared avatar exists;
// - the artboard's columns (Mix, flags, action) sit in the row's meta line and its one action, as the shared
//   Expandable row (Accordion) lays them out; a phone shows the same row, its meta wrapping;
// - the must-haves carry the names of the job's approved scoring guide ("Test automation design · backed"); one
//   whose name cannot be read is numbered ("Must-have 1 · backed"); "Strong first pass" and "Evidence on file"
//   chips are not drawn: the app has no such rule, the Mix and the suggested next step say it (AGENTS.md 1.5, 1.7);
//   a claim is hatched and counts zero (AGENTS.md 1.6);
// - "Assess all N" (InboxBulk's AssessAll) previews everyone in the open view, up to the bulk limit (over it, the
//   button says so), and moves nobody until the person confirms; "Run first pass on N" stays the page's one primary
//   while anyone waits for a first pass;
// - The Source filter (AIV-P3-018) is not on the R-Inbox artboard: a labelled Select above the list, shown once two sources are in the Inbox;
// - "Applied via link" and the like are the person's sources in words; the assistant strip shows only for a member
//   who may ask (`onAsk`);
// - the Note reads "First pass only. A full assessment collects evidence for every competency.", not "all six": the
//   count is the job's, not always six;
// - AIV-P1-465 (Remove from job), AIV-P1-023 (the bulk bar, "Add to talent pool"), AIV-P1-333 (Run first pass) and
//   AIV-P1-466 (Request evidence preview) are drawn by no artboard and keep their places above the list;
// - AIV-P2-140: "Was archived on 3 Dec 2026", a neutral chip with the archive icon; no artboard draws it.

import { useTranslations } from '@credalent/i18n/react';
import type { Source } from '@credalent/intake';
import {
  Agent,
  Button,
  buttonClassName,
  Card,
  Checkbox,
  Empty,
  FilterTabs,
  Label,
  Pager,
  ScoreKey,
  Select,
  Toolbar,
} from '@credalent/ui';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { rowsInView, shownViews, type InboxData, type InboxRow, type View } from '../domain/inbox.ts';
import type { InboxBulkView } from '../domain/bulk.ts';
import type { FirstPassView } from '../domain/firstPass.ts';
import { InboxBulk, InboxBulkBar } from './InboxBulk.tsx';
import { InboxFirstPass } from './InboxFirstPass.tsx';
import { InboxRowItem } from './InboxRowItem.tsx';

export type InboxView =
  | { status: 'loading' }
  | { status: 'error'; onRetry: () => void }
  | {
      status: 'ready';
      data: InboxData;
      view: View;
      source: Source | null;
      sources: Source[];
      onSourceChange: (source: string) => void;
      rows: InboxRow[];
      total: number;
      onViewChange: (view: string) => void;
      /** The page shown (from 0), how many there are, and where it starts among `total`. */
      page: number;
      pages: number;
      from: number;
      onPageChange: (page: number) => void;
    };

/** New applications, one row per person, strongest first pass first. Nobody is rejected or hidden (AGENTS.md 1.5). */
export function Inbox({
  view,
  bulk,
  firstPass,
  removePreview,
  request,
  onAsk,
  onAddCvs,
}: {
  view: InboxView;
  bulk?: InboxBulkView;
  firstPass?: FirstPassView;
  /** "Remove from job" (AIV-P1-465): its preview and outcome, rendered by the app beside the bulk bar's. */
  removePreview?: ReactNode;
  /**
   * A row's "Request evidence" (AIV-P1-466): its preview, rendered by the app above the list, and what opens it for the
   * row's person and job. Without it the step links to the profile.
   */
  request?: { onOpen: (row: InboxRow) => void; preview: ReactNode } | undefined;
  /** A suggestion of the assistant strip: opens Ask Credalent with that question. */
  onAsk?: ((question: string) => void) | null | undefined;
  /** "Add CVs from this chat" on the strip: opens Add CVs, which previews and waits for a confirmation. */
  onAddCvs?: (() => void) | undefined;
}) {
  const t = useTranslations('inbox');
  const titles = useTranslations('mcp.titles');
  const ts = useTranslations('addApplicants.sources');
  const ready = view.status === 'ready' ? view : null;
  const selected = bulk?.selectedIds ?? [];
  return (
    <div className="flex flex-col gap-6">
      {onAsk && ready && (
        <Agent
          prompt={t('agent.prompt')}
          suggestions={[
            { id: 'first', label: t('agent.first') },
            ...(onAddCvs ? [{ id: 'addCvs', label: titles('add_cvs_from_chat') }] : []),
          ]}
          onSelect={(id) => (id === 'addCvs' ? onAddCvs?.() : onAsk(t('agent.first')))}
          confirmNote={t('agent.confirmNote')}
        />
      )}
      {firstPass && <InboxFirstPass firstPass={firstPass} />}
      {removePreview}
      {request?.preview}
      {bulk && <InboxBulk bulk={bulk} />}
      {ready && ready.data.rows.length > 0 && (
        <Toolbar
          label={t('viewsLabel')}
          start={
            <FilterTabs
              bare
              label={t('viewsLabel')}
              tabs={shownViews(ready.data, ready.view).map((value) => ({
                value,
                label: t(`views.${value}`),
                count: rowsInView(ready.data, value).length,
              }))}
              value={ready.view}
              onValueChange={ready.onViewChange}
            />
          }
        />
      )}
      {ready && ready.sources.length > 1 && (
        <div className="flex flex-col gap-1 self-start">
          <Label htmlFor="inbox-source">{t('sourceLabel')}</Label>
          <Select id="inbox-source" value={ready.source ?? ''} onChange={(e) => ready.onSourceChange(e.target.value)}>
            <option value="">{t('allSources')}</option>
            {ready.sources.map((source) => (
              <option key={source} value={source}>
                {ts(source)}
              </option>
            ))}
          </Select>
        </div>
      )}
      <Card
        as="section"
        flush
        aria-label={t('caption')}
        loading={view.status === 'loading'}
        loadingLabel={t('loading')}
      >
        {view.status === 'error' ? (
          <div className="flex flex-col items-start gap-3 p-6">
            <p role="alert" className="text-body text-text">
              {t('error')}
            </p>
            <Button onClick={view.onRetry}>{t('retry')}</Button>
          </div>
        ) : ready && ready.rows.length === 0 ? (
          <Empty
            level={2}
            title={ready.data.rows.length > 0 ? t('emptyView') : t('empty')}
            action={
              ready.data.rows.length === 0 ? (
                // Importing is per job: Jobs, where the recruiter picks one.
                <Link href="/app/jobs" className={buttonClassName('primary')}>
                  {t('import')}
                </Link>
              ) : undefined
            }
          >
            {t('emptyBody')}
          </Empty>
        ) : ready ? (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3 p-6 pb-4">
              <h2 className="text-card text-text">
                {t('listTitle', { view: t(`views.${ready.view}`), count: ready.total })}
              </h2>
              {bulk && (
                <Checkbox
                  label={t('bulk.selectAll', { count: ready.rows.length })}
                  checked={ready.rows.every((r) => selected.includes(r.personId))}
                  onChange={(event) => {
                    // This page only: ticks on other pages stay.
                    const here = ready.rows.map((r) => r.personId);
                    const others = selected.filter((id) => !here.includes(id));
                    bulk.onSelectedIdsChange(event.currentTarget.checked ? [...others, ...here] : others);
                  }}
                />
              )}
            </div>
            {/* The legend once, in the header, so every row is one height (AIV-P1-692). */}
            {ready.rows.some((row) => row.firstPass.status === 'done') && (
              <div className="px-6 pb-3">
                <ScoreKey labels={{ backed: t('mix.backed'), claim: t('mix.claim'), unknown: t('mix.unknown') }} />
              </div>
            )}
            <ul>
              {ready.rows.map((row) => (
                <li key={row.personId}>
                  <InboxRowItem
                    row={row}
                    selected={bulk ? selected.includes(row.personId) : null}
                    onSelect={(on) =>
                      bulk?.onSelectedIdsChange(
                        on ? [...selected, row.personId] : selected.filter((id) => id !== row.personId),
                      )
                    }
                    onRequest={request?.onOpen}
                  />
                </li>
              ))}
            </ul>
            <div className="border-t border-border px-6 py-3">
              <Pager
                page={ready.page}
                pages={ready.pages}
                onPage={ready.onPageChange}
                summary={t('footer', { from: ready.from + 1, to: ready.from + ready.rows.length, total: ready.total })}
                label={t('pages.label')}
                previousLabel={t('pages.previous')}
                nextLabel={t('pages.next')}
                status={t('pages.status', { page: ready.page + 1, pages: ready.pages })}
              />
            </div>
          </>
        ) : null}
      </Card>
      {bulk && <InboxBulkBar bulk={bulk} shown={ready?.rows.map((row) => row.personId) ?? []} />}
    </div>
  );
}
