'use client';
// "Add from your candidates" (AIV-P2-153, with AIV-P2-156's "Add to job"). No artboard draws it: it follows the Ranking
// table's pattern (shared DataTable, ten a page, Pager, bulk bar). Presentational.

import { useTranslations } from '@credalent/i18n/react';
import {
  BulkActionBar,
  Button,
  Card,
  Checkbox,
  Chip,
  DataTable,
  Dialog,
  EvidenceHighlight,
  Pager,
  type DataTableColumn,
} from '@credalent/ui';
import { MAX_ADD_EXISTING } from '@credalent/intake';
import type { Route } from 'next';
import type { ReactNode } from 'react';
import Link from 'next/link';
import { PAGE_SIZE, type MatchData, type MatchesView, type MatchRow } from '../domain/matches.ts';
import { MatchAddPreview } from './MatchAddPreview.tsx';
import { Score } from './Score.tsx';

export type MatchListState =
  | { status: 'loading' }
  | { status: 'error'; onRetry: () => void }
  | { status: 'noGuide' }
  | {
      status: 'ready';
      data: MatchData;
      view: MatchesView;
      /** "Invite to this role" for someone who applied themselves (AIV-P2-023); its preview is `inviting`. */
      onInvite: (personId: string) => void;
      inviting: ReactNode;
    };

const personHref = (personId: string) => `/app/candidates/${personId}` as Route;

function PersonLink({ personId, name }: { personId: string; name: string }) {
  return (
    <Link href={personHref(personId)} className="font-bold text-text underline underline-offset-2">
      {name}
    </Link>
  );
}

function Cited({ row }: { row: MatchRow }) {
  const t = useTranslations('matches');
  const tCommon = useTranslations();
  const { cited } = row;
  if (!cited) return <span className="text-text-2">{t('noCited')}</span>;
  const source = cited.href ? (
    <a href={cited.href} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">
      {cited.source}
      <span className="sr-only"> {tCommon('candidateProfile.newTab')}</span>
    </a>
  ) : (
    cited.source
  );
  return (
    <span className="flex max-w-[32ch] flex-col items-start gap-1 text-meta">
      {cited.claim ? (
        // A claim is never highlighted (AGENTS.md 1.6).
        <>
          <span className="line-clamp-3">
            <span className="font-bold">{tCommon('evidence.provenance.claim')}</span> {cited.text}
          </span>
          <span className="font-mono text-text-2">{source}</span>
        </>
      ) : (
        <span>
          <EvidenceHighlight
            text={cited.text}
            citations={[{ start: 0, end: cited.text.length, sourceId: row.personId }]}
            markLabel={tCommon('candidateProfile.markLabel')}
            source={source}
          />
        </span>
      )}
      {row.stale && <Chip tone="warn">{t('stale')}</Chip>}
    </span>
  );
}

function LeftOut({ leftOut }: { leftOut: MatchData['leftOut'] }) {
  const t = useTranslations('matches');
  const total = leftOut.reduce((sum, g) => sum + g.people.length, 0);
  if (!total) return null;
  const words = leftOut.map((g) => t(`leftOut.counts.${g.reason}`, { count: g.people.length })).join(', ');
  return (
    <Dialog
      title={t('leftOut.title')}
      closeLabel={t('leftOut.close')}
      trigger={
        <Button variant="ghost" className="self-start text-start whitespace-normal">
          {t('leftOut.summary', { total, reasons: words })}
        </Button>
      }
    >
      {leftOut.map((group) => (
        <section key={group.reason} className="mb-4">
          <h3 className="font-bold text-text">{t(`leftOut.reasons.${group.reason}`)}</h3>
          <ul>
            {group.people.map((p) => (
              <li key={p.personId} className="py-1">
                <PersonLink personId={p.personId} name={p.name} />
              </li>
            ))}
          </ul>
        </section>
      ))}
    </Dialog>
  );
}

function useColumns(
  onAdd?: (ids: readonly string[]) => void,
  onInvite?: (personId: string) => void,
): DataTableColumn<MatchRow>[] {
  const t = useTranslations('matches');
  return [
    {
      id: 'person',
      header: t('columns.person'),
      cell: (row) => (
        <span className="flex flex-col items-start gap-1">
          <PersonLink personId={row.personId} name={row.name} />
          <span className="text-meta text-text-2">{t(row.applied ? 'applied' : 'uploaded')}</span>
        </span>
      ),
    },
    {
      id: 'elsewhere',
      header: t('columns.elsewhere'),
      cell: (row) => (
        <span className="flex flex-col items-start gap-1 text-meta">
          {row.elsewhere && <span>{t(`outcome.${row.elsewhere.outcome}`, { job: row.elsewhere.jobTitle })}</span>}
          {row.notAdvanced && row.elsewhere?.outcome !== 'not_advanced' && <span>{t('notAdvanced')}</span>}
          {row.inInterview && <span>{t('inInterview')}</span>}
        </span>
      ),
    },
    {
      id: 'score',
      header: t('columns.score'),
      cell: (row) => (
        <span className="flex w-64 max-w-full flex-col gap-1">
          <Score score={row.score} />
          <span className="text-meta text-text-2">
            {t('evidenced', { count: row.evidenced, total: row.competencyCount })}
          </span>
        </span>
      ),
    },
    { id: 'cited', header: t('columns.cited'), cell: (row) => <Cited row={row} /> },
    {
      id: 'actions',
      header: t('columns.actions'),
      actions: true,
      cell: (row) => {
        const action = row.applied ? onInvite : onAdd && ((personId: string) => void onAdd([personId]));
        return action ? (
          <Button
            size="compact"
            aria-haspopup="dialog"
            aria-label={t(row.applied ? 'inviteFor' : 'addFor', { name: row.name })}
            onClick={() => action(row.personId)}
          >
            {t(row.applied ? 'invite' : 'addToJob')}
          </Button>
        ) : null;
      },
    },
  ];
}

function Table({
  data,
  view,
  onInvite,
}: {
  data?: MatchData;
  view?: MatchesView;
  onInvite?: (personId: string) => void;
}) {
  const t = useTranslations('matches');
  const onAdd = data?.open ? view?.onAdd : undefined;
  const columns = useColumns(onAdd, data?.open ? onInvite : undefined);
  const count = view?.selectedIds.length ?? 0;
  const from = view ? view.page * PAGE_SIZE + 1 : 0;
  return (
    <>
      <DataTable
        caption={t('caption')}
        columns={columns}
        rows={view?.rows ?? []}
        getRowId={(row) => row.personId}
        stackBelow={{
          title: 'person',
          action: 'actions',
          sortLabel: t('columns.person'),
          ascendingLabel: '',
          descendingLabel: '',
        }}
        loading={!view}
        loadingLabel={t('loading')}
        emptyMessage={t(data?.eligible === 0 ? 'nobody' : data?.rows.length ? 'allHidden' : 'noResults')}
        {...(onAdd &&
          view && {
            selection: {
              selectedIds: view.selectedIds,
              onSelectedIdsChange: view.onSelectedIdsChange,
              isSelectable: (row: MatchRow) => !row.applied,
              allLabel: t('selectAll'),
              rowLabel: (row: MatchRow) => t('select', { name: row.name }),
            },
          })}
        footer={
          view && view.total > 0 ? (
            <Pager
              page={view.page}
              pages={view.pages}
              onPage={view.onPage}
              summary={t('pager.shown', { from, to: from + view.rows.length - 1, total: view.total })}
              label={t('pager.label')}
              previousLabel={t('pager.previous')}
              nextLabel={t('pager.next')}
              status={t('pager.page', { page: view.page + 1, pages: view.pages })}
            />
          ) : undefined
        }
      />
      {view && onAdd && (
        <BulkActionBar
          label={t('bulk.label')}
          selectedIds={view.selectedIds}
          selectedLabel={t('bulk.selected', { count })}
          actions={[
            {
              id: 'add',
              label: count > MAX_ADD_EXISTING ? t('bulk.tooMany', { max: MAX_ADD_EXISTING }) : t('addToJob'),
              disabled: count > MAX_ADD_EXISTING,
              preview: (ids) => ({ ids }),
            },
          ]}
          onPreview={({ ids }) => void onAdd(ids)}
        />
      )}
    </>
  );
}

function Progress({ data, view }: { data: MatchData; view: MatchesView }) {
  const t = useTranslations('matches.progress');
  const left = data.eligible - data.checked;
  if (data.eligible === 0) return null;
  return (
    <div className="flex flex-col items-start gap-2 text-body text-text">
      <output>
        {[
          t('checked', { checked: data.checked, eligible: data.eligible }),
          left > 0 && t('left', { count: left }),
          data.couldNotRead > 0 && t('couldNotRead', { count: data.couldNotRead }),
          data.run?.active && t('running'),
        ]
          .filter(Boolean)
          .join(' ')}
      </output>
      {data.run?.stopped === 'budget' && <p>{t('budget')}</p>}
      {view.startFailed && <p role="alert">{t('startFailed')}</p>}
      {view.canCheckRest && <Button onClick={() => void view.onCheckRest()}>{t('checkRest')}</Button>}
    </div>
  );
}

function Ready({ data, view, onInvite, inviting }: Extract<MatchListState, { status: 'ready' }>) {
  const t = useTranslations('matches');
  const held = {
    notAdvanced: data.rows.filter((r) => r.notAdvanced).length,
    inInterview: data.rows.filter((r) => r.inInterview).length,
  };
  return (
    <>
      <Progress data={data} view={view} />
      <div className="flex flex-col items-start gap-2">
        {(['notAdvanced', 'inInterview'] as const).map((group) => (
          <div key={group} className="flex flex-wrap items-center gap-x-3">
            <Checkbox
              checked={view.shown[group]}
              onChange={(event) => view.onShown({ ...view.shown, [group]: event.target.checked })}
              label={t(`show.${group}`)}
            />
            {!view.shown[group] && held[group] > 0 && (
              <span className="text-meta text-text-2">{t(`hidden.${group}`, { count: held[group] })}</span>
            )}
          </div>
        ))}
        <LeftOut leftOut={data.leftOut} />
      </div>
      <MatchAddPreview view={view} jobTitle={data.jobTitle} />
      {inviting}
      <Table data={data} view={view} onInvite={onInvite} />
    </>
  );
}

export function MatchList({ state }: { state: MatchListState }) {
  const t = useTranslations('matches');
  return (
    <div className="flex min-w-0 flex-col gap-4 self-stretch">
      <h2 className="font-display text-section text-text">{t('title')}</h2>
      {state.status === 'noGuide' && <p className="text-body text-text">{t('noGuide')}</p>}
      {state.status === 'loading' && <Table />}
      {state.status === 'error' && (
        <Card>
          <div className="flex flex-col items-start gap-3">
            <p role="alert" className="text-body text-text">
              {t('error')}
            </p>
            <Button onClick={state.onRetry}>{t('retry')}</Button>
          </div>
        </Card>
      )}
      {state.status === 'ready' && <Ready {...state} />}
    </div>
  );
}
