import type { WorkspaceContext } from '@credalent/workspaces';
import { describe, expect, it, vi } from 'vitest';
import type { IdentifierType, Person } from '../domain/person.ts';
import { correctNameUseCase, peopleUseCases, type Ports } from './people.ts';

// Whom findOrCreatePerson files an arrival under (AIV-P1-789); synthetic cast (docs/00-product/personas.md).
const ctx = { userId: 'ap', workspaceId: 'w1', role: 'recruiter', tx: {} } as unknown as WorkspaceContext;
const person = (id: string, displayName: string): Person => ({
  id,
  workspaceId: 'w1',
  displayName,
  emails: [],
  phones: [],
  location: null,
  synthetic: true,
  mergedIntoId: null,
  createdAt: new Date('2026-11-20T09:00:00.000Z'),
});

/** The arrival "Karim Nasser" matching each listed person by `types`, earliest first; what it writes to whom. */
async function arrive(matches: [Person, IdentifierType[]][], among?: string) {
  const attachIdentifiers = vi.fn(async () => {});
  const appendContact = vi.fn(async () => {});
  // The store has nothing that joins two records, so an attempt to throws.
  const useCases = peopleUseCases({
    storeFor: () =>
      ({
        findPeople: async () => matches.map(([p, types]) => ({ person: p, types })),
        attachIdentifiers,
        appendContact,
        restoreOnArrival: async () => false,
      }) as never,
    authorize: async () => {},
  } as unknown as Ports);
  const found = await useCases.findOrCreatePerson(ctx, {
    displayName: 'Karim Nasser',
    identifiers: [
      { type: 'email', value: 'Karim.Nasser@example.com' },
      { type: 'phone', value: '+971 50 000 0002' },
    ],
    synthetic: true,
    ...(among && { among }),
  });
  return { found, attached: attachIdentifiers.mock.calls, contact: appendContact.mock.calls };
}

describe('findOrCreatePerson files an arrival that matches two people under one, and joins nobody (AIV-P1-789)', () => {
  const two: [Person, IdentifierType[]][] = [
    [person('a', 'Karim Nasser'), ['phone']],
    [person('b', 'Karim Nasser'), ['email']],
  ];

  it('under the holder of the surest detail, not the older record, with the other detail kept as contact only', async () => {
    const { found, attached, contact } = await arrive(two);
    expect(found).toEqual({ personId: 'b', created: false });
    expect(attached).toHaveLength(1);
    expect(contact).toEqual([['w1', 'b', { emails: ['karim.nasser@example.com'], phones: ['+971500000002'] }]]);
  });

  it('under the one a recruiter chose, copying nothing the other holds', async () => {
    const { found, contact } = await arrive(two, 'a');
    expect(found).toEqual({ personId: 'a', created: false });
    expect(contact).toEqual([]);
  });

  // SAFETY: mutation check: took `among` without looking for it in the matches -> this test failed
  it('never under someone the details do not match, whoever the choice names', async () => {
    expect((await arrive(two, 'z')).found).toEqual({ personId: 'b', created: false });
  });
});

// AIV-P1-165 §8: the order of a name correction; the database scenarios are in tests/integration (duplicates.test.ts).
const setup = (renamed = true) => {
  const calls: string[] = [];
  const correct = correctNameUseCase({
    storeFor: () =>
      ({
        rename: async (_w: string, _p: string, name: string) => (calls.push(`rename:${name}`), renamed),
      }) as never,
    authorize: async (_ctx, action) => void calls.push(`authorize:${action}`),
    audit: async (_ctx, personId, reason) => void calls.push(`audit:${personId}:${reason}`),
  });
  return { correct, calls };
};

describe('correctName', () => {
  it('authorises first, renames with the name tidied, and audits the reason last', async () => {
    const { correct, calls } = setup();
    await correct(ctx, 'p1', { name: '  Maria   Santos ', reason: ' Typo in read name ' });
    expect(calls).toEqual(['authorize:candidate.rename', 'rename:Maria Santos', 'audit:p1:Typo in read name']);
  });

  it('writes nothing, and audits nothing, without a name or a reason', async () => {
    const { correct, calls } = setup();
    await expect(correct(ctx, 'p1', { name: 'Maria Santos', reason: ' ' })).rejects.toMatchObject({
      code: 'name_reason',
    });
    await expect(correct(ctx, 'p1', { name: ' ', reason: 'Typo' })).rejects.toMatchObject({ code: 'display_name' });
    expect(calls).toEqual(['authorize:candidate.rename', 'authorize:candidate.rename']);
  });

  it('audits nothing for a person the workspace does not have', async () => {
    const { correct, calls } = setup(false);
    await expect(correct(ctx, 'p9', { name: 'Maria Santos', reason: 'Typo' })).rejects.toMatchObject({
      code: 'person_not_found',
    });
    expect(calls.some((call) => call.startsWith('audit'))).toBe(false);
  });
});

// AIV-P1-102: the check before adding looks a CV up without writing anything.
const find = (authorize: Ports['authorize']) => {
  const findPeople = vi.fn(async () => [{ person: person('a', 'Sneha Iyer'), types: ['cv_hash'] as IdentifierType[] }]);
  const attachIdentifiers = vi.fn();
  const useCases = peopleUseCases({
    storeFor: () => ({ findPeople, attachIdentifiers }) as never,
    authorize,
  } as unknown as Ports);
  return { useCases, findPeople, attachIdentifiers };
};
describe('findPerson', () => {
  const cv = { type: 'cv_hash' as const, value: 'A'.padStart(64, '0') };

  it('returns the person holding the normalised identifier and attaches nothing', async () => {
    const { useCases, findPeople, attachIdentifiers } = find(async () => {});
    expect((await useCases.findPerson(ctx, cv))?.id).toBe('a');
    expect(findPeople).toHaveBeenCalledWith('w1', [{ type: 'cv_hash', value: 'a'.padStart(64, '0') }]);
    expect(attachIdentifiers).not.toHaveBeenCalled();
  });

  // SAFETY: mutation check: removed authorize(ctx, 'candidate.create') from findPerson -> this test failed (resolved with the person)
  it('a refused member looks nobody up', async () => {
    const { useCases, findPeople } = find(async () => {
      throw new Error('forbidden');
    });
    await expect(useCases.findPerson(ctx, cv)).rejects.toThrow('forbidden');
    expect(findPeople).not.toHaveBeenCalled();
  });
});

/** `c`'s contact emails over the store's view: who holds which emails, and the merges not undone into each, oldest first. */
const people = (emails: Record<string, string[]>, mergesInto: Record<string, string[]>) =>
  peopleUseCases({
    storeFor: () =>
      ({
        getPeople: async (_w: string, ids: string[]) =>
          ids.flatMap((id) => (emails[id] ? [{ ...person(id, 'Arjun Menon'), emails: emails[id] }] : [])),
        activeMergesInto: async (_w: string, ids: string[]) =>
          ids.flatMap((survivorId) => (mergesInto[survivorId] ?? []).map((mergedId) => ({ survivorId, mergedId }))),
      }) as never,
    authorize: async () => {},
  } as unknown as Ports);

const contactEmails = (...stored: Parameters<typeof people>) => people(...stored).contactEmails(ctx, 'c');

describe('contactEmails (AIV-P1-296)', () => {
  it('contactEmailsOf gives each person their own list, from one read per link of the longest chain (AIV-P1-574)', async () => {
    const { contactEmailsOf } = people(
      { c: ['c@example.com'], b: ['b@example.com'], a: ['a@example.com'], e: [], f: ['f@example.com'] },
      { c: ['b'], b: ['a'], e: ['f'] },
    );
    expect(Object.fromEntries(await contactEmailsOf(ctx, ['c', 'e', 'nobody']))).toEqual({
      c: ['c@example.com', 'b@example.com', 'a@example.com'],
      e: ['f@example.com'],
      nobody: [],
    });
  });

  it('his own email first, then each merged record by merge order, through a chain, without repeats', async () => {
    // b merged into c, then d into c; a had been merged into b before b was merged into c.
    expect(
      await contactEmails(
        {
          c: ['arjun.menon@example.com'],
          b: ['arjun.m@example.com', 'arjun.menon@example.com'],
          a: ['a.menon@example.com'],
          d: ['arjun.d@example.com'],
        },
        { c: ['b', 'd'], b: ['a'] },
      ),
    ).toEqual(['arjun.menon@example.com', 'arjun.m@example.com', 'a.menon@example.com', 'arjun.d@example.com']);
  });

  it('a person with no email and nothing merged, or no such person, has none', async () => {
    expect(await contactEmails({ c: [] }, {})).toEqual([]);
    expect(await contactEmails({}, {})).toEqual([]);
  });
});
