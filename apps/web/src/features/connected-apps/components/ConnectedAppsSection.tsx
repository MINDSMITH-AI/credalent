'use client';
// AIV-P1-228: "Connected apps" on the member's account page. There is no artboard; it follows the Settings pages'
// pattern (the Members table: a heading, the shared DataTable, a compact button per row and a Dialog to confirm).
// Deviations, until the canvas draws it:
// - the page is /app/account, reached from the avatar and its "Your account" label in the top bar (a link), not from a
//   menu: the shell has no account menu, and a sidebar entry would move the shell's artboard layout;
// - with no connections the section shows the Packs empty state (a bordered card, one line, one link);
// - one row per connection, its name ("ChatGPT", "Claude") as text from the hosts' allowlist, never a remote logo;
//   "connected" and "last used" on a line under it, in the workspace time zone, named;
// - "Disconnect" asks in a plain Dialog, not the preview-confirm card: it is the member's own change, not the
//   assistant's or a bulk action (DESIGN.md).

import { useTimeZone, useTranslations, zoneLabel } from '@credalent/i18n/react';
import {
  Button,
  buttonClassName,
  Card,
  DataTable,
  Dialog,
  DialogFooter,
  onePress,
  RowActions,
  type DataTableColumn,
} from '@credalent/ui';
import { Unplug } from 'lucide-react';
import Link from 'next/link';
import { useRef, type ReactNode } from 'react';
import type { ConnectedApp, ConnectedAppsView } from '../domain/connectedApps.ts';

function AppCell({ app }: { app: ConnectedApp }) {
  const t = useTranslations('connectedApps');
  const timeZone = useTimeZone();
  return (
    <div className="flex flex-col">
      <span className="font-bold text-text">{app.name}</span>
      <span className="text-meta text-text-2">
        {t('detail', {
          connectedAt: new Date(app.connectedAt),
          lastUsedAt: new Date(app.lastUsedAt),
          timeZone: zoneLabel(timeZone),
        })}
      </span>
    </div>
  );
}

type Row = ConnectedApp & { action: ReactNode };

// Module-level cell renderers (stable across renders); the component adds the translated headers.
const cells: (Omit<DataTableColumn<Row>, 'header'> & { id: 'app' | 'actions' })[] = [
  { id: 'app', cell: (row) => <AppCell app={row} /> },
  { id: 'actions', cell: (row) => row.action, actions: true },
];

export function ConnectedAppsSection({ view }: { view: ConnectedAppsView }) {
  const t = useTranslations('connectedApps');
  const heading = useRef<HTMLHeadingElement>(null);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const columns = cells.map((column) => ({ ...column, header: t(column.id) }));
  const rows = view.apps.map((app) => ({
    ...app,
    action: (
      <RowActions
        actions={[
          {
            id: 'disconnect',
            label: t('disconnect'),
            name: t('disconnectFor', { app: app.name }),
            icon: <Unplug aria-hidden="true" className="size-4" />,
            onClick: (event) => {
              trigger.current = event.currentTarget;
              view.onDisconnect(app.id);
            },
          },
        ]}
      />
    ),
  }));
  const { confirming } = view;
  return (
    <section aria-labelledby="connected-apps-title" className="flex flex-col gap-3">
      <h2 id="connected-apps-title" ref={heading} tabIndex={-1} className="font-display text-section text-text">
        {t('title')}
      </h2>
      <output className="text-body text-text">
        {view.disconnected && t('disconnected', { app: view.disconnected })}
      </output>
      {rows.length === 0 ? (
        // The Packs empty state (AIV-P1-382): a bordered card with one line and one way forward.
        <Card contentClassName="flex flex-col items-start gap-3 text-body text-text-2">
          <p>{t('empty')}</p>
          <Link href="/app/settings#integrations" className={buttonClassName('secondary')}>
            {t('toIntegrations')}
          </Link>
        </Card>
      ) : (
        <DataTable
          caption={t('caption')}
          columns={columns}
          rows={rows}
          getRowId={(app) => app.id}
          emptyMessage={null}
        />
      )}
      {confirming && (
        <Dialog
          open
          // Kept open while the disconnect runs, so its outcome is shown.
          onOpenChange={(next) => !next && !view.pending && view.onCancel()}
          // Back to the row's button; after a disconnect its row is gone, so to the section heading instead.
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            (trigger.current?.isConnected ? trigger.current : heading.current)?.focus();
          }}
          closeLabel={t('close')}
          closeDisabled={view.pending}
          title={t('dialogTitle', { app: confirming.name })}
          description={t('dialogBody', { app: confirming.name })}
        >
          <DialogFooter
            cancel={
              <Button type="button" disabled={view.pending} onClick={view.onCancel}>
                {t('cancel')}
              </Button>
            }
            main={
              <Button
                type="button"
                variant="primary"
                disabled={view.pending}
                {...onePress(() => void view.onConfirm())}
              >
                {t('disconnect')}
              </Button>
            }
          >
            {view.failed && (
              <p role="alert" className="w-full text-body text-err-text">
                {t('failed', { app: confirming.name })}
              </p>
            )}
          </DialogFooter>
        </Dialog>
      )}
    </section>
  );
}
