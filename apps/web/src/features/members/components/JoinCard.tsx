'use client';

import { useTimeZone, useTranslations, zoneLabel } from '@credalent/i18n/react';
import {
  Button,
  ButtonRow,
  Card,
  Chip,
  DataTable,
  LockedMore,
  Note,
  Pager,
  PreviewConfirmCard,
  SuccessBanner,
} from '@credalent/ui';
import { History } from 'lucide-react';
import { useEffect, useRef, type ReactNode } from 'react';
import type { JoinFacts, JoinRow, JoinView } from '../domain/join.ts';
import { TEAM_PAGE_SIZE } from '../domain/members.ts';
import { RoleCards } from './AddPeopleParts.tsx';
import { JobPicker } from './JobPicker.tsx';

/*
 * "Let colleagues join by themselves", from docs/01-design/artboards/R-Team.dc.html (11.1, AIV-P2-218). Deviations:
 * - While someone waits, a line above the list says so and leads here: under a full page of people the card is out of
 *   view. The artboard draws no request.
 * - Someone who was on the team and was removed is marked in their row and in the "Yes" preview.
 * - No envelope icon before the text: it says nothing the words do not.
 * - "Turned on" is not the button's second face: once on, the text says so and the button is "Turn off", confirmed in the
 *   shared preview card because the requests waiting end with it.
 * - The people waiting, "Yes" with a role and its jobs, "No", the public-email case and every error, which the artboard
 *   does not draw. More than 10 people are pages of a table, as every long list (AGENTS.md 4).
 */

type Row = JoinRow & { actions: ReactNode };

function AskedCell({ row }: { row: JoinRow }) {
  const t = useTranslations('members.join.asked');
  return t(row.asked.day, { value: row.asked.at, timeZone: zoneLabel(useTimeZone()) });
}

// Module-level cell renderers (stable across renders); the component adds the translated headers.
const cells = [
  {
    id: 'person',
    header: 'person',
    nowrap: true,
    cell: (row: Row) => (
      <span className="flex items-center gap-3">
        <b className="text-text">{row.name ?? row.email}</b>
        {row.before && <Before />}
      </span>
    ),
  },
  { id: 'email', header: 'email', nowrap: true, cell: (row: Row) => row.email },
  { id: 'asked', header: 'asked', nowrap: true, cell: (row: Row) => <AskedCell row={row} /> },
  { id: 'actions', header: 'actions', actions: true, cell: (row: Row) => row.actions },
] as const;

const noop = () => {};

function Before() {
  return (
    <Chip tone="warn" icon={<History aria-hidden="true" className="size-3.5" />}>
      {useTranslations('members.join')('before')}
    </Chip>
  );
}

/** Above the team list while someone waits for an answer: how many, and the way to the card under it. */
export function JoinWaiting({ facts }: { facts: JoinFacts }) {
  const t = useTranslations('members.join');
  if (!facts.on || facts.requests.length === 0) return null;
  return (
    <Note>
      {t('someone', { count: facts.requests.length })}{' '}
      {/* The heading takes focus (tabIndex -1), so the keyboard goes on from there. */}
      <a href="#join-title" className="font-bold text-action underline">
        {t('answer')}
      </a>
    </Note>
  );
}

export function JoinCard({ view }: { view: JoinView }) {
  const t = useTranslations('members.join');
  const { facts, said } = view;
  const domain = facts.domain ?? '';
  // The row or button just used leaves the page with its answer: the keyboard goes on from this card.
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (said) heading.current?.focus();
  }, [said]);
  return (
    <>
      <SuccessBanner>{said && t(`said.${said.what}`, { person: said.person })}</SuccessBanner>
      <Card as="section" aria-labelledby="join-title" contentClassName="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-65 flex-1">
            <h2 id="join-title" ref={heading} tabIndex={-1} className="text-card font-bold text-text">
              {t('title')}
            </h2>
            <p className="text-meta text-text-2">
              {facts.on
                ? t(facts.requests.length === 0 ? 'onNobody' : 'on', { domain })
                : t(facts.domain ? 'off' : 'publicEmail', { domain })}
            </p>
          </div>
          {facts.on ? (
            <Button disabled={view.pending} onClick={() => view.onTurningOff(true)}>
              {t('turnOff')}
            </Button>
          ) : (
            facts.domain && (
              <Button disabled={view.pending} onClick={view.onTurnOn}>
                {t('turnOn')}
              </Button>
            )
          )}
        </div>
        {!view.adding && !view.turningOff && <Refusal error={view.error} />}
        {facts.on && facts.requests.length > 0 && <Requests view={view} />}
      </Card>
      <PreviewConfirmCard
        title={t('offTitle')}
        open={view.turningOff}
        onOpenChange={view.onTurningOff}
        closeLabel={t('close')}
        confirmLabel={t('turnOff')}
        pendingLabel={t('saving')}
        cancelLabel={t('cancel')}
        errorMessage={t('errors.failed')}
        consequence={t('offConsequence', { domain, count: facts.requests.length })}
        onConfirm={view.onConfirmOff}
        onCancel={noop}
      >
        <Refusal error={view.error} />
      </PreviewConfirmCard>
      <AddPreview view={view} />
    </>
  );
}

/** Why the last change did not go through; nothing was changed. */
function Refusal({ error }: Pick<JoinView, 'error'>) {
  const t = useTranslations('members');
  if (!error) return null;
  return (
    <p role="alert" className="text-body text-err-text">
      {error === 'limit'
        ? t('errors.limit')
        : error === 'jobsRequired'
          ? t('invite.errors.jobsRequired')
          : t(`join.errors.${error}`)}
    </p>
  );
}

function Requests({ view }: { view: JoinView }) {
  const t = useTranslations('members.join');
  const tc = useTranslations('tableCards');
  const tp = useTranslations('pager');
  const total = view.facts.requests.length;
  return (
    <DataTable
      caption={t('waiting')}
      columns={cells.map((column) => ({ ...column, header: t(`columns.${column.header}`) }))}
      stackBelow={{
        title: 'person',
        action: 'actions',
        sortLabel: tc('sortLabel'),
        ascendingLabel: tc('ascending'),
        descendingLabel: tc('descending'),
      }}
      rows={view.rows.map((row) => ({
        ...row,
        actions: (
          <ButtonRow
            cancel={
              <Button
                size="compact"
                variant="ghost"
                disabled={view.pending}
                aria-label={t('noTo', { person: row.label })}
                onClick={() => view.onNo(row)}
              >
                {t('no')}
              </Button>
            }
            main={
              <Button
                size="compact"
                disabled={view.pending}
                aria-label={t('yesTo', { person: row.label })}
                onClick={() => view.onAdd(row)}
              >
                {t('yes')}
              </Button>
            }
          />
        ),
      }))}
      getRowId={(row) => row.id}
      emptyMessage={t('nobody')}
      footer={
        view.pages > 1 && (
          <Pager
            page={view.page}
            pages={view.pages}
            onPage={view.onPage}
            summary={tp('summary', {
              from: view.page * TEAM_PAGE_SIZE + 1,
              to: view.page * TEAM_PAGE_SIZE + view.rows.length,
              total,
            })}
            label={tp('label')}
            previousLabel={tp('previous')}
            nextLabel={tp('next')}
            status={tp('status', { page: view.page + 1, pages: view.pages })}
          />
        )
      }
    />
  );
}

/** "Yes": the role, the jobs it works on and the places, confirmed before anyone is added. */
function AddPreview({ view }: { view: JoinView }) {
  const t = useTranslations('members.join');
  const tPlaces = useTranslations('members.places');
  const { adding, place, facts } = view;
  const full = !!place && !place.free && place.full;
  return (
    <PreviewConfirmCard
      title={adding ? t('addTitle', { person: adding.label }) : ''}
      open={adding !== null}
      onOpenChange={(open) => !open && view.onAdd(null)}
      closeLabel={t('close')}
      confirmLabel={t('add')}
      pendingLabel={t('saving')}
      confirmDisabled={full}
      cancelLabel={t('cancel')}
      errorMessage={t('errors.failed')}
      consequence={t('addConsequence')}
      onConfirm={view.onConfirmAdd}
      onCancel={noop}
    >
      <div className="flex flex-col gap-4">
        {adding?.before && (
          <Note tone="warn" lead={t('before')}>
            {t('beforeWhy')}
          </Note>
        )}
        <RoleCards legend={t('what')} value={view.role} onChange={view.onRole} />
        {view.scoped && (
          // The picker's checkboxes are its own; their ticks are read here on every change.
          <form
            onSubmit={(event) => event.preventDefault()}
            onChange={(event) => {
              const ticked = new FormData(event.currentTarget);
              view.onAccess(ticked.getAll('jobIds').map(String), ticked.getAll('clientIds').map(String));
            }}
          >
            <JobPicker jobs={facts.jobs} clients={facts.clients} />
          </form>
        )}
        {place && !full && (
          <p className="text-text-2">
            {place.free ? tPlaces('free') : tPlaces('after', { after: place.after, limit: place.limit })}
          </p>
        )}
        {full && (
          <div>
            <Note tone="warn" lead={tPlaces('fullLead')}>
              {tPlaces('full')}
            </Note>
            <LockedMore />
          </div>
        )}
        <Refusal error={view.error} />
      </div>
    </PreviewConfirmCard>
  );
}
