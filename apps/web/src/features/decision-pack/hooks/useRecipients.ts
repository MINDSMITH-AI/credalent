import { useState } from 'react';
import type { z } from 'zod';
import { RECIPIENTS_MAX, type ClientLinks, type ShareView } from '../domain/pack.ts';

type Row = ShareView['recipients'][number];
type Person = { name: string; email: string };

/**
 * Who a pack goes to (AIV-P1-218, AIV-P1-306): 1 to 10 rows, each a name and an email, the job's hiring owner offered
 * first. `valid` gives the people when every row passes `schema` and no address is listed twice; otherwise null, with the
 * rows' errors shown.
 */
export function useRecipients(hiringOwner: ClientLinks['hiringOwner'], schema: z.ZodType<Person>) {
  // A row's key stays with it when another row is removed, so focus and errors stay on the right person.
  const [nextKey, setNextKey] = useState(1);
  const initial = (): Row[] => [
    hiringOwner ? { key: 0, ...hiringOwner, owner: true } : { key: 0, name: '', email: '', owner: false },
  ];
  const [recipients, setRecipients] = useState<Row[]>(initial);
  const [errors, setErrors] = useState<ShareView['errors']>([]);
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
      setErrors((rows) => rows.filter((_, i) => i !== index));
    },
    errors,
    clearErrors: () => setErrors([]),
    reset: () => setRecipients(initial()),
    valid(): Person[] | null {
      const seen = new Set<string>();
      const rowErrors = recipients.map(({ name, email }) => {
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
      const ok = recipients.length > 0 && rowErrors.every((e) => Object.keys(e).length === 0);
      setErrors(ok ? [] : rowErrors);
      return ok ? recipients.map(({ name, email }) => ({ name, email })) : null;
    },
  };
}
