// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { doublePresses, tap } from '@credalent/ui/testing';
import { cleanup, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import type { ClientRow, ClientsView } from '../domain/clients.ts';
import { ClientsList } from './ClientsList.tsx';

afterEach(cleanup);

const dune: ClientRow = { id: '1', name: 'Dune Logistics', openJobs: 1, archived: false };

// AIV-P1-768: at 390 px the confirm button can sit where the button that opened the dialog was.
const confirm = () => within(screen.getByRole('dialog')).getByRole('button', { name: 'Archive' });

// SAFETY: mutation check: `onePress` taken off "Archive" -> both cases failed
it.each(doublePresses)('a %s on a row\'s "Archive" opens the dialog and applies nothing', async (_, gesture) => {
  const onArchive = vi.fn(async () => {});
  const intl = await intlConfig('en', 'Asia/Dubai');
  function Page() {
    const [archiving, setArchiving] = useState<ClientRow | null>(null);
    const view: ClientsView = {
      rows: [dune],
      name: '',
      onNameChange: vi.fn(),
      onAdd: vi.fn(),
      error: null,
      pending: false,
      renaming: null,
      onRenameOpen: vi.fn(),
      onRenameChange: vi.fn(),
      onRename: vi.fn(),
      archiving,
      onArchiveOpen: setArchiving,
      onArchive,
      onClose: () => setArchiving(null),
      done: null,
    };
    return <ClientsList view={view} />;
  }
  render(
    <IntlProvider {...intl}>
      <Page />
    </IntlProvider>,
  );
  await gesture(screen.getByRole('button', { name: 'Archive Dune Logistics' }), confirm);
  expect(screen.getByRole('dialog')).toBeTruthy();
  expect(onArchive).not.toHaveBeenCalled();
  // A later, separate press.
  await tap(confirm(), 'mouse');
  expect(onArchive).toHaveBeenCalledOnce();
});
