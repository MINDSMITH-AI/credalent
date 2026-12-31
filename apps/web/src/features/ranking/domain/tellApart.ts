import { nameKey } from '@credalent/candidates';
import type { Apart } from './ranking.ts';

// Apart from ranking.ts, which the browser loads: names are compared on the server, by the candidates module's own rule.

/**
 * For every person whose name another one of `people` has (as names are compared for duplicates), what tells them apart.
 * `email` is given only for a viewer who may read contact details; one two of them share tells nothing.
 */
export function tellApart(
  people: readonly { personId: string; name: string | null; email?: string | undefined; addedAt: Date }[],
): Map<string, Apart> {
  const byName = Map.groupBy(new Map(people.map((p) => [p.personId, p])).values(), (p) => nameKey(p.name ?? ''));
  byName.delete('');
  return new Map(
    [...byName.values()].flatMap((same) =>
      same.length < 2
        ? []
        : same.map(({ personId, email, addedAt }) => [
            personId,
            email && same.filter((p) => p.email === email).length === 1 ? { email } : { addedAt },
          ]),
    ),
  );
}
