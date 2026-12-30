import { useTranslations } from '@credalent/i18n/react';
import {
  Button,
  Card,
  DataTable,
  Dialog,
  DialogFooter,
  Field,
  Input,
  Note,
  Pager,
  SendIcon,
  Select,
  type DataTableColumn,
} from '@credalent/ui';
import { LIST_ROLE_CHOICES, type TeamImportData, type TeamImportPageView } from '../domain/teamImport.ts';

// The parts of "Add many at once" (R-TeamImport.dc.html); the page's deviations are listed in TeamImport.tsx.

type PlacesProps = {
  places: NonNullable<TeamImportData['places']>;
  asked: boolean;
  pending: boolean;
  onAsk: () => void;
  onPreview: () => void;
};

/** "Places": what the plan has, what the list needs and, when short, the two ways on. */
export function ListPlacesCard({ places, asked, pending, onAsk, onPreview }: PlacesProps) {
  const t = useTranslations('members.import.places');
  const { limit, used, need, first, short } = places;
  return (
    <div className="flex flex-col gap-5">
      <Card title={t('title')} level={2} contentClassName="flex flex-col gap-3">
        <dl className="flex flex-col gap-3">
          {(
            [
              ['have', limit],
              ['used', used],
              ['need', need],
            ] as const
          ).map(([key, value]) => (
            <div key={key} className="flex justify-between gap-4">
              <dt>{t(key)}</dt>
              <dd className="font-bold tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>
        {short > 0 && <Note tone="warn" lead={t('short', { count: short })} />}
        {/* Mounted with the card, so the answer is announced when it comes. */}
        <Asked asked={asked && short > 0} lead={t('asked')} text={t('kept')} />
        {short > 0 && !asked && (
          <Button variant="primary" disabled={pending} onClick={onAsk}>
            {t('ask', { count: short })}
          </Button>
        )}
      </Card>
      {short > 0 && first > 0 && (
        <Card title={t('some')} level={2} contentClassName="flex flex-col items-start gap-3">
          <p>{t('someHint', { count: first })}</p>
          <Button disabled={pending} onClick={onPreview}>
            <SendIcon />
            {t('sendFirst', { count: first })}
          </Button>
        </Card>
      )}
    </div>
  );
}

const Asked = ({ asked, lead, text }: { asked: boolean; lead: string; text: string }) => (
  <output className={asked ? 'block' : 'sr-only'}>
    {asked && (
      <Note tone="ok" lead={lead}>
        {text}
      </Note>
    )}
  </output>
);

/** "Correct it" and "Choose a role": one value, saved to the row. */
export function FixDialog({ view, onFixed }: { view: TeamImportPageView; onFixed: () => void }) {
  const t = useTranslations('members.import');
  const tm = useTranslations('members');
  const tForms = useTranslations('forms');
  const { fixing } = view;
  if (!fixing) return null;
  const close = () => view.onFixing(null);
  const change = (value: string) => view.onFixing({ ...fixing, value, invalid: false });
  const email = fixing.kind === 'correct';
  return (
    <Dialog
      open
      onOpenChange={(next) => !next && close()}
      closeLabel={tm('actions.close')}
      title={t(`fixFor.${fixing.kind}`, { person: fixing.person })}
    >
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void view.onSaveFixing().then((fixed) => fixed && onFixed());
        }}
        className="flex flex-col gap-4 pb-4"
      >
        <Field
          label={t(email ? 'emailLabel' : 'columns.role')}
          error={fixing.invalid && t(email ? 'problems.email' : 'roleMissing')}
        >
          {(control) =>
            email ? (
              <Input
                {...control}
                type="email"
                autoComplete="off"
                value={fixing.value}
                onChange={(event) => change(event.target.value)}
              />
            ) : (
              <Select {...control} value={fixing.value} onChange={(event) => change(event.target.value)}>
                <option value="">{t('fix.chooseRole')}</option>
                {LIST_ROLE_CHOICES.map((role) => (
                  <option key={role} value={role}>
                    {tm(`roles.${role}`)}
                  </option>
                ))}
              </Select>
            )
          }
        </Field>
        <DialogFooter
          cancel={
            <Button type="button" variant="ghost" onClick={close}>
              {tForms('cancel')}
            </Button>
          }
          main={
            <Button type="submit" variant="primary" disabled={view.pending}>
              {tForms('save')}
            </Button>
          }
        >
          {view.error && (
            <p role="alert" className="w-full text-err-text">
              {t(`errors.${view.error}`)}
            </p>
          )}
        </DialogFooter>
      </form>
    </Dialog>
  );
}

type LinkRow = NonNullable<TeamImportPageView['links']>['rows'][number];

function LinkField({ row }: { row: LinkRow }) {
  const t = useTranslations('members');
  return (
    <Input
      readOnly
      aria-label={t('link.title', { email: row.email })}
      value={row.url}
      onFocus={(event) => event.target.select()}
    />
  );
}

function CopyLink({ row }: { row: LinkRow }) {
  const t = useTranslations('members');
  return (
    <Button size="compact" aria-label={t('import.copyFor', { person: row.email })} onClick={row.onCopy}>
      {t('link.copy')}
    </Button>
  );
}

const linkCells = [
  { id: 'email', header: 'import.columns.email', nowrap: true, cell: (row) => <b>{row.email}</b> },
  { id: 'link', header: 'link.label', cell: (row) => <LinkField row={row} /> },
  { id: 'copy', header: 'link.copy', actions: true, cell: (row) => <CopyLink row={row} /> },
] as const satisfies (Omit<DataTableColumn<LinkRow>, 'header'> & { header: string })[];

/** Where no email is sent: each person's link, shown once. */
export function ListLinks({ links }: { links: NonNullable<TeamImportPageView['links']> }) {
  const t = useTranslations('members');
  const tp = useTranslations('pager');
  const rows = links.rows;
  return (
    <section aria-labelledby="team-links-heading" className="flex flex-col gap-3">
      <h2 id="team-links-heading" className="text-card font-bold text-text">
        {t('import.links')}
      </h2>
      <p className="text-body">{t('add.linkOnce', { expiresAt: new Date(rows[0]?.expiresAt ?? 0) })}</p>
      <DataTable
        caption={t('import.links')}
        columns={linkCells.map(({ header, ...column }) => ({ ...column, header: t(header) }))}
        rows={rows}
        getRowId={(row) => row.email}
        emptyMessage=""
        footer={
          <Pager
            page={links.page}
            pages={links.pages}
            onPage={links.onPage}
            label={tp('label')}
            previousLabel={tp('previous')}
            nextLabel={tp('next')}
            status={tp('status', { page: links.page + 1, pages: links.pages })}
          />
        }
      />
      {/* Mounted empty with the list: a status that mounts with its text in it is often not announced. */}
      <output className="text-meta text-text-2">{links.copied && t(`link.copied.${links.copied}`)}</output>
    </section>
  );
}
