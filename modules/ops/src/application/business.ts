import type { NewPlatformEntry } from '@credalent/audit';
import { z } from 'zod';
import {
  BusinessError,
  MIN_REASON_LENGTH,
  monthFieldsSchema,
  monthSchema,
  type BusinessMonth,
  type MonthFields,
  type Source,
  type VisitCount,
  type VisitKey,
} from '../domain/business.ts';

export type BusinessStore = {
  months(): Promise<BusinessMonth[]>;
  saveMonth(month: string, fields: MonthFields, operatorId: string, now: Date): Promise<void>;
  visitsByMonth(): Promise<VisitCount[]>;
  /** Adds one to the day's count, in one statement. */
  count(key: VisitKey, what: 'visits' | 'signUps'): Promise<void>;
  companySources(): Promise<Record<string, Source>>;
  setCompanySource(workspaceId: string, source: Source): Promise<void>;
  decisionOn(): Promise<string | null>;
  setDecisionOn(day: string, operatorId: string): Promise<void>;
  /** The platform audit log, in this transaction (last statement before commit, AGENTS.md 3.6). */
  recordPlatform(entry: NewPlatformEntry): Promise<void>;
};
export type BusinessPorts = {
  inTransaction<T>(work: (store: BusinessStore) => Promise<T>): Promise<T>;
  now(): Date;
};

/** The operator's id comes from the session, never the form. */
export type SaveMonthInput = { operatorId: string; month: string; fields: MonthFields; reason: string };
export type SetDecisionInput = { operatorId: string; day: string; reason: string };

const reasonOf = (raw: string) => {
  const reason = raw.trim();
  if (reason.length < MIN_REASON_LENGTH) throw new BusinessError('reason_required');
  return reason;
};
/** The calendar month of `at` in Gulf time, which every figure is counted in. */
export const gulfMonth = (at: Date) => gulfDay(at).slice(0, 7);
export const gulfDay = (at: Date) =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Dubai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(at);

export function businessUseCases({ inTransaction, now }: BusinessPorts) {
  return {
    months: () => inTransaction((store) => store.months()),
    visitsByMonth: () => inTransaction((store) => store.visitsByMonth()),
    companySources: () => inTransaction((store) => store.companySources()),
    decisionOn: () => inTransaction((store) => store.decisionOn()),

    async saveMonth({ operatorId, month, fields, reason: raw }: SaveMonthInput): Promise<void> {
      const parsed = z.object({ month: monthSchema, fields: monthFieldsSchema }).safeParse({ month, fields });
      if (!parsed.success) throw new BusinessError('invalid');
      const reason = reasonOf(raw);
      const at = now();
      // Goals may be set ahead; costs and cash of a month that has not begun are not facts yet.
      if (month > gulfMonth(at) && (parsed.data.fields.costs || parsed.data.fields.bankMinor !== null))
        throw new BusinessError('month_ahead');
      await inTransaction(async (store) => {
        await store.saveMonth(month, parsed.data.fields, operatorId, at);
        // Which month changed, never the amounts: other roles read this log.
        await store.recordPlatform({
          actorId: operatorId,
          action: 'business.month_saved',
          note: reason,
          after: { month },
        });
      });
    },

    async setDecisionOn({ operatorId, day, reason: raw }: SetDecisionInput): Promise<void> {
      if (!z.iso.date().safeParse(day).success) throw new BusinessError('invalid');
      const reason = reasonOf(raw);
      await inTransaction(async (store) => {
        const before = await store.decisionOn();
        await store.setDecisionOn(day, operatorId);
        await store.recordPlatform({
          actorId: operatorId,
          action: 'business.decision_day_set',
          note: reason,
          before: { decisionOn: before },
          after: { decisionOn: day },
        });
      });
    },

    /** Counts one visit or sign-up on today's Gulf day. No person, address or cookie is given or kept. */
    count: (what: 'visits' | 'signUps', key: Omit<VisitKey, 'day'>) =>
      inTransaction((store) => store.count({ ...key, day: gulfDay(now()) }, what)),
    setCompanySource: (workspaceId: string, source: Source) =>
      inTransaction((store) => store.setCompanySource(workspaceId, source)),
  };
}
