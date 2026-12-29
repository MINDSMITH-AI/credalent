// The platform audit log page (AIV-P2-054, ADR-012 point 8). Pure: no React, no I/O (ADR-003).
import { parseFullDate } from '@credalent/i18n';
import { PLATFORM_ACTIONS, type PlatformEntry, type PlatformEntryQuery } from '@credalent/audit';
import { z } from 'zod';
import { PAGE_SIZE } from './masterData.ts';

// A missing, empty, repeated or malformed parameter is dropped, never an error: the page redirects to the valid rest.
const param = <T extends z.ZodType>(schema: T) => schema.optional().catch(undefined);

// A day as the form's field reads it ("8 December 2026", AIV-P1-353) or as the page's own links write it (ISO).
const day = param(
  z
    .string()
    .transform((text) => (/^\d{4}-\d{2}-\d{2}$/.test(text) ? text : parseFullDate(text)))
    .pipe(z.iso.date()),
);

/** What stands in the address for a refused day whose text is not repeated. */
export const BAD_DAY = 'invalid';
// Short, only characters a day is written with, and a digit: never an email, a name or other free text (AGENTS.md 1.2).
const DAY_LIKE = /^(?=.*\d)[0-9A-Za-z ,./-]{1,20}$/;

/**
 * From and To that are not a day: kept on their fields when they look like a mistyped one, else BAD_DAY. Nothing is
 * filtered or listed while either is set.
 */
export const badDays = (raw: Record<string, unknown>) => {
  const bad: { from?: string; to?: string } = {};
  for (const key of ['from', 'to'] as const) {
    const typed = raw[key];
    if (typeof typed === 'string' && typed !== '' && day.parse(typed) === undefined)
      bad[key] = DAY_LIKE.test(typed) ? typed : BAD_DAY;
  }
  return bad;
};

/**
 * The filters in the URL: an action key, opaque ids and UTC days only, never a name or email (AGENTS.md 1.2). `to` is
 * the last day shown (inclusive); `cursor` is the last entry of the previous page.
 */
export const auditParamsSchema = z.object({
  action: param(z.enum(PLATFORM_ACTIONS)),
  actor: param(z.uuid()),
  target: param(z.uuid()),
  from: day,
  to: day,
  cursor: param(z.uuid()),
});
export type AuditParams = z.infer<typeof auditParamsSchema>;

/** The set parameters as a query string, in a fixed order: the page's canonical URL. */
export const auditQuery = (params: AuditParams) =>
  new URLSearchParams(
    Object.entries(params).filter((entry): entry is [string, string] => entry[1] !== undefined),
  ).toString();

export const auditHref = (params: AuditParams) => {
  const query = auditQuery(params);
  return query ? `/ops/audit?${query}` : '/ops/audit';
};

const DAY = 86_400_000;

/** The contract's query: the days as UTC midnights, and the inclusive last day as the exclusive midnight after it. */
export const toEntryQuery = ({ action, actor, target, from, to, cursor }: AuditParams): PlatformEntryQuery => ({
  ...(action && { action }),
  ...(actor && { actorId: actor }),
  ...(target && { targetId: target }),
  ...(from && { from: new Date(`${from}T00:00:00Z`) }),
  ...(to && { to: new Date(Date.parse(`${to}T00:00:00Z`) + DAY) }),
  ...(cursor && { cursor }),
  pageSize: PAGE_SIZE,
});

/** An entry with its operator's display name, or null when the identity user has none (the id stays opaque). */
export type AuditRow = PlatformEntry & {
  operatorName: string | null;
  /** A billing entry while the pilot runs: its reason and values are not sent. */
  withheld?: boolean;
};

/** An operator for the filter: opaque id and display name. */
export type AuditOperator = { id: string; name: string };

export type AuditLogView = {
  /** The filter form (absent while loading or after an error), with the values the page was opened with. */
  filters?: { params: AuditParams; operators: AuditOperator[]; invalid?: ReturnType<typeof badDays> };
  table:
    | { status: 'loading' }
    | { status: 'error'; onRetry: () => void }
    | {
        status: 'ready';
        rows: AuditRow[];
        /** Whether a filter or a page cursor is set, for "No entries match these filters." */
        filtered: boolean;
        /** The next page's URL, or null on the last page. */
        nextHref: string | null;
      };
};
