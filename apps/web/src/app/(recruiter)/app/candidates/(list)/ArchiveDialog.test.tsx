// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { ArchiveTarget } from '@/features/people/domain/archive.ts';
import { useArchiveController } from '@/features/people/hooks/useArchiveController.ts';
import { ArchiveDialog } from '@/features/people/components/ArchiveDialog.tsx';

// AIV-P2-140: the archive preview with its controller and faked server actions. The server's own checks are
// tests/integration/src/archive-restore.test.ts. Synthetic cast only.
afterEach(cleanup);

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});

const FATIMA = { id: '0190d4a2-0000-7000-8000-000000000001', name: 'Fatima Al Hammadi' };
const HALA = { id: '0190d4a2-0000-7000-8000-000000000002', name: 'Hala Saleh' };
const SARA = { id: '0190d4a2-0000-7000-8000-000000000003', name: 'Sara Al Qahtani' };

const services = () => ({
  previewArchive: vi.fn(async () => [
    { personId: SARA.id, block: { kind: 'process' as const, jobTitle: 'Senior AI Engineer' } },
  ]),
  archivePeople: vi.fn(async (input: { personIds: string[] }) => ({ archived: input.personIds, blocked: [] })),
  restorePeople: vi.fn(async (input: { personIds: string[] }) => ({ restored: input.personIds })),
});

/** The server actions as the controller takes them: an action may also answer "Ask an admin to do this." */
type Services = NonNullable<Parameters<typeof useArchiveController>[1]>;

function Harness({ s, people, onDone }: { s: Services; people: ArchiveTarget[]; onDone: () => void }) {
  const view = useArchiveController(onDone, s);
  return (
    <>
      <button type="button" onClick={() => void view.onPreview('archive', people)}>
        open
      </button>
      <ArchiveDialog view={view} />
    </>
  );
}

const open = async (s: Services, onDone = vi.fn()) => {
  render(
    <IntlProvider {...intl}>
      <Harness s={s} people={[FATIMA, HALA, SARA]} onDone={onDone} />
    </IntlProvider>,
  );
  await userEvent.click(screen.getByRole('button', { name: 'open' }));
  return screen.findByRole('dialog');
};

describe('ArchiveDialog', () => {
  it('says 2 people will be archived and names Sara with her reason', async () => {
    const dialog = await open(services());
    expect(dialog.textContent).toContain('Archive 2 people');
    expect(dialog.textContent).toContain('2 people will be archived:');
    expect(dialog.textContent).toContain(
      'Sara Al Qahtani is in a live process on Senior AI Engineer. Record the decision first.',
    );
    expect(dialog.textContent).toContain('They leave your lists. You can restore them at any time.');
  });

  // AIV-P2-219: a recruiter in a group, and someone also on a job she does not see.
  it('says "Ask an admin to do this." when the check or the confirm is an admin\'s, names no job and changes nothing', async () => {
    const refusedCheck = { ...services(), previewArchive: vi.fn(async () => ({ askAdmin: true as const })) };
    render(
      <IntlProvider {...intl}>
        <Harness s={refusedCheck} people={[FATIMA]} onDone={vi.fn()} />
      </IntlProvider>,
    );
    await userEvent.click(screen.getByRole('button', { name: 'open' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Ask an admin to do this.');
    expect(screen.queryByRole('dialog')).toBeNull();
    cleanup();

    const onDone = vi.fn();
    const refusedConfirm = { ...services(), archivePeople: vi.fn(async () => ({ askAdmin: true as const })) };
    const dialog = await open(refusedConfirm, onDone);
    await userEvent.type(within(dialog).getByRole('textbox'), 'Moved abroad');
    await userEvent.click(screen.getByRole('button', { name: 'Archive' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Ask an admin to do this.');
    expect(onDone).not.toHaveBeenCalled();
  });

  // SAFETY: mutation check: removed the empty-reason guard in useArchiveController.onConfirm -> this test failed
  it('confirming without a reason shows "Give a reason" and changes nothing', async () => {
    const s = services();
    await open(s);
    await userEvent.click(screen.getByRole('button', { name: 'Archive' }));
    expect(await screen.findByText('Give a reason')).toBeTruthy();
    expect(s.archivePeople).not.toHaveBeenCalled();
  });

  it('archives only those the preview let through, with the reason, then says so', async () => {
    const s = services();
    const onDone = vi.fn();
    await open(s, onDone);
    await userEvent.type(screen.getByLabelText('Reason'), 'Moved abroad');
    await userEvent.click(screen.getByRole('button', { name: 'Archive' }));
    expect(s.archivePeople).toHaveBeenCalledWith({ personIds: [FATIMA.id, HALA.id], reason: 'Moved abroad' });
    await waitFor(() => expect(screen.getByText('2 people archived.')).toBeTruthy());
    expect(onDone).toHaveBeenCalled();
  });

  it('opens nothing when the check cannot be read', async () => {
    const s = services();
    s.previewArchive.mockRejectedValue(new Error('down'));
    render(
      <IntlProvider {...intl}>
        <Harness s={s} people={[HALA]} onDone={vi.fn()} />
      </IntlProvider>,
    );
    await userEvent.click(screen.getByRole('button', { name: 'open' }));
    expect(await screen.findByText('We could not check who can be archived. Try again.')).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
