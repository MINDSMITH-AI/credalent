'use client';

import type { Messages } from '@credalent/i18n';
import { useTranslations } from '@credalent/i18n/react';
import {
  Button,
  IconButton,
  DataTable,
  Dialog,
  DialogClose,
  DialogFooter,
  Input,
  Label,
  SuccessBanner,
  type DataTableColumn,
} from '@credalent/ui';
import { Archive, Pencil } from 'lucide-react';
import { useRef, type MouseEvent, type ReactNode } from 'react';
import { CLIENT_NAME_MAX, type ClientRow, type ClientsView } from '../domain/clients.ts';

type Row = ClientRow & { label: ReactNode; jobs: ReactNode; actions: ReactNode };

const cells: (Omit<DataTableColumn<Row>, 'header'> & { id: keyof Messages['clients']['columns'] })[] = [
  { id: 'name', cell: (row) => row.label },
  { id: 'openJobs', cell: (row) => row.jobs },
  { id: 'actions', cell: (row) => row.actions },
];

/**
 * An agency's clients (AIV-P1-056): each with its open jobs, "Add client", rename, and archive after confirming.
 * Archived clients stay listed, marked, so their jobs keep resolving.
 */
export function ClientsList({ view }: { view: ClientsView }) {
  const t = useTranslations('clients');
  // The dialogs have no trigger, so focus goes back by hand to the button that opened them (or stays put if it is gone).
  const opener = useRef<HTMLElement | null>(null);
  const opened = (open: () => void) => (event: MouseEvent<HTMLElement>) => {
    opener.current = event.currentTarget;
    open();
  };
  const returnFocus = (event: Event) => {
    if (!opener.current?.isConnected) return;
    event.preventDefault();
    opener.current.focus();
  };
  const fieldError = view.error === 'name' || view.error === 'exists' ? view.error : null;
  const columns = cells.map((column) => ({ ...column, header: t(`columns.${column.id}`) }));
  // The cells' content is built here, as elements, so the column definitions stay module-level and stable.
  const rows: Row[] = view.rows.map((row) => ({
    ...row,
    label: (
      <>
        <span className="font-semibold text-text">{row.name}</span>
        {row.archived && <span className="ms-2 text-meta text-text-2">{t('archived')}</span>}
      </>
    ),
    jobs: t('openJobs', { count: row.openJobs }),
    actions: !row.archived && (
      <span className="flex flex-wrap gap-2">
        {/* Icon buttons, their words in a tooltip and the name (AIV-P1-319). */}
        <IconButton
          variant="ghost"
          label={t('rename')}
          icon={<Pencil aria-hidden="true" className="size-4" />}
          aria-label={t('renameFor', { name: row.name })}
          onClick={opened(() => view.onRenameOpen(row))}
        />
        <IconButton
          variant="ghost"
          label={t('archive')}
          icon={<Archive aria-hidden="true" className="size-4" />}
          aria-label={t('archiveFor', { name: row.name })}
          onClick={opened(() => view.onArchiveOpen(row))}
        />
      </span>
    ),
  }));

  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <SuccessBanner>{view.done && t(`done.${view.done}`)}</SuccessBanner>
      {view.error === 'failed' && (
        <p role="alert" className="text-body font-semibold text-err-text">
          {t('errors.failed')}
        </p>
      )}
      <form
        noValidate
        className="flex flex-col gap-1"
        onSubmit={(event) => {
          event.preventDefault();
          void view.onAdd();
        }}
      >
        <Label htmlFor="client-name">{t('name')}</Label>
        <div className="flex flex-wrap gap-2">
          <Input
            id="client-name"
            className="max-w-sm"
            maxLength={CLIENT_NAME_MAX}
            value={view.name}
            onChange={(event) => view.onNameChange(event.target.value)}
            aria-invalid={fieldError ? true : undefined}
            aria-describedby={fieldError ? 'client-name-error' : undefined}
          />
          <Button type="submit" variant="primary" disabled={view.pending}>
            {t('add')}
          </Button>
        </div>
        {fieldError && (
          <p id="client-name-error" role="alert" className="text-meta font-semibold text-err-text">
            {t(`errors.${fieldError}`)}
          </p>
        )}
      </form>
      <DataTable
        caption={t('caption')}
        columns={columns}
        rows={rows}
        getRowId={(row) => row.id}
        emptyMessage={t('empty')}
      />

      <Dialog
        open={view.renaming !== null}
        onOpenChange={(open) => !open && view.onClose()}
        onCloseAutoFocus={returnFocus}
        title={t('renameTitle')}
        closeLabel={t('close')}
      >
        <form
          noValidate
          className="flex flex-col gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            void view.onRename();
          }}
        >
          <Label htmlFor="client-rename">{t('name')}</Label>
          <Input
            id="client-rename"
            maxLength={CLIENT_NAME_MAX}
            value={view.renaming?.name ?? ''}
            onChange={(event) => view.onRenameChange(event.target.value)}
            aria-invalid={view.renaming?.error ? true : undefined}
            aria-describedby={view.renaming?.error ? 'client-rename-error' : undefined}
          />
          {view.renaming?.error && (
            <p id="client-rename-error" role="alert" className="text-meta font-semibold text-err-text">
              {t(`errors.${view.renaming.error}`)}
            </p>
          )}
          <DialogFooter>
            <DialogClose asChild>
              <Button>{t('cancel')}</Button>
            </DialogClose>
            <Button type="submit" variant="primary" disabled={view.pending}>
              {t('save')}
            </Button>
          </DialogFooter>
        </form>
      </Dialog>

      <Dialog
        open={view.archiving !== null}
        onOpenChange={(open) => !open && view.onClose()}
        onCloseAutoFocus={returnFocus}
        title={t('archiveTitle', { name: view.archiving?.name ?? '' })}
        description={t('archiveBody')}
        closeLabel={t('close')}
      >
        <DialogFooter>
          <DialogClose asChild>
            <Button>{t('cancel')}</Button>
          </DialogClose>
          <Button onClick={() => void view.onArchive()} disabled={view.pending}>
            {t('archive')}
          </Button>
        </DialogFooter>
      </Dialog>
    </div>
  );
}
