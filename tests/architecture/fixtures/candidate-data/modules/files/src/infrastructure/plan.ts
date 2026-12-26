import { sql } from 'drizzle-orm';

export const plan = sql`select plan from "billing"."subscription"`;
