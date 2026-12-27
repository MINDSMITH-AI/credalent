// The business seed's only way in (AIV-P2-225). Every row it writes is marked as an example (`example`, or for a team
// member a paused row with an @example.com address); it never updates or deletes one.
import type { AuditContract } from '@credalent/audit';
import type { Tx } from '@credalent/db/client';
import { eq, sql } from 'drizzle-orm';
import type { MonthFields, VisitCount, VisitKey } from '../domain/business.ts';
import { businessMonth, operator, visitDay } from './schema.ts';

export type ExampleVisitDay = VisitKey & Pick<VisitCount, 'visits' | 'signUps'>;
export type ExampleMonth = MonthFields & { month: string; updatedBy: string; updatedAt: Date };
export type ExampleOperator = {
  email: string;
  userId: string;
  role: 'sales' | 'marketing' | 'support';
  /** Who the audit entry names. */
  actorId: string;
};

export function exampleOpsStore(tx: Tx, audit: Pick<AuditContract, 'recordPlatform'>) {
  return {
    /** The last day with example visits: the day a first run stopped its history at; null before any run. */
    async lastVisitDay(): Promise<string | null> {
      const [row] = await tx
        .select({ day: sql<string | null>`max(${visitDay.day})::text` })
        .from(visitDay)
        .where(eq(visitDay.example, true));
      return row?.day ?? null;
    },
    /** A real row has its own key and is left alone. */
    async visits(days: readonly ExampleVisitDay[]): Promise<void> {
      for (let from = 0; from < days.length; from += 500)
        await tx
          .insert(visitDay)
          .values(days.slice(from, from + 500).map((d) => ({ ...d, example: true })))
          .onConflictDoNothing();
    },
    /** A month that exists, an Owner's included, is left alone. */
    async months(months: readonly ExampleMonth[]): Promise<void> {
      await tx
        .insert(businessMonth)
        .values(months.map((m) => ({ ...m, example: true })))
        .onConflictDoNothing();
    },
    /**
     * A team member who can do nothing: always paused, so `roleOf` gives no role and no email is ever addressed to them.
     * An email or user already on the team is left alone.
     */
    async teamMember({ email, userId, role, actorId }: ExampleOperator): Promise<void> {
      if (!email.endsWith('@example.com') || !['sales', 'marketing', 'support'].includes(role))
        throw new Error('not an example team member');
      const [row] = await tx
        .insert(operator)
        // SAFETY: mutation check: paused: false -> "an example team member gains no access" failed
        .values({ email, userId, role, paused: true })
        .onConflictDoNothing()
        .returning({ id: operator.id });
      if (!row) return;
      await audit.recordPlatform(
        {
          actorId,
          action: 'operator.added',
          subject: { type: 'operator', id: row.id },
          after: { operatorRole: role, operatorPaused: true },
        },
        tx,
      );
    },
  };
}
