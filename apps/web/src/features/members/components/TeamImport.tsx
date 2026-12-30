import { useTranslations } from '@credalent/i18n/react';
import {
  Button,
  buttonClassName,
  Card,
  CheckIcon,
  Chip,
  DataTable,
  FilePicker,
  FilterTabs,
  FormFooter,
  Note,
  Pager,
  PreviewConfirmCard,
  SendIcon,
  Steps,
  SuccessBanner,
  type DataTableColumn,
} from '@credalent/ui';
import { Clock, TriangleAlert } from 'lucide-react';
import Link from 'next/link';
import { useRef, type ReactNode } from 'react';
import { FIX_FOR, LIST_PAGE_SIZE, type ListRow, type TeamImportPageView } from '../domain/teamImport.ts';
import { TEAM } from './AddPeopleParts.tsx';
import { FixDialog, ListLinks, ListPlacesCard } from './TeamImportParts.tsx';

/*
 * "Add many at once", from docs/01-design/artboards/R-TeamImport.dc.html (11.3, AIV-P2-210, AIV-P2-211). Deviations:
 * - The artboard draws only the check: before a list is brought the page is the shared drop zone, and while a send runs
 *   it shows how many people are invited so far. Neither is drawn.
 * - The email follows the name on the same line, not under it: every row of a list is one line (AGENTS.md 4).
 * - The whole list is in the table, 10 a page with the shared Pager, not "17 more, all ready".
 * - A fixed row reads "Ready" and a person left out leaves the list, each said in the line above it, instead of
 *   "Corrected" and "Left out" in the row. "Correct it" and "Choose a role" open a short dialog.
 * - "Already invited", for someone whose invitation is still open, is in neither the artboard nor the ticket: without it
 *   the same file brought again would invite them twice and count their place twice.
 * - "Leave the group out", "Choose a role", "Twice in the list", "No such role", "No such group" and "Needs a job" are
 *   the ticket's; the artboard draws three problems.
 * - A row's group is where the person lands as they join (AIV-P2-216); their email does not name it.
 * - "Asked." says "We keep this list for you." without "You hear within 4 hours", and "3 places short." without "We can
 *   add them today": neither is a promise the product makes.
 * - With enough places the primary button, "Send 9 invitations", is in the page's bottom bar (DESIGN.md); short of
 *   places the one primary is "Ask for 3 more places" in the card, as drawn. Both sends open the shared preview first.
 * - Where the plan limits nothing (the pilot) there is no Places card. Where no email is sent (OUTBOUND off) the button
 *   says so and each link is shown once to copy.
 * - The numbers are the page's `heading` size, and the filter is the app's `FilterTabs`, not a segmented control.
 */

const icon = 'size-3.5';

function CheckCell({ row }: { row: ListRow }) {
  const t = useTranslations('members.import');
  if (row.waiting) return <Chip icon={<Clock aria-hidden="true" className={icon} />}>{t('waiting')}</Chip>;
  if (row.problem)
    return (
      <Chip
        tone={row.problem === 'email' ? 'err' : 'warn'}
        icon={<TriangleAlert aria-hidden="true" className={icon} />}
      >
        {t(`problems.${row.problem}`)}
      </Chip>
    );
  if (row.notSent)
    return (
      <Chip tone="warn" icon={<TriangleAlert aria-hidden="true" className={icon} />}>
        {t(`notSent.${row.notSent}`)}
      </Chip>
    );
  return (
    <Chip tone="ok" icon={<CheckIcon />}>
      {t('ready')}
    </Chip>
  );
}

function RoleCell({ row }: { row: ListRow }) {
  const t = useTranslations('members');
  return row.role ? t(`roles.${row.role}`) : row.roleText || t('import.none');
}

type Row = ListRow & { fix: ReactNode };
const cells = [
  {
    id: 'name',
    nowrap: true,
    cell: (row) => (
      <span className="flex items-center gap-3">
        {row.name && <b className="text-text">{row.name}</b>}
        <span className="text-meta text-text-2">{row.email}</span>
      </span>
    ),
  },
  { id: 'role', nowrap: true, cell: (row) => <RoleCell row={row} /> },
  { id: 'group', nowrap: true, cell: (row) => row.groupName },
  { id: 'check', nowrap: true, cell: (row) => <CheckCell row={row} /> },
  { id: 'fix', actions: true, cell: (row) => row.fix },
] as const satisfies Omit<DataTableColumn<Row>, 'header'>[];

const noop = () => {};

export function TeamImport({ view, outbound }: { view: TeamImportPageView; outbound: boolean }) {
  const t = useTranslations('members.import');
  const tm = useTranslations('members');
  const tp = useTranslations('pager');
  const tc = useTranslations('tableCards');
  const tForms = useTranslations('forms');
  const heading = useRef<HTMLHeadingElement>(null);
  const { list, places, preview } = view;
  const here = !!list && (list.rows.length > 0 || list.sending);
  const short = places?.short ?? 0;
  const count = view.sendable;
  const left = list && !list.sending ? list.rows.filter((row) => row.notSent !== null).length : 0;
  const picker = (label: string, zone: boolean) => (
    <FilePicker
      label={label}
      hint={t(zone ? 'hint' : 'replaces')}
      accept=".csv,.xlsx"
      disabled={view.pending || !!list?.sending}
      {...(zone && { dropText: t('drop') })}
      onSelect={([file]) => file && view.onFile(file)}
    />
  );

  const nameOf = (row: ListRow) => row.name || row.email || t('row', { position: row.position });
  const fixButton = (row: ListRow) => {
    if (!row.problem || row.waiting) return null;
    const fix = FIX_FOR[row.problem];
    const person = nameOf(row);
    return (
      <Button
        size="compact"
        disabled={view.pending || !!list?.sending}
        aria-label={t(`fixFor.${fix}`, { person })}
        onClick={() => {
          if (fix === 'correct' || fix === 'chooseRole')
            return view.onFixing({ kind: fix, row, person, value: fix === 'correct' ? row.email : '', invalid: false });
          // The button goes with its problem, so the focus goes to the list's heading.
          void view
            .onFix(
              row,
              person,
              fix === 'leaveOut'
                ? { leaveOut: true }
                : fix === 'makeRecruiter'
                  ? { role: 'recruiter' }
                  : { groupName: '' },
            )
            .then((fixed) => fixed && heading.current?.focus());
        }}
      >
        {t(`fix.${fix}`)}
      </Button>
    );
  };

  return (
    <div className="flex flex-col gap-5">
      <Steps
        label={tm('import.title')}
        steps={[t('steps.bring'), t('steps.check'), t('steps.send')]}
        current={list?.sending || view.finished !== null ? 2 : here ? 1 : 0}
        doneLabel={t('steps.done')}
      />
      {view.error && (
        <p role="alert" className="text-body text-err-text">
          {t(`errors.${view.error}`)}
        </p>
      )}
      <SuccessBanner>
        {view.said
          ? t(`said.${view.said.what}`, { person: view.said.person })
          : view.finished !== null && t(outbound ? 'invited' : 'made', { count: view.finished })}
      </SuccessBanner>
      {left > 0 && (
        <Note tone="warn" lead={t('leftLead', { count: left })}>
          {t('left')}
        </Note>
      )}
      {view.links && <ListLinks links={view.links} />}
      {list?.sending && (
        <Card contentClassName="flex flex-col gap-2">
          <output className="font-bold text-text">
            {t(outbound ? 'sending' : 'makingLinks', { done: list.sentCount, total: list.sentTotal })}
          </output>
          <progress
            className="h-2 w-full accent-brand"
            value={list.sentCount}
            max={list.sentTotal}
            aria-label={t('progress')}
          />
          <p className="text-meta text-text-2">{t(outbound ? 'sendingHint' : 'makingLinksHint')}</p>
        </Card>
      )}
      {!here ? (
        <Card>{picker(t('choose'), true)}</Card>
      ) : (
        <>
          <Card contentClassName="flex flex-wrap items-center gap-x-7 gap-y-3">
            <div className="min-w-0 flex-1">
              <b className="block text-card wrap-anywhere text-text">{list.fileName}</b>
              <p className="text-meta text-text-2">{t('found', { count: view.counts.all })}</p>
            </div>
            <span>{t.rich('readyCount', { count: view.counts.ready, n: big })}</span>
            <span className="text-warn-text">{t.rich('lookCount', { count: view.counts.look, n: big })}</span>
            {picker(t('another'), false)}
          </Card>
          <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_20rem]">
            <section aria-labelledby="team-list-heading" className="flex min-w-0 flex-col gap-3">
              <h2 ref={heading} tabIndex={-1} id="team-list-heading" className="text-card font-bold text-text">
                {t('people')}
              </h2>
              <FilterTabs
                label={t('show')}
                tabs={[
                  { value: 'all', label: t('filters.all'), count: view.counts.all },
                  { value: 'look', label: t('filters.look'), count: view.counts.look },
                ]}
                value={view.filter}
                onValueChange={(value) => view.onFilter(value === 'look' ? 'look' : 'all')}
              />
              <DataTable
                caption={t('people')}
                columns={cells.map((column) => ({ ...column, header: t(`columns.${column.id}`) }))}
                rows={view.rows.map((row) => ({ ...row, fix: fixButton(row) }))}
                getRowId={(row) => row.id}
                emptyMessage={t('emptyLook')}
                stackBelow={{
                  title: 'name',
                  action: 'fix',
                  sortLabel: tc('sortLabel'),
                  ascendingLabel: tc('ascending'),
                  descendingLabel: tc('descending'),
                }}
                footer={
                  <Pager
                    page={view.page}
                    pages={view.pages}
                    onPage={view.onPage}
                    summary={tp('summary', {
                      from: view.total === 0 ? 0 : view.page * LIST_PAGE_SIZE + 1,
                      to: view.page * LIST_PAGE_SIZE + view.rows.length,
                      total: view.total,
                    })}
                    label={tp('label')}
                    previousLabel={tp('previous')}
                    nextLabel={tp('next')}
                    status={tp('status', { page: view.page + 1, pages: view.pages })}
                  />
                }
              />
            </section>
            {places && !list.sending && (
              <ListPlacesCard
                places={places}
                asked={list.asked}
                pending={view.pending}
                onAsk={view.onAsk}
                onPreview={view.onPreview}
              />
            )}
          </div>
        </>
      )}
      <FixDialog view={view} onFixed={() => heading.current?.focus()} />
      <PreviewConfirmCard
        title={t('preview.title', { count: preview?.count ?? 0 })}
        open={preview !== null}
        onOpenChange={(next) => !next && view.onClosePreview()}
        closeLabel={tm('actions.close')}
        confirmLabel={tm(outbound ? 'add.send' : 'add.makeLinks', { count: preview?.count ?? 0 })}
        pendingLabel={tm('add.preview.sending')}
        cancelLabel={tForms('cancel')}
        errorMessage={t('errors.failed')}
        consequence={tm(outbound ? 'add.preview.consequence' : 'add.preview.consequenceLink', {
          count: preview?.count ?? 0,
        })}
        onConfirm={view.onConfirm}
        onCancel={noop}
      >
        <div className="flex flex-col gap-3">
          <ul aria-label={t('preview.roles')} className="flex flex-col gap-1">
            {preview?.roles.map(({ role, count: people }) => (
              <li key={role}>{t('preview.role', { count: people, role: tm(`roles.${role}`) })}</li>
            ))}
          </ul>
          {preview && preview.after !== null && places && (
            <p className="text-text-2">{tm('places.after', { after: preview.after, limit: places.limit })}</p>
          )}
          {view.error && (
            <p role="alert" className="text-err-text">
              {t(`errors.${view.error}`)}
            </p>
          )}
        </div>
      </PreviewConfirmCard>
      <FormFooter
        cancel={
          <Link href={TEAM} className={buttonClassName('ghost')}>
            {tm('add.back')}
          </Link>
        }
        main={
          here &&
          !list.sending &&
          short === 0 && (
            <Button variant="primary" disabled={count === 0 || view.pending} onClick={view.onPreview}>
              <SendIcon />
              {tm(outbound ? 'add.send' : 'add.makeLinks', { count })}
            </Button>
          )
        }
      />
    </div>
  );
}

const big = (chunks: ReactNode) => <b className="text-title">{chunks}</b>;
