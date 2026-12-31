import type { Tx } from '@credalent/db';
import type { Action, JobResource, WorkspaceContext } from '@credalent/workspaces';
import { z } from 'zod';
import { UNNAMED_APPLICANT, type Identifier, type IdentifierHolder } from '@credalent/candidates';
import { type CvCheck, IntakeError, SheetRowsChanged } from '../domain/application.ts';
import {
  isValidMapping,
  repeatsIn,
  MAX_SHEET_ROWS,
  proposeMapping,
  readRows,
  type RowChoice,
  type RowMatch,
  type SheetField,
  type SheetMapping,
  type SheetRow,
  type SheetStatus,
  type SheetUnreadable,
} from '../domain/sheet.ts';
import { addingTo, type ReceiveBatchInput } from './applications.ts';

/** A sheet import as stored (AIV-P1-103). `headers` and `rows` hold the sheet's values: never log them. */
export type SheetImport = {
  id: string;
  workspaceId: string;
  jobId: string;
  /** The clean `candidate_sheet` upload. */
  fileId: string;
  /** The member who uploaded it; only they see it, and its fetched CVs are filed as their uploads. */
  createdBy: string;
  createdAt: Date;
  status: SheetStatus;
  problem: SheetUnreadable | null;
  headers: string[] | null;
  mapping: SheetMapping | null;
  rows: SheetRow[] | null;
};

type Change = Pick<SheetImport, 'status'> & Partial<Pick<SheetImport, 'problem' | 'headers' | 'mapping' | 'rows'>>;

export type SheetStore = {
  insert(sheet: SheetImport): Promise<void>;
  find(workspaceId: string, id: string): Promise<SheetImport | null>;
  /** Applies `change` only while the status is still `from`, so a step runs once however often it is asked for. */
  move(workspaceId: string, id: string, from: SheetStatus, change: Change): Promise<boolean>;
};

export type SheetPorts = {
  sheetStoreFor(tx: Tx): SheetStore;
  /** Writes `SheetImportRequested.v1` to the outbox in `tx`: the worker reads the sheet or fetches its CVs. */
  publishSheetStep(tx: Tx, sheet: SheetImport): Promise<void>;
  authorize(ctx: WorkspaceContext, action: Action, resource?: JobResource): Promise<void>;
  jobResource(ctx: WorkspaceContext, jobId: string): Promise<JobResource | null>;
  /** Throws `JobClosedError` when the job is closed (the jobs contract's `assertJobOpen`, AIV-P1-478). */
  jobOpen(ctx: WorkspaceContext, jobId: string): Promise<void>;
  /** Intake's own `receiveBatch`: one confirmation, audited last. */
  receiveBatch(ctx: WorkspaceContext, input: ReceiveBatchInput): Promise<{ batchId: string }>;
  /** Every email, lower-cased, of the people with an application on the job, and whether they are still on it. */
  emailsOnJob(ctx: WorkspaceContext, jobId: string): Promise<Map<string, OnJob>>;
  /** The candidates contract's `holdersOf` (AIV-P1-789): who holds an email or a phone, as the caller may see them. */
  holdersOf(
    ctx: WorkspaceContext,
    identifiers: readonly Identifier[],
    job: JobResource,
    options?: { lock?: boolean },
  ): Promise<IdentifierHolder[]>;
  /** The candidates contract's `mergePeople`: authorised, and audited in the member's name. */
  mergePeople(ctx: WorkspaceContext, survivorId: string, mergedId: string, reason: string): Promise<unknown>;
  /** Intake's own check before adding (AIV-P1-214): the other jobs and client submissions of each email's person. */
  checkEmails(
    ctx: WorkspaceContext,
    jobId: string,
    emails: string[],
  ): Promise<Map<string, Pick<CvCheck, 'alsoIn' | 'submitted'>>>;
  isSyntheticWorkspace(ctx: WorkspaceContext): Promise<boolean>;
  newId(): string;
  now(): Date;
};

/** Someone with an application on the job: on it, or off it again. */
export type OnJob = 'on_job' | 'removed' | 'withdrawn';

/** What the worker step reads and fetches, wired by the worker from the files module. */
export type SheetWorkerPorts = {
  sheetStoreFor(tx: Tx): SheetStore;
  /** The sheet's cells, row by row, as text; `unreadable` when it is not a clean, readable CSV or Excel file. */
  readSheet(tx: Tx, workspaceId: string, fileId: string): Promise<string[][] | 'unreadable'>;
  /** The CV link fetched behind the SSRF guard and stored as `uploadedBy`'s pending `cv` file; null when it could not be. */
  fetchCv(workspaceId: string, uploadedBy: string, url: string): Promise<string | null>;
};

/** One row of the check before adding: a person (with what became of their CV link) or a row number and its problem. */
export type SheetRowView =
  | { row: number; problem: 'missing_name' | 'missing_email' | 'invalid_email' | OnJob }
  | {
      row: number;
      problem: null;
      name: string;
      email: string;
      cv: 'attached' | 'unreadable' | 'none';
      /** As the Add CVs check says it: the person's other jobs, and their latest submission to this job's client. */
      alsoIn: string[];
      submitted: CvCheck['submitted'];
      /** The earlier row of the same person (one email or phone, AIV-P1-782): added with it, never as one more person. */
      repeatOf: number | null;
      /** Its email and its phone are on two records: the recruiter says what happens (AIV-P1-789). */
      match: RowMatch | null;
    };

export type SheetImportView = {
  id: string;
  jobId: string;
  status: SheetStatus;
  problem: SheetUnreadable | null;
  headers: string[];
  /** The confirmed mapping, or until then the one Credalent proposes from the header row. */
  mapping: Record<SheetField, number | null>;
  rows: SheetRowView[];
};

const column = z.number().int().min(0);
const mappingSchema = z.strictObject({
  name: column,
  email: column,
  cvLink: column.nullable(),
  phone: column.nullable(),
});

// shortcut: CV links are fetched eight at a time in the worker's one transaction, so 1,000 links at the 10 s timeout
// take up to about 21 minutes, past the message lock's 5 minutes of renewal (a redelivery then waits on the inbox row
// and is skipped); queue one fetch per row if pilot sheets have hundreds of slow links.
const FETCHES_AT_ONCE = 8;

/** The audit note of a join confirmed on a sheet's row: never a name or a contact detail. */
const JOIN_REASON =
  'Confirmed while importing a spreadsheet: one row has the email of one record and the phone of the other';

type UsableRow = Extract<SheetRow, { problem: null }>;
const identifiersOf = (r: UsableRow): Identifier[] => [
  { type: 'email', value: r.email },
  ...(r.phone ? [{ type: 'phone' as const, value: r.phone }] : []),
];

const named = ({ personId, displayName }: IdentifierHolder) => ({
  id: personId,
  name: displayName === UNNAMED_APPLICANT ? null : displayName,
});

export function sheetImportUseCases(p: SheetPorts) {
  const adding = addingTo(p);

  /** The rows that match two people the caller may see, by row number. */
  async function matchesOf(
    ctx: WorkspaceContext,
    jobId: string,
    rows: readonly UsableRow[],
    lock = false,
  ): Promise<Map<number, RowMatch>> {
    // A row with no phone matches one person at most.
    const both = rows.filter((r) => r.phone);
    if (!both.length) return new Map();
    const job = await adding(ctx, jobId);
    const held = await p.holdersOf(ctx, both.flatMap(identifiersOf), job, { lock });
    const holder = new Map(held.map((h) => [`${h.type}:${h.value}`, h]));
    return new Map(
      both.flatMap((r): [number, RowMatch][] => {
        const [email, phone] = [holder.get(`email:${r.email}`), holder.get(`phone:${r.phone}`)];
        if (!email || !phone || email.personId === phone.personId) return [];
        // The record created first stays, as the duplicate prompt has it.
        const first =
          phone.createdAt < email.createdAt ||
          (+phone.createdAt === +email.createdAt && phone.personId < email.personId)
            ? phone
            : email;
        return [
          [
            r.row,
            {
              email: named(email),
              phone: named(phone),
              joinInto: email.elsewhere || phone.elsewhere ? null : first.personId,
            },
          ],
        ];
      }),
    );
  }

  /**
   * Applies the recruiter's choices about the rows that match two people, and says which rows are filed, each under whom.
   * SAFETY: every choice is checked against who holds the row's email and phone now, under a lock, never against what the
   * browser says: a row with no choice, or whose two people are others by now, refuses the whole add before anything is
   * written.
   * SAFETY: mutation check: took the ids as they came -> sheet-import.test.ts "changed after the check" failed
   */
  async function applyChoices(
    ctx: WorkspaceContext,
    jobId: string,
    rows: readonly UsableRow[],
    choices: readonly RowChoice[],
  ): Promise<{ row: UsableRow; among?: string }[]> {
    const matches = await matchesOf(ctx, jobId, rows, true);
    const chosen = new Map(choices.map((c) => [c.row, c]));
    const stands = (row: number, c: RowChoice | undefined) => {
      const now = matches.get(row);
      // A row skipped adds nobody, whoever it matches by now; any other answer is for a row that still asks.
      if (c?.choice === 'skip') return true;
      if (!now || !c) return !now && !c;
      if (c.emailPersonId !== now.email.id || c.phonePersonId !== now.phone.id) return false;
      return c.choice === 'join' ? now.joinInto !== null : [now.email.id, now.phone.id].includes(c.personId);
    };
    const changed = rows.filter((r) => !stands(r.row, chosen.get(r.row))).map((r) => r.row);
    if (changed.length) throw new SheetRowsChanged(changed);
    // Who each person joined here is part of now: two rows can ask to join the same people.
    const into = new Map<string, string>();
    const now = (id: string): string => (into.has(id) ? now(into.get(id) as string) : id);
    const filed: { row: UsableRow; among?: string }[] = [];
    for (const row of rows) {
      const [choice, match] = [chosen.get(row.row), matches.get(row.row)];
      if (choice?.choice === 'skip') continue;
      if (choice?.choice === 'join' && match?.joinInto) {
        const survivor = now(match.joinInto);
        const other = now(match.joinInto === match.email.id ? match.phone.id : match.email.id);
        if (survivor !== other) {
          await p.mergePeople(ctx, survivor, other, JOIN_REASON);
          into.set(other, survivor);
        }
      }
      filed.push({ row, ...(choice?.choice === 'apart' && { among: choice.personId }) });
    }
    // After every join, so a person kept apart is named as whoever they are part of now.
    return filed.map(({ row, among }) => ({ row, ...(among && { among: now(among) }) }));
  }

  /**
   * The member's own import, or `sheet_not_found`: another member's import reads as missing, and so does one on a job
   * a recruiter in a group no longer sees, so it never says who is on that job (ADR-029 point 11).
   */
  async function own(ctx: WorkspaceContext, id: string): Promise<SheetImport> {
    if (!ctx.reach) await p.authorize(ctx, 'candidate.create');
    const sheet = await p.sheetStoreFor(ctx.tx).find(ctx.workspaceId, id);
    if (sheet?.createdBy !== ctx.userId) throw new IntakeError('sheet_not_found');
    // SAFETY: mutation check: removed this job check -> group-people.test.ts "sheet import" failed (not sheet_not_found)
    if (ctx.reach && !(await p.jobResource(ctx, sheet.jobId))) throw new IntakeError('sheet_not_found');
    if (ctx.reach) await adding(ctx, sheet.jobId);
    return sheet;
  }

  return {
    /** The member's clean sheet upload, for the job: the worker reads its header row next. */
    async startSheetImport(ctx: WorkspaceContext, input: { jobId: string; fileId: string }) {
      await adding(ctx, input.jobId);
      await p.jobOpen(ctx, input.jobId);
      const sheet: SheetImport = {
        id: p.newId(),
        workspaceId: ctx.workspaceId,
        jobId: input.jobId,
        fileId: input.fileId,
        createdBy: ctx.userId,
        createdAt: p.now(),
        status: 'reading',
        problem: null,
        headers: null,
        mapping: null,
        rows: null,
      };
      await p.sheetStoreFor(ctx.tx).insert(sheet);
      await p.publishSheetStep(ctx.tx, sheet);
      return { sheetImportId: sheet.id };
    },

    async getSheetImport(ctx: WorkspaceContext, id: string): Promise<SheetImportView> {
      const sheet = await own(ctx, id);
      const headers = sheet.headers ?? [];
      const onJob = sheet.rows ? await p.emailsOnJob(ctx, sheet.jobId) : new Map<string, OnJob>();
      const rows = (sheet.rows ?? []).filter((r): r is UsableRow => r.problem === null && !onJob.has(r.email));
      const checks = rows.length
        ? await p.checkEmails(
            ctx,
            sheet.jobId,
            rows.map((r) => r.email),
          )
        : new Map();
      const repeats = repeatsIn(rows);
      const matches = await matchesOf(ctx, sheet.jobId, rows);
      return {
        id: sheet.id,
        jobId: sheet.jobId,
        status: sheet.status,
        problem: sheet.problem,
        headers,
        mapping: sheet.mapping ?? proposeMapping(headers),
        rows: (sheet.rows ?? []).map((r): SheetRowView => {
          const left = r.problem === null && onJob.get(r.email);
          if (left) return { row: r.row, problem: left };
          return r.problem === null
            ? {
                row: r.row,
                problem: null,
                name: r.name,
                email: r.email,
                cv: typeof r.cv === 'object' ? 'attached' : r.cv,
                alsoIn: checks.get(r.email)?.alsoIn ?? [],
                submitted: checks.get(r.email)?.submitted ?? null,
                repeatOf: repeats.get(r.row) ?? null,
                match: matches.get(r.row) ?? null,
              }
            : { row: r.row, problem: r.problem };
        }),
      };
    },

    /** The recruiter's mapping: the worker reads the rows under it and fetches their CV links. Nobody is added yet. */
    async confirmSheetMapping(ctx: WorkspaceContext, input: { sheetImportId: string; mapping: SheetMapping }) {
      const sheet = await own(ctx, input.sheetImportId);
      if (sheet.status !== 'mapping') throw new IntakeError('sheet_not_ready');
      const mapping = mappingSchema.safeParse(input.mapping);
      if (!mapping.success || !isValidMapping(mapping.data, sheet.headers?.length ?? 0))
        throw new IntakeError('invalid_mapping');
      const change = { status: 'fetching', mapping: mapping.data } as const;
      if (!(await p.sheetStoreFor(ctx.tx).move(ctx.workspaceId, sheet.id, 'mapping', change)))
        throw new IntakeError('sheet_not_ready');
      await p.publishSheetStep(ctx.tx, { ...sheet, ...change });
    },

    /**
     * "Add N people to this job": every row with a name and a valid email, not already on the job, becomes an application with source
     * `spreadsheet`, under one batch and its confirmation, audited last (AIV-P1-104). A row whose CV was fetched brings
     * it; the evidence pipeline waits for its scan as for an upload. Throws `sheet_not_ready` unless the check is
     * ready and has someone to add, `SheetRowsChanged` when a row that matches two people has no choice that still stands
     * (AIV-P1-789), and intake's `confirmation_required` without the tick; nothing is written then.
     */
    async addSheetImport(
      ctx: WorkspaceContext,
      input: {
        sheetImportId: string;
        rightToProcessConfirmed: true;
        wordingKey: string;
        /** One per row that matches two people (AIV-P1-789). */
        choices?: readonly RowChoice[] | undefined;
      },
    ) {
      const sheet = await own(ctx, input.sheetImportId);
      // SAFETY: someone already on the job is never added again, however the page was read (AIV-P1-172).
      const onJob = await p.emailsOnJob(ctx, sheet.jobId);
      const people = (sheet.rows ?? []).filter((r): r is UsableRow => r.problem === null && !onJob.has(r.email));
      if (sheet.status !== 'ready' || people.length === 0) throw new IntakeError('sheet_not_ready');
      // Moved first, so a second confirm (another tab) adds nobody twice; a refused batch rolls this back too. The rows
      // (names, emails, phones, links) are dropped with it: the applications now hold what was added (AGENTS.md 1.9).
      // shortcut: an import abandoned before this keeps its rows, and the CVs its links fetched stay in Blob tied to no
      // application; purge both after a retention period once the workspace data-deletion job exists.
      if (!(await p.sheetStoreFor(ctx.tx).move(ctx.workspaceId, sheet.id, 'ready', { status: 'added', rows: null })))
        throw new IntakeError('sheet_not_ready');
      // The recruiter's confirmation is one: without the tick nothing is joined either.
      if ((input.rightToProcessConfirmed as unknown) !== true) throw new IntakeError('confirmation_required');
      // Joins first, each audited `candidate.merged` in the member's name, then the batch, whose entry is the last write.
      const filed = await applyChoices(ctx, sheet.jobId, people, input.choices ?? []);
      if (filed.length === 0) throw new IntakeError('sheet_not_ready');
      const synthetic = await p.isSyntheticWorkspace(ctx);
      return p.receiveBatch(ctx, {
        jobId: sheet.jobId,
        rightToProcessConfirmed: input.rightToProcessConfirmed,
        wordingKey: input.wordingKey,
        arrivals: filed.map(({ row: r, among }) => ({
          person: { displayName: r.name, identifiers: identifiersOf(r), synthetic, ...(among && { among }) },
          source: 'spreadsheet' as const,
          fileIds: typeof r.cv === 'object' ? [r.cv.fileId] : [],
        })),
      });
    },
  };
}

/**
 * The worker's step for `SheetImportRequested.v1`, in the event's workspace transaction: `reading` stores the header
 * row; `fetching` reads the rows under the mapping and fetches each CV link. Any other status was already handled, so
 * a redelivery changes nothing. No sheet value is logged or thrown: an unreadable file is a status.
 */
export async function advanceSheetImport(p: SheetWorkerPorts, tx: Tx, workspaceId: string, id: string) {
  const store = p.sheetStoreFor(tx);
  const sheet = await store.find(workspaceId, id);
  if (sheet?.status !== 'reading' && sheet?.status !== 'fetching') return;
  const cells = await p.readSheet(tx, workspaceId, sheet.fileId);
  const problem: SheetUnreadable | null =
    cells === 'unreadable' || !cells[0]?.some((h) => h.trim())
      ? 'unreadable'
      : cells.length - 1 > MAX_SHEET_ROWS
        ? 'too_many_rows'
        : null;
  if (problem || cells === 'unreadable') {
    await store.move(workspaceId, id, sheet.status, { status: 'unreadable', problem: problem ?? 'unreadable' });
    return;
  }
  if (sheet.status === 'reading') {
    await store.move(workspaceId, id, 'reading', { status: 'mapping', headers: (cells[0] ?? []).map((h) => h.trim()) });
    return;
  }
  if (!sheet.mapping) throw new Error('a sheet import is fetching without a mapping');
  const { rows, links } = readRows(cells, sheet.mapping);
  const pending = [...links];
  const fetched = new Map<number, string | null>();
  await Promise.all(
    Array.from({ length: FETCHES_AT_ONCE }, async () => {
      for (let next = pending.shift(); next; next = pending.shift()) {
        const [row, url] = next;
        fetched.set(row, await p.fetchCv(workspaceId, sheet.createdBy, url));
      }
    }),
  );
  const withCvs = rows.map((r): SheetRow => {
    if (r.problem !== null || !fetched.has(r.row)) return r;
    const fileId = fetched.get(r.row);
    return { ...r, cv: fileId ? { fileId } : 'unreadable' };
  });
  await store.move(workspaceId, id, 'fetching', { status: 'ready', rows: withCvs });
}
