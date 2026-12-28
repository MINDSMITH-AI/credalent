import { useTranslations } from '@credalent/i18n/react';
import { Button, Card, DataTable, Pager, SegmentedControl, type DataTableColumn } from '@credalent/ui';
import { useState, type ReactNode } from 'react';
import { choicesChanged, JOB_CHOICES, type JobRow, type PersonFacts, type PersonView } from '../domain/person.ts';

const PAGE = 10;

type Row = JobRow & { control: ReactNode };

// Module-level cell renderers (stable across renders); the component adds the translated headers.
const cells = [
  { id: 'job', header: 'jobColumn', cell: (row) => <b className="text-text">{row.title}</b> },
  { id: 'client', header: 'clientColumn', cell: (row) => row.client },
  { id: 'choice', header: 'workColumn', nowrap: true, cell: (row) => row.control },
] as const satisfies (Omit<DataTableColumn<Row>, 'header'> & { header: string })[];

function Choice({ row, view }: { row: JobRow; view: PersonView }) {
  const tp = useTranslations('members.person');
  return (
    <SegmentedControl
      legend={tp('choicesFor', { job: row.title })}
      className="[&>legend]:sr-only"
      value={view.picked[row.id] ?? row.choice}
      onValueChange={(next) => view.onPick(row.id, JOB_CHOICES.find((choice) => choice === next) ?? row.choice)}
      options={JOB_CHOICES.map((choice) => ({ value: choice, label: tp(`choices.${choice}`) }))}
    />
  );
}

/** "Their jobs" of a recruiter in a group (R-TeamPerson, AIV-P2-216): what they do on each open job, saved together. */
export function RecruiterJobs({
  view,
  inGroups: { names, rows },
}: {
  view: PersonView;
  inGroups: NonNullable<PersonFacts['inGroups']>;
}) {
  const tp = useTranslations('members.person');
  const tg = useTranslations('pager');
  const tc = useTranslations('tableCards');
  const [at, setAt] = useState(0);
  const pages = Math.max(1, Math.ceil(rows.length / PAGE));
  // A job closed since leaves fewer pages.
  const page = Math.min(at, pages - 1);
  const shown = rows.slice(page * PAGE, (page + 1) * PAGE);
  // An in-house team's jobs have no client: no empty column for them.
  const columns = cells
    .filter(({ id }) => id !== 'client' || rows.some((row) => row.client))
    .map((column) => ({ ...column, header: tp(column.header) }));
  return (
    <Card title={tp('jobs')} level={2} contentClassName="flex flex-col gap-4">
      <p className="text-body text-text-2">
        <b className="text-text">{tp('inGroups', { count: names.length, names: names.join(', ') })}</b>{' '}
        {tp('choicesHelp')}
      </p>
      <DataTable
        caption={tp('jobs')}
        columns={columns}
        rows={shown.map((row) => ({ ...row, control: <Choice row={row} view={view} /> }))}
        getRowId={(row) => row.id}
        emptyMessage={tp('noOpenJobs')}
        stackBelow={{
          title: 'job',
          sortLabel: tc('sortLabel'),
          ascendingLabel: tc('ascending'),
          descendingLabel: tc('descending'),
        }}
        footer={
          pages > 1 && (
            <Pager
              page={page}
              pages={pages}
              onPage={setAt}
              summary={tg('summary', { from: page * PAGE + 1, to: page * PAGE + shown.length, total: rows.length })}
              label={tg('label')}
              previousLabel={tg('previous')}
              nextLabel={tg('next')}
              status={tg('status', { page: page + 1, pages })}
            />
          )
        }
      />
      <Button
        className="self-start"
        disabled={choicesChanged(rows, view.picked).length === 0}
        onClick={() => view.onOpen({ kind: 'choices' })}
      >
        {tp('saveJobs')}
      </Button>
    </Card>
  );
}

/** The changed jobs in the preview, one line each: "QA Automation Engineer: Can look". */
export function ChoiceLines({ view }: { view: PersonView }) {
  const tp = useTranslations('members.person');
  return (
    <ul aria-label={tp('jobs')} className="flex flex-col gap-1.5 text-text">
      {choicesChanged(view.person.inGroups?.rows ?? [], view.picked).map((row) => (
        <li key={row.id}>{tp('choiceLine', { job: row.title, choice: tp(`choices.${row.choice}`) })}</li>
      ))}
    </ul>
  );
}
