// What "Pilot, today" (A-BizPilot) shows, worked out from the book. Pure.
import { z } from 'zod';
import type { Book } from './book.ts';
import { daysBetween } from './months.ts';

export const PILOT_PAGE_SIZE = 10;
const paramsSchema = z.object({ page: z.coerce.number().int().min(1).catch(1) });

export function pilotView(book: Book, params: unknown = {}) {
  // The companies in the pilot are the workspaces active now; the ones using it most come first.
  const companies = book.companies
    .filter((company) => company.active)
    .map(({ id, name, jobs, members, activeDays }) => ({ id, name, jobs, members, activeDays }))
    .toSorted((a, b) => (b.activeDays ?? -1) - (a.activeDays ?? -1) || b.jobs - a.jobs || a.name.localeCompare(b.name));
  const pages = Math.max(1, Math.ceil(companies.length / PILOT_PAGE_SIZE));
  const page = Math.min(paramsSchema.parse(params).page, pages) - 1;
  return {
    pilot: book.pilot,
    decisionOn: book.decisionOn,
    /** Negative once the day has passed; null while no day is set. */
    daysLeft: book.decisionOn === null ? null : daysBetween(book.today, book.decisionOn),
    total: companies.length,
    rows: companies.slice(page * PILOT_PAGE_SIZE, (page + 1) * PILOT_PAGE_SIZE),
    /** From 0. */
    page,
    pages,
  };
}
export type PilotView = ReturnType<typeof pilotView>;
