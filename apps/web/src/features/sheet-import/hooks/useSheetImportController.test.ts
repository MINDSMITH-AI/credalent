/** @vitest-environment jsdom */
import { getTranslations } from '@credalent/i18n';
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { addedKey, asking, onJobIn, peopleOf, toChoices, type SheetImportView } from '../domain/sheetImport.ts';
import { useSheetImportController } from './useSheetImportController.ts';

// AIV-P1-172 group 2: the mapping proposed once the header row arrives, and what the success line says. Server actions
// and uploads are stubbed; synthetic cast and opaque ids only.
const JOB = '0190d4a2-0000-7000-9000-000000001031';
const ID = '0190d4a2-0000-7000-9000-000000002031';
const refresh = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh, replace: vi.fn() }) }));
vi.mock('../services/sheetImport.ts', () => ({}));
vi.mock('@/features/files', () => ({
  useDirectUpload: () => ({ state: { phase: 'idle' }, accept: '.csv', onSelect: vi.fn(), reset: vi.fn() }),
}));

const view = (over: Partial<SheetImportView>): SheetImportView => ({
  id: ID,
  jobId: JOB,
  status: 'reading',
  problem: null,
  headers: [],
  mapping: { name: null, email: null, cvLink: null, phone: null },
  rows: [],
  ...over,
});
// What getSheetImport proposes for candidates-12.xlsx's header row (proposeMapping, modules/intake).
const READ = view({
  status: 'mapping',
  headers: ['Full name', 'E-mail', 'Phone', 'Resume URL'],
  mapping: { name: 0, email: 1, cvLink: 3, phone: 2 },
});

describe('Scenario: Columns are proposed once the file is read', () => {
  // SAFETY: mutation check: reseeded on the import id only again -> this test failed (the mapping stayed all empty)
  it('moving from reading to mapping on a refresh shows the proposed columns', () => {
    const { result, rerender } = renderHook(({ v }) => useSheetImportController(JOB, v, {} as never), {
      initialProps: { v: view({}) },
    });
    expect(result.current.mapping).toEqual({ name: null, email: null, cvLink: null, phone: null });
    rerender({ v: READ });
    expect(result.current.mapping).toEqual({ name: 0, email: 1, cvLink: 3, phone: 2 });
    expect(result.current.canConfirmMapping).toBe(true);
    // A change the recruiter makes stays while the step does.
    act(() => result.current.onMappingChange('phone', null));
    rerender({ v: { ...READ } });
    expect(result.current.mapping?.phone).toBeNull();
  });
});

// AIV-P1-732. SAFETY: mutation check: removed the usePolling call -> this test failed
describe('Scenario: The page reads again while the file is read, and stops when it is', () => {
  it('refreshes every 1.5 seconds while reading, not once the columns are proposed', () => {
    vi.useFakeTimers();
    refresh.mockClear();
    const { rerender } = renderHook(({ v }) => useSheetImportController(JOB, v, {} as never), {
      initialProps: { v: view({}) },
    });
    vi.advanceTimersByTime(3000);
    expect(refresh).toHaveBeenCalledTimes(2);
    rerender({ v: READ });
    vi.advanceTimersByTime(3000);
    expect(refresh).toHaveBeenCalledTimes(2);
    vi.useRealTimers();
  });
});

describe('Scenario Outline: The success line says what happens to the CVs', () => {
  it.each([
    ['every CV link was read', { count: 12, read: 12, unreadable: false }, 'added'],
    ['3 CV links could not be read', { count: 12, read: 9, unreadable: true }, 'addedSome'],
    ['no CV link could be read', { count: 12, read: 0, unreadable: true }, 'addedNone'],
    ['the file had no CV link', { count: 12, read: 0, unreadable: false }, 'addedNoCv'],
  ])('%s', (_case, added, key) => {
    expect(addedKey(added)).toBe(key);
  });

  it('reads as the Gherkin says for each case, and the caption names who is already on the job', async () => {
    const t = await getTranslations('en', 'Asia/Dubai');
    const line = (count: number, read: number, unreadable = true) =>
      t(`sheetImport.${addedKey({ count, read, unreadable })}`, {
        count,
        read,
        missing: count - read,
        title: 'Applied AI Engineer',
      });
    expect(line(12, 12)).toBe('12 people added to Applied AI Engineer. Credalent reads each CV next.');
    expect(line(12, 9)).toBe('12 people added to Applied AI Engineer. Credalent reads 9 CVs next. 3 have no CV yet.');
    expect(line(12, 0)).toBe(
      '12 people added to Applied AI Engineer. None of their CV links could be read. Add their CVs.',
    );
    expect(line(3, 0, false)).toBe('3 people added to Applied AI Engineer. Add their CVs to assess them.');
    expect(t('sheetImport.check.captionOnJob', { count: 11, onJob: 1, submitted: 0 })).toBe(
      '11 people to add · 1 already on this job',
    );
    expect(t('sheetImport.problems.on_job')).toBe('Already on this job');
  });

  it('counts the CVs of the people added, from the check before adding', async () => {
    const people = Array.from({ length: 12 }, (_, i) => ({
      row: i + 2,
      problem: null,
      name: `Person ${i}`,
      email: `person.${i}@example.com`,
      cv: i < 3 ? ('unreadable' as const) : ('attached' as const),
      alsoIn: [],
      submitted: null,
      repeatOf: null,
      person: null,
      match: null,
    }));
    // The first person again, now with a CV: one person, whose CV is read (AIV-P1-782).
    const again = { row: 15, problem: null, name: 'Person 0', email: 'person.0@example.com', cv: 'attached' as const };
    const repeat = { ...again, alsoIn: [], submitted: null, repeatOf: 2, person: null, match: null };
    const ready = view({ status: 'ready', rows: [...people, repeat, { row: 14, problem: 'on_job' }] });
    const addSheetImport = vi.fn(async () => ({ ok: true }));
    const { result } = renderHook(() => useSheetImportController(JOB, ready, { addSheetImport } as never));
    await act(() => result.current.onAdd());
    expect(result.current.added).toEqual({ count: 12, read: 10, unreadable: true });
  });
});

describe('Scenario: The answers for rows that match two people (AIV-P1-789)', () => {
  const [MALIK, KHOURY, OTHER] = ['a1', 'a2', 'a3'].map((n) => `0190d4a2-0000-7000-9000-0000000000${n}`) as [
    string,
    string,
    string,
  ];
  const usable = {
    problem: null,
    name: 'Rana Malik',
    email: 'rana.malik@example.com',
    cv: 'none' as const,
    alsoIn: [],
    submitted: null,
    repeatOf: null,
    person: null,
    match: null,
  };
  const ready = (phone: string) =>
    view({
      status: 'ready',
      rows: [
        { ...usable, row: 2, email: 'omar.haddad@example.com' },
        {
          ...usable,
          row: 3,
          person: MALIK,
          match: {
            email: { id: MALIK, name: 'Rana Malik', onJob: null },
            phone: { id: phone, name: 'Rana Khoury', onJob: null },
            joinInto: MALIK,
          },
        },
      ],
    });
  const add = (result: unknown) => {
    const addSheetImport = vi.fn(async (_input: unknown) => result);
    const hook = renderHook(({ v }) => useSheetImportController(JOB, v, { addSheetImport } as never), {
      initialProps: { v: ready(KHOURY) },
    });
    return { ...hook, addSheetImport };
  };
  const shown = { row: 3, emailPersonId: MALIK, phonePersonId: KHOURY };

  it.each([
    ['join', { ...shown, choice: 'join', adds: true }, 2],
    ['email', { ...shown, choice: 'apart', personId: MALIK }, 2],
    ['phone', { ...shown, choice: 'apart', personId: KHOURY }, 2],
    ['skip', { ...shown, choice: 'skip' }, 1],
  ] as const)('%s travels as the row number, the choice and ids only', async (answer, choice, count) => {
    const { result, addSheetImport } = add({ ok: true });
    act(() => result.current.onAnswer(3, answer));
    await act(() => result.current.onAdd());
    expect(addSheetImport).toHaveBeenCalledWith({
      sheetImportId: ID,
      rightToProcessConfirmed: true,
      choices: [choice],
    });
    expect(result.current.added?.count).toBe(count);
  });

  it('a refused row loses its answer and is read again; an answer for other people never stands', async () => {
    refresh.mockClear();
    const { result, rerender } = add({ ok: false, error: 'rowsChanged', rows: [3] });
    act(() => result.current.onAnswer(3, 'join'));
    await act(async () => {
      await expect(result.current.onAdd()).rejects.toThrow('rowsChanged');
    });
    expect(result.current.answers).toEqual({});
    expect(result.current.changedRows).toEqual([3]);
    expect(result.current.added).toBeNull();
    expect(refresh).toHaveBeenCalledTimes(1);

    act(() => result.current.onAnswer(3, 'join'));
    rerender({ v: ready(OTHER) });
    expect(asking(ready(OTHER), result.current.answers)).toMatchObject([{ row: 3, answer: null }]);
  });

  it('two rows with one email are two people once one is said to be the phone’s holder', () => {
    const v = ready(KHOURY);
    const again = { ...usable, row: 4, repeatOf: 3, person: MALIK };
    const answered = { 3: { answer: 'phone' as const, of: `${MALIK}:${KHOURY}` } };
    const rows = [...v.rows, again];
    expect(peopleOf({ ...v, rows }).map((r) => r.row)).toHaveLength(2);
    expect(peopleOf({ ...v, rows }, answered).map((r) => r.row)).toHaveLength(3);
  });

  // Rows of the two records, then one that joins them.
  const joining = (onJob: 'on_job' | null) => {
    const match = {
      email: { id: MALIK, name: 'Rana Malik', onJob: null },
      phone: { id: KHOURY, name: 'Rana Khoury', onJob },
      joinInto: MALIK,
    };
    return view({
      status: 'ready',
      rows: [
        { ...usable, row: 2, person: MALIK },
        { ...usable, row: 3, person: KHOURY, email: 'rana.khoury@example.com' },
        { ...usable, row: 4, person: MALIK, repeatOf: 2, match },
        { ...usable, row: 5, email: 'omar.haddad@example.com' },
      ],
    });
  };
  const join = { 4: { answer: 'join' as const, of: `${MALIK}:${KHOURY}` } };

  it('two rows whose people another row joins are one person', () => {
    expect(peopleOf(joining(null)).map((r) => r.row)).toHaveLength(3);
    expect(peopleOf(joining(null), join).map((r) => r.row)).toHaveLength(2);
  });

  it('a join with someone already on the job adds nobody, whichever row names them', () => {
    expect(peopleOf(joining('on_job'), join).map((r) => r.row)).toEqual([5]);
    expect(toChoices(joining('on_job'), join)).toMatchObject([{ choice: 'join', adds: false }]);
  });

  it.each([
    ['removed', 'on_job', 'on_job'],
    ['on_job', 'withdrawn', 'on_job'],
    ['removed', null, 'removed'],
    [null, 'withdrawn', 'withdrawn'],
    [null, null, null],
  ] as const)('email’s holder %s, phone’s holder %s: %s', (email, phone, state) => {
    const who = (onJob: typeof email | typeof phone) => ({ id: MALIK, name: null, onJob });
    expect(onJobIn({ email: who(email), phone: who(phone), joinInto: null })).toBe(state);
  });
});
