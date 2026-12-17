import { sql, type AnyColumn } from 'drizzle-orm';

/** `ids` as one uuid[] parameter: `inArray` sends one parameter each, and PostgreSQL takes 65,535 at most. */
export const uuidArray = (ids: readonly string[]) => sql`${`{${ids.join(',')}}`}::uuid[]`;

/** `column` is one of `ids`. */
export const anyOf = (column: AnyColumn, ids: readonly string[]) => sql`${column} = any(${uuidArray(ids)})`;
