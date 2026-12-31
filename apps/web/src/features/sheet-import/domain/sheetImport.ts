import type {
  RowChoice,
  SheetField,
  SheetImportView as IntakeView,
  SheetMapping,
  SheetStatus,
} from '@credalent/intake';
import { z } from 'zod';
import type { PossibleDuplicate } from '@/features/ranking/domain/duplicates.ts';

// Importing candidates from a CSV or Excel file (AIV-P1-103). The file is read on the worker, never in the browser;
// the page shows its header row, the proposed mapping and the check before adding, all from the server.

export type { SheetField, SheetMapping };

/** The import as the page shows it: `joins` has the merge preview of each row whose two people may be joined. */
export type SheetImportView = IntakeView & {
  joins?: Record<number, Pick<PossibleDuplicate, 'reasons' | 'survivor' | 'merged'>>;
};

/** The fields in the order the mapping step shows them; Name and Email are required. */
export const FIELDS = [
  { field: 'name', required: true },
  { field: 'email', required: true },
  { field: 'cvLink', required: false },
  { field: 'phone', required: false },
] as const satisfies readonly { field: SheetField; required: boolean }[];

/** While the worker reads the file or fetches its CV links, the page reloads every POLL_MS. */
export const POLL_MS = 1500;
export const isWaiting = (status: SheetStatus | undefined) => status === 'reading' || status === 'fetching';

const id = z.uuid();
const column = z.number().int().min(0);
const asShown = { row: z.number().int().min(2), emailPersonId: id, phonePersonId: id };

/** The server actions' inputs, validated again on the server (AGENTS.md 3.7). Never the workspace: the session's. */
export const startSheetImportSchema = z.strictObject({ jobId: id, fileId: id });
export const confirmMappingSchema = z.strictObject({
  sheetImportId: id,
  mapping: z.strictObject({ name: column, email: column, cvLink: column.nullable(), phone: column.nullable() }),
});
export const addSheetImportSchema = z.strictObject({
  sheetImportId: id,
  /** The recruiter's tick: responsible for the right to process these CVs for this job (AIV-P1-104). */
  rightToProcessConfirmed: z.literal(true),
  /** The choice for each row that matches two people (AIV-P1-789): row numbers and opaque ids, checked again by intake. */
  choices: z
    .array(
      z.discriminatedUnion('choice', [
        z.strictObject({ ...asShown, choice: z.literal('join') }),
        z.strictObject({ ...asShown, choice: z.literal('skip') }),
        z.strictObject({ ...asShown, choice: z.literal('apart'), personId: id }),
      ]),
    )
    // Intake's MAX_SHEET_ROWS: the browser reaches this file, so it takes only types from the module.
    .max(1000)
    .optional(),
});
export const sheetImportIdSchema = id;

/** A refusal the page explains; `failed` is anything else, with nothing changed. */
export type SheetActionError =
  'notAccepted' | 'jobNotFound' | 'invalidMapping' | 'notReady' | 'confirmationRequired' | 'rowsChanged' | 'failed';
export type SheetActionResult<T = object> =
  ({ ok: true } & T) | { ok: false; error: SheetActionError; /** With `rowsChanged`. */ rows?: readonly number[] };

/** The mapping the recruiter submits, once Name and Email have a column; null until then. */
export const completeMapping = (mapping: SheetImportView['mapping']): SheetMapping | null =>
  mapping.name === null || mapping.email === null
    ? null
    : { name: mapping.name, email: mapping.email, cvLink: mapping.cvLink, phone: mapping.phone };

type UsableRow = Extract<SheetImportView['rows'][number], { problem: null }>;

/** Every row the add files: a name and a valid email, not already on the job. */
export const usableRows = (view: SheetImportView) => view.rows.filter((r): r is UsableRow => r.problem === null);

/** The answers to a row that matches two people (AIV-P1-789); `email` and `phone` keep them apart, the row being that one. */
export const ANSWERS = ['join', 'email', 'phone', 'skip'] as const;
export type Answer = (typeof ANSWERS)[number];
/** Each answer with the two people it was given for: on a page read again with others, it no longer stands. */
export type Answers = Readonly<Record<number, { answer: Answer; of: string }>>;

type Match = NonNullable<UsableRow['match']>;
export const pairOf = ({ email, phone }: Match) => `${email.id}:${phone.id}`;

/** The rows that ask, each with the answer that stands. */
export const asking = (view: SheetImportView, answers: Answers) =>
  usableRows(view).flatMap((r) => {
    if (!r.match) return [];
    const given = answers[r.row];
    const answer = given?.of === pairOf(r.match) ? given.answer : null;
    return [{ row: r.row, match: r.match, answer }];
  });

/** The choices as the server takes them; it checks each against the records again. */
export const toChoices = (view: SheetImportView, answers: Answers): RowChoice[] =>
  asking(view, answers).flatMap(({ row, match, answer }): RowChoice[] => {
    const shown = { row, emailPersonId: match.email.id, phonePersonId: match.phone.id };
    if (answer === 'join' || answer === 'skip') return [{ ...shown, choice: answer }];
    return answer ? [{ ...shown, choice: 'apart', personId: match[answer].id }] : [];
  });

/** The rows that are filed, every usable one but those the recruiter skips, each with whom it is: the first row of the
 * person, or the phone's holder when the recruiter said so, whatever other row has its email. */
// shortcut: two rows whose people are joined by a third still count as two; count by record once a real sheet has that.
const filedRows = (view: SheetImportView, answers: Answers) => {
  const asked = new Map(asking(view, answers).map((r) => [r.row, r]));
  return usableRows(view).flatMap((r) => {
    const ask = asked.get(r.row);
    if (ask?.answer === 'skip') return [];
    return [{ ...r, person: ask?.answer === 'phone' ? ask.match.phone.id : (r.repeatOf ?? r.row) }];
  });
};

/** The people the filed rows are, each by one row: a repeated row is not one more person (AIV-P1-782). */
export const peopleOf = (view: SheetImportView, answers: Answers = {}) => [
  ...new Map(
    filedRows(view, answers)
      .toReversed()
      .map((r) => [r.person, r]),
  ).values(),
];

/** Rows the check left out because the person already has an application on this job (AIV-P1-172). */
export const onJobOf = (view: SheetImportView) => view.rows.filter((r) => r.problem === 'on_job').length;

/** What the add did: how many people, how many of them have a CV read next, and whether a CV link could not be read. */
export type Added = { count: number; read: number; unreadable: boolean };
export const addedOf = (view: SheetImportView, answers: Answers = {}): Added => {
  const rows = filedRows(view, answers);
  const people = peopleOf(view, answers);
  const hasCv = new Set(rows.filter((r) => r.cv === 'attached').map((r) => r.person));
  return {
    count: people.length,
    read: people.filter((p) => hasCv.has(p.person)).length,
    unreadable: rows.some((r) => r.cv === 'unreadable'),
  };
};

/** The success line's key: every CV read next, some, none of their links could be read, or the file had no link. */
export const addedKey = ({ count, read, unreadable }: Added) =>
  read === count ? 'added' : read > 0 ? 'addedSome' : unreadable ? 'addedNone' : 'addedNoCv';
