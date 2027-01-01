// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import type { ComponentProps } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { CvCheck, CvRow } from '../domain/addApplicants.ts';
import { AddApplicantsDialog } from './AddApplicantsDialog.tsx';

// AIV-P1-111: the Add CVs list in every row state, from plain props. Synthetic file names and opaque ids only.
afterEach(cleanup);

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});

const ID = '0190d4a2-0000-7000-8000-0000000000f1';
const rows: CvRow[] = [
  { key: '0', name: 'cv-sample-0.pdf', upload: { phase: 'idle' } },
  { key: '1', name: 'cv-sample-1.pdf', upload: { phase: 'uploading', percent: 40 } },
  { key: '2', name: 'cv-sample-2.pdf', upload: { phase: 'checking' } },
  { key: '3', name: 'cv-sample-3.pdf', upload: { phase: 'done', fileId: ID } },
  { key: '4', name: 'cv-sample-4.pdf', upload: { phase: 'error', message: 'limits.cv' } },
  { key: '5', name: 'cv-sample-5.pdf', upload: { phase: 'error', message: 'notAccepted' } },
];

const props: ComponentProps<typeof AddApplicantsDialog> = {
  open: true,
  onOpenChange: () => {},
  source: 'email',
  onSourceChange: () => {},
  accept: '.pdf,.docx',
  onSelectCvs: () => {},
  rows,
  over: 0,
  max: 1000,
  onSelectFolder: () => {},
  leftOut: [],
  pickErrors: [],
  opening: false,
  readyCount: 1,
  unsavedCount: 6,
  failedCount: 2,
  check: { files: 0, people: 0, adds: 0, merged: 0, submitted: 0, repeats: new Set() },
  checking: false,
  checkError: null,
  onRemove: () => {},
  onRetry: () => {},
  jobTitle: 'Senior AI Engineer',
  confirmed: true,
  onConfirmedChange: () => {},
  canSubmit: true,
  pending: false,
  result: null,
  failure: null,
  onSubmit: () => {},
  rankingHref: null,
  mode: 'cv',
  onModeChange: () => {},
  sheet: { accept: '.csv,.xlsx', upload: { phase: 'idle' }, error: null, pending: false, onSelectFile: () => {} },
};
const show = (p: Partial<typeof props> = {}) =>
  render(
    <IntlProvider {...intl}>
      <AddApplicantsDialog {...props} {...p} />
    </IntlProvider>,
  );

describe('An empty file (AIV-P1-497)', () => {
  it('is refused as empty, not as the wrong type or size', () => {
    show({ rows: [{ key: '9', name: 'bad-empty.pdf', upload: { phase: 'error', message: 'empty' } }] });
    expect(screen.getByText('This file is empty.')).toBeTruthy();
  });
});

describe('Add CVs list (AIV-P1-111)', () => {
  it('lists each row with its state; only the uploading row has a progress bar, ready and failed rows a Remove button', () => {
    show();
    const list = screen.getByRole('list', { name: '6 files' });
    expect([...list.querySelectorAll('li')].map((li) => li.textContent)).toEqual([
      'PDFcv-sample-0.pdfWaiting',
      'PDFcv-sample-1.pdfUploading… 40%',
      'PDFcv-sample-2.pdfChecking…',
      'PDFcv-sample-3.pdfUploaded',
      'PDFcv-sample-4.pdfPDF, Word, JPG or PNG, up to 10 MB.Not added',
      'PDFcv-sample-5.pdfWe cannot use this file. Try a different file.Not added',
    ]);
    expect(list.querySelectorAll('progress')).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: /^Remove/ }).map((b) => b.getAttribute('aria-label'))).toEqual([
      'Remove cv-sample-3.pdf',
      'Remove cv-sample-4.pdf',
      'Remove cv-sample-5.pdf',
    ]);
  });

  it('one polite status line gives the totals; the rows are not live regions', () => {
    show();
    expect(screen.getByText('1 of 6 uploaded · 2 could not be used').tagName).toBe('OUTPUT');
    expect(screen.getByRole('list', { name: '6 files' }).querySelector('[role="status"], output, [aria-live]')).toBe(
      null,
    );
    cleanup();
    show({ readyCount: 48, unsavedCount: 48, failedCount: 0, rows: rows.slice(3, 4) });
    expect(screen.getByText('48 of 48 uploaded').tagName).toBe('OUTPUT');
  });

  it('Remove drops the row and moves focus to the next Remove button, then to the list', async () => {
    const onRemove = vi.fn();
    show({ onRemove });
    await userEvent.click(screen.getByRole('button', { name: 'Remove cv-sample-4.pdf' }));
    expect(onRemove).toHaveBeenCalledWith('4');
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Remove cv-sample-5.pdf' }));
    await userEvent.click(screen.getByRole('button', { name: 'Remove cv-sample-5.pdf' }));
    expect(document.activeElement).toBe(screen.getByRole('list', { name: '6 files' }));
  });

  it('removing the last row moves focus to the dialog, not the page', async () => {
    show({ rows: rows.slice(4, 5), readyCount: 0, unsavedCount: 1, failedCount: 1 });
    await userEvent.click(screen.getByRole('button', { name: 'Remove cv-sample-4.pdf' }));
    expect(document.activeElement).toBe(screen.getByRole('dialog'));
  });

  it('the add button counts the people the ready CVs add, disabled until they can be saved', () => {
    show({ canSubmit: false, readyCount: 0 });
    expect(screen.getByRole('button', { name: 'Add CVs' })).toHaveProperty('disabled', true);
    cleanup();
    show({ readyCount: 47, check: { ...props.check, adds: 46 } });
    expect(screen.getByRole('button', { name: 'Add 46 people' })).toHaveProperty('disabled', false);
  });

  // AIV-P1-267: an upload that did not finish (network, storage) says so and offers "Try again"; a refused file does not.
  it('offers Try again only on a row whose upload did not finish', async () => {
    const onRetry = vi.fn();
    const failed: CvRow = { key: '6', name: 'cv-sample-6.pdf', upload: { phase: 'error', message: 'failed' } };
    show({ onRetry, rows: [...rows, failed] });
    expect(screen.getByRole('list', { name: '7 files' }).querySelectorAll('li')[6]?.textContent).toBe(
      'PDFcv-sample-6.pdfThe upload did not finish. Try again.Not added',
    );
    expect(screen.getAllByRole('button', { name: /^Try again/ }).map((b) => b.getAttribute('aria-label'))).toEqual([
      'Try again cv-sample-6.pdf',
    ]);
    await userEvent.click(screen.getByRole('button', { name: 'Try again cv-sample-6.pdf' }));
    expect(onRetry).toHaveBeenCalledWith('6');
  });

  it('with a null trigger, renders no button of its own', () => {
    show({ open: false, trigger: null });
    expect(screen.queryByRole('button', { name: 'Add CVs' })).toBeNull();
  });

  it('past the list limit, says how many were left out', () => {
    show({ over: 10, max: 200 });
    expect(screen.getByRole('alert').textContent).toBe(
      '10 more CVs were not added: 200 at a time. Add them after these.',
    );
  });
});

// AIV-P1-104, AIV-P1-165: nothing is chosen or ticked for the recruiter, and the hint beside the button says what is missing.
/** The disabled add button's hint. */
const hint = () => {
  const add = screen.getByRole('button', { name: 'Add 7 people' });
  expect(add).toHaveProperty('disabled', true);
  return document.getElementById(add.getAttribute('aria-describedby') ?? '')?.textContent;
};

describe('Scenario: The add button waits for the confirmation', () => {
  // AIV-P1-782 (F81, F82): 8 files, one of them a duplicate, are 7 people; the reason stands in the button's own footer.
  const eight = {
    readyCount: 8,
    check: { files: 8, people: 7, adds: 7, merged: 1, submitted: 0, repeats: new Set('8') },
  };
  it('stands in the footer with the button, not up at the box', () => {
    show({ ...eight, confirmed: false, canSubmit: false });
    const footer = screen.getByRole('button', { name: 'Add 7 people' }).closest('[data-dialog-footer]');
    expect(footer?.textContent).toContain('8 CVs ready to addTick the box above to add these CVs.');
  });
  const confirmation = 'I am responsible for having the right to process these CVs for Senior AI Engineer.';
  it('an unticked box: the source first, then the tick', async () => {
    const onConfirmedChange = vi.fn();
    show({ ...eight, source: '', confirmed: false, canSubmit: false, onConfirmedChange });
    expect(hint()).toBe('Choose where they came from to add them.');
    cleanup();
    show({ ...eight, confirmed: false, canSubmit: false, onConfirmedChange });
    expect(hint()).toBe('Tick the box above to add these CVs.');
    const box = screen.getByRole('checkbox', { name: confirmation });
    expect(box).toHaveProperty('checked', false);
    box.focus();
    await userEvent.keyboard(' ');
    expect(onConfirmedChange).toHaveBeenCalledWith(true);
  });
});

// AIV-P1-102: the check before adding, from plain props.
describe('Scenario: The check summarises the batch', () => {
  const check = (key: string, extra: Partial<CvCheck> = {}): CvCheck => ({
    fileId: ID,
    key,
    sha256: key,
    emails: [],
    byEmail: false,
    known: false,
    name: null,
    onJob: false,
    alsoIn: [],
    submitted: null,
    ...extra,
  });
  const done = { phase: 'done', fileId: ID } as const;
  const checked: CvRow[] = [
    {
      key: 'a',
      name: 'cv-sample-a.pdf',
      upload: done,
      check: check('anna', {
        known: true,
        name: 'Anna Schmidt',
        submitted: { client: 'Falcon Pay', at: new Date('2026-11-03T10:00:00.000Z') },
      }),
    },
    {
      key: 's1',
      name: 'cv-sample-s1.pdf',
      upload: done,
      check: check('sneha', { known: true, name: 'Sneha Iyer', alsoIn: ['Staff Backend Engineer'] }),
    },
    { key: 's2', name: 'cv-sample-s2.pdf', upload: done, check: check('sneha', { known: true, name: 'Sneha Iyer' }) },
    { key: 'n', name: 'cv-sample-n.pdf', upload: done, check: check('new') },
  ];

  it('heads the list with the counts and marks each file with its duplicates and submissions', () => {
    show({
      rows: checked,
      check: { files: 48, people: 46, adds: 46, merged: 2, submitted: 1, repeats: new Set(['s2']) },
    });
    expect(screen.getByRole('heading', { name: 'Review files' })).toBeTruthy();
    expect(
      screen.getByText('46 people · 2 merged in this batch · 1 was already submitted to this client'),
    ).toBeTruthy();
    const items = screen.getAllByRole('listitem').map((li) => li.textContent);
    expect(items).toEqual([
      'PDFcv-sample-a.pdfAnna Schmidt · Candidate on recordUploadedAlready submitted to this clientSubmitted to Falcon Pay on Tue 3 Nov',
      'PDFcv-sample-s1.pdfSneha Iyer · Candidate on recordUploadedExisting candidate in this workspaceAlso in Staff Backend Engineer. This is a cross-job match, not a duplicate within this upload.',
      'PDFcv-sample-s2.pdfSneha Iyer · Duplicate mergedUploaded',
      'PDFcv-sample-n.pdfNew candidateUploaded',
    ]);
  });

  it('names someone known by the email in the CV, and says adding it adds no second person (AIV-P1-782)', () => {
    const arjun = check('arjun', { known: true, byEmail: true, name: 'Arjun Menon', onJob: true });
    show({ rows: [{ key: 'm', name: 'cv-sample-m.pdf', upload: done, check: arjun }] });
    expect(screen.getByRole('listitem').textContent).toBe(
      'PDFcv-sample-m.pdfArjun Menon · Candidate on recordUploadedAlready on this jobThe email and name in this CV match. It is added to their application: no second person.',
    );
    expect(screen.getByRole('button', { name: 'Add CVs' })).toBeTruthy();
  });

  it('says someone was removed from this job and how to bring them back, never that they are on it (AIV-P1-782)', () => {
    const arjun = check('arjun', { known: true, byEmail: true, name: 'Arjun Menon', offJob: 'removed' });
    show({ rows: [{ key: 'm', name: 'cv-sample-m.pdf', upload: done, check: arjun }] });
    const row = screen.getByRole('listitem').textContent;
    expect(row).toContain('Removed from this job');
    expect(row).toContain('choose Stage: Removed, then Restore to job');
    expect(row).not.toContain('Already on this job');
  });

  it('says it is still checking until every ready CV has its check', () => {
    show({ rows: rows.slice(3, 4), checking: true });
    expect(screen.getByText('Checking for duplicates and earlier submissions…')).toBeTruthy();
  });

  it('says how many people were added to the job once confirmed', () => {
    show({
      result: {
        ok: true,
        applications: [
          { applicationId: 'a1', created: true },
          { applicationId: 'a2', created: true },
        ],
      },
    });
    expect(
      screen.getByText(
        '2 people added to Senior AI Engineer. Credalent reads each CV now. Nobody is assessed until you choose Assess fully.',
      ),
    ).toBeTruthy();
  });
});

// The owner's mock of 20 Dec 2026: the standard file-import dialog.
describe('The file-import dialog', () => {
  it('shows the job, the sources as radios, the ready count and Cancel', () => {
    show({ readyCount: 1, rows: rows.slice(3, 4), unsavedCount: 1, failedCount: 0 });
    expect(screen.getByRole('dialog', { description: 'Senior AI Engineer' })).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'WhatsApp' })).toBeTruthy();
    expect(screen.getByText('1 CV ready to add')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeTruthy();
  });

  it('on "CSV / Excel" asks for the file only: no source, no confirmation, no add button', async () => {
    const onModeChange = vi.fn();
    show({ onModeChange, rows: [], unsavedCount: 0, failedCount: 0, readyCount: 0 });
    await userEvent.click(screen.getByRole('radio', { name: 'CSV / Excel' }));
    expect(onModeChange).toHaveBeenCalledWith('sheet');
    cleanup();
    show({ mode: 'sheet' });
    expect(screen.getByText('Drop a CSV or Excel file here or')).toBeTruthy();
    expect(screen.queryByRole('radio', { name: 'LinkedIn' })).toBeNull();
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(screen.queryByRole('button', { name: /^Add/ })).toBeNull();
  });

  it('draws no switch where only CVs are taken', () => {
    show({ sheet: undefined });
    expect(screen.queryByRole('radio', { name: 'CSV / Excel' })).toBeNull();
  });
});

describe('The sheet tab and the switch', () => {
  const sheet = { accept: '.csv', pending: false, onSelectFile: () => {} };

  it('shows a refused upload or import in the drop zone', () => {
    show({ mode: 'sheet', sheet: { ...sheet, upload: { phase: 'error', message: 'notAccepted' }, error: null } });
    expect(screen.getByRole('alert').textContent).toBe('We cannot use this file. Try a different file.');
    cleanup();
    show({ mode: 'sheet', sheet: { ...sheet, upload: { phase: 'idle' }, error: 'jobNotFound' } });
    expect(screen.getByRole('alert').textContent).toBe('This job was not found.');
  });

  it('holds the switch while a CV waits to be added, not for refused files only', () => {
    show({ unsavedCount: 6, failedCount: 2 });
    expect(screen.getByText('To import a CSV or Excel file, add these CVs or remove them first.')).toBeTruthy();
    expect(screen.getByRole('radiogroup', { name: 'What to upload' })).toHaveProperty('disabled', true);
    cleanup();
    show({ rows: rows.slice(4), unsavedCount: 2, failedCount: 2, readyCount: 0 });
    expect(screen.getByRole('radiogroup', { name: 'What to upload' })).toHaveProperty('disabled', false);
  });

  it('badges a refused picture by its own type', () => {
    show({ rows: [{ key: 'p', name: 'photo-sample.png', upload: { phase: 'error', message: 'limits.cv' } }] });
    expect(screen.getByRole('listitem').textContent).toMatch(/^PNG/);
  });
});

describe('A zip or a folder (AIV-P2-166)', () => {
  it('lists what was left out with its reason, and passes axe', async () => {
    const { baseElement } = show({
      leftOut: [
        { name: 'notes.txt', reason: 'type' },
        { name: 'big.pdf', reason: 'size' },
      ],
    });
    const list = screen.getByRole('region', { name: '2 files left out' });
    expect([...list.querySelectorAll('li')].map((li) => li.textContent)).toEqual([
      'notes.txtPDF or Word only',
      'big.pdf10 MB per file',
    ]);
    const { violations } = await axe.run(baseElement, {
      rules: { 'color-contrast': { enabled: false }, region: { enabled: false } },
    });
    expect(violations).toEqual([]);
  });

  it.each([
    ['zipProtected', 'This zip is password protected.'],
    ['zipDamaged', 'This zip could not be opened.'],
    ['zipEmpty', 'No PDF or Word files in this zip.'],
    ['tooMany', 'Add up to 1,000 CVs at a time.'],
  ] as const)('says why a pick was refused: %s', (pickError, message) => {
    show({ pickErrors: [{ name: 'sample.zip', error: pickError }], rows: [] });
    expect(screen.getByRole('alert').textContent).toBe(message);
  });

  it('names each refused zip when there are several, and counts left-out files past 100', () => {
    show({
      pickErrors: [
        { name: 'a.zip', error: 'zipProtected' },
        { name: 'b.zip', error: 'zipDamaged' },
      ],
      leftOut: Array.from({ length: 103 }, (_, i) => ({ name: `notes-${i}.txt`, reason: 'type' as const })),
      rows: [],
    });
    expect(screen.getByRole('alert').textContent).toBe(
      'a.zip: This zip is password protected. b.zip: This zip could not be opened.',
    );
    expect(screen.getByRole('region', { name: '103 files left out' }).querySelectorAll('li')).toHaveLength(100);
    expect(screen.getByText('and 3 more')).toBeTruthy();
  });

  it('the folder button is reached and pressed by keyboard, and gives each file with its path', async () => {
    const onSelectFolder = vi.fn();
    show({ onSelectFolder, rows: [] });
    const button = screen.getByRole('button', { name: 'Choose a folder' });
    const input = button.nextElementSibling as HTMLInputElement;
    const opened = vi.spyOn(input, 'click');
    button.focus();
    await userEvent.keyboard('{Enter}');
    expect(opened).toHaveBeenCalledOnce();
    expect(input.hasAttribute('webkitdirectory')).toBe(true);
    const file = new File(['x'], 'cv.pdf');
    await userEvent.upload(input, file);
    expect(await onSelectFolder.mock.calls[0]?.[0]).toEqual([{ file, path: 'cv.pdf' }]);
  });
});

// AIV-P1-801, R18: after adding 3 CVs the two refused ones read "0 of 2 uploaded", and "Add 1 person" stood beside
// "3 CVs ready" while the check ran.
describe('Scenario: R18 The upload count is right', () => {
  it('with only refused files left it counts those, and no upload', () => {
    show({ readyCount: 0, unsavedCount: 2, failedCount: 2 });
    expect(screen.getByText('2 files could not be used')).toBeTruthy();
    expect(screen.queryByText(/0 of 2/)).toBeNull();
  });

  it('the button names a number only once every CV is checked', () => {
    const check = { files: 1, people: 1, adds: 1, merged: 0, submitted: 0, repeats: new Set<string>() };
    show({ readyCount: 3, unsavedCount: 3, failedCount: 0, check, checking: true });
    expect(screen.getByRole('button', { name: 'Add CVs' })).toBeTruthy();
    expect(screen.queryByText(/ready to add/)).toBeNull();
    cleanup();
    show({ readyCount: 3, unsavedCount: 3, failedCount: 0, check: { ...check, adds: 3 } });
    expect(screen.getByRole('button', { name: 'Add 3 people' })).toBeTruthy();
    expect(screen.getByText('3 CVs ready to add')).toBeTruthy();
  });
});
