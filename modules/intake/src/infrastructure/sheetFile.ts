// Reads an imported CSV or Excel file into text cells (AIV-P1-103), in the worker and, for a list of new people
// (AIV-P2-210), in the web app. SAFETY: always in a thread of its own (sheetWorker.ts) with a memory and a time limit: a
// hostile file ends that thread, never the process that asked, and only short text in a bounded table comes back.
import { Worker } from 'node:worker_threads';
import { limiter } from '@credalent/db/consumer';
import { inThread, THREAD_TIMEOUT_MS } from '@credalent/documents';
import { MAX_SHEET_ROWS } from '../domain/sheet.ts';

/** What one caller takes: `unpacked` is a workbook's XML in bytes, `rows` the most rows, header included. */
export type SheetLimits = { unpacked: number; rows: number; skipBlank?: true; timeoutMs?: number };
// 30 seconds: nobody waits on an import, and its container has a quarter of a CPU, shared with the CVs being read.
const IMPORT_LIMITS: SheetLimits = { unpacked: 20 * 1024 * 1024, rows: MAX_SHEET_ROWS + 1, timeoutMs: 30_000 };

/** Exported for the tests: starts the thread for one file. */
export const reader = (data: Buffer, contentType: string, limits: SheetLimits) =>
  new Worker(new URL('./sheetWorker.ts', import.meta.url), {
    workerData: { bytes: new Uint8Array(data), contentType, limits },
    // Half of the shared limit: the worker's container has 512 MB, and a sheet anyone maps needs far less.
    resourceLimits: { maxOldGenerationSizeMb: 96, maxYoungGenerationSizeMb: 16 },
  });

/** One file at a time in a process, so several at once cannot add up to more than it has. */
// shortcut: the line has no end and every workspace shares it, so an admin sending many slow files makes others wait;
// refuse once a few are waiting when that is ever seen.
const turn = limiter(1);

/**
 * The file as text cells, trimmed, blank rows at the end left out, one row more than `limits.rows` when there are too
 * many; or `unreadable`: broken, not a sheet, or too much for the thread. `start` and `timeoutMs` are for the tests.
 */
export async function readSheetCells(
  data: Buffer,
  contentType: string,
  limits: SheetLimits = IMPORT_LIMITS,
  start: typeof reader = reader,
  timeoutMs = limits.timeoutMs ?? THREAD_TIMEOUT_MS,
): Promise<string[][] | 'unreadable'> {
  try {
    return await turn(() => inThread<string[][]>(start(data, contentType, limits), timeoutMs));
  } catch {
    // Not a sheet, or the thread ran out of time or memory.
    return 'unreadable';
  }
}
