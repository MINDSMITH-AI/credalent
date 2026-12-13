import { useState } from 'react';
import type { z } from 'zod';
import { RECIPIENTS_MAX, type ClientLinks, type ShareView } from '../domain/pack.ts';

type Row = ShareView['recipients'][number];
type Person = { name: string; email: string };

/** Each row's fields to fix, as `schema` and "no address twice" read them. */
const rowErrors = (rows: readonly Person[], schema: z.ZodType<Person>): ShareView['errors'] => {
  const seen = new Set<string>();
  return rows.map(({ name, email }) => {
    const parsed = schema.safeParse({ name, email });
    const fields = new Set(parsed.success ? [] : parsed.error.issues.map((i) => i.path[0]));
    const key = email.trim().toLowerCase();
    const duplicate = !fields.has('email') && seen.has(key);
    seen.add(key);
    return {
      ...(fields.has('name') && { name: true as const }),
      ...(fields.has('email') ? { email: 'invalid' as const } : duplicate && { email: 'duplicate' as const }),
    };
  });
};

/**
 * Who a pack goes to (AIV-P1-218, AIV-P1-306): 1 to 10 rows, each a name and an email, the job's hiring owner offered
 * first. `valid` gives the people when every row passes `schema` and no address is listed twice; otherwise null, and the
 * rows' errors show from then on, re-checked as the person types, so each clears once fixed (AIV-P1-482).
 */
export function useRecipients(hiringOwner: ClientLinks['hiringOwner'], schema: z.ZodType<Person>) {
  // A row's key stays with it when another row is removed, so focus and errors stay on the right person.
  const [nextKey, setNextKey] = useState(1);
  const initial = (): Row[] => [
    hiringOwner ? { key: 0, ...hiringOwner, owner: true } : { key: 0, name: '', email: '', owner: false },
  ];
  const [recipients, setRecipients] = useState<Row[]>(initial);
  const [checked, setChecked] = useState(false);
  return {
    recipients,
    onRecipientChange(index: number, field: 'name' | 'email', value: string) {
      // An edited email is no longer the hiring owner's row.
      setRecipients((rows) =>
        rows.map((r, i) => (i === index ? { ...r, [field]: value, owner: field === 'email' ? false : r.owner } : r)),
      );
    },
    onAdd:
      recipients.length < RECIPIENTS_MAX
        ? () => {
            setRecipients((rows) => [...rows, { key: nextKey, name: '', email: '', owner: false }]);
            setNextKey(nextKey + 1);
          }
        : null,
    onRemove(index: number) {
      setRecipients((rows) => rows.filter((_, i) => i !== index));
    },
    errors: checked ? rowErrors(recipients, schema) : [],
    clearErrors: () => setChecked(false),
    reset: () => setRecipients(initial()),
    valid(): Person[] | null {
      const ok = recipients.length > 0 && rowErrors(recipients, schema).every((e) => Object.keys(e).length === 0);
      setChecked(!ok);
      return ok ? recipients.map(({ name, email }) => ({ name, email })) : null;
    },
  };
}
