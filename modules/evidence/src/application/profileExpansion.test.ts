import type { Tx } from '@credalent/db';
import { ForbiddenError, type WorkspaceContext } from '@credalent/workspaces';
import { describe, expect, it } from 'vitest';
import {
  listedProfileClaims,
  listedProfiles,
  listedProfileUseCases,
  type ProfileExpansion,
} from './profileExpansion.ts';

// AIV-P1-179: a GitHub profile a CV lists that could not be read is a claim on the profile. Synthetic cast only.
const W = '0190d4a2-0000-7000-8000-000000000001';
const MARIA = '0190d4a2-0000-7000-8000-0000000000a5';
const JOB = '0190d4a2-0000-7000-8000-0000000000c1';

const expansion = (status: ProfileExpansion['status'], login: string): ProfileExpansion => ({
  workspaceId: W,
  id: `id-${login}`,
  candidateId: MARIA,
  login,
  synthetic: true,
  status,
  queued: status === 'pending' ? null : 0,
  readerAppUnavailable: false,
});

describe('Feature: A GitHub profile listed on a CV stays visible when it cannot be read', () => {
  it('a not_expandable expansion is a listed-profile claim: its id and login only, with no strength or level', () => {
    expect(listedProfileClaims([expansion('not_expandable', 'maria-santos-credalent-example')])).toEqual([
      { id: 'id-maria-santos-credalent-example', login: 'maria-santos-credalent-example' },
    ]);
  });

  it('expanded and pending expansions are no claim', () => {
    expect(listedProfileClaims([expansion('expanded', 'a-credalent-example')])).toEqual([]);
    expect(listedProfileClaims([expansion('pending', 'b-credalent-example')])).toEqual([]);
  });

  // AIV-P1-256: the profile page also shows a profile not read yet, so a read that never ran is not silent.
  it('the profile page lists a pending expansion as "not read yet" and an unreadable one, never an expanded one', () => {
    expect(
      listedProfiles([
        expansion('pending', 'a-credalent-example'),
        expansion('not_expandable', 'b-credalent-example'),
        expansion('expanded', 'c-credalent-example'),
      ]),
    ).toEqual([
      { id: 'id-a-credalent-example', login: 'a-credalent-example', status: 'pending', readerAppUnavailable: false },
      {
        id: 'id-b-credalent-example',
        login: 'b-credalent-example',
        status: 'not_expandable',
        readerAppUnavailable: false,
      },
    ]);
  });

  // SAFETY: mutation check: removed the authorize call from listListedProfiles -> this test failed
  it("the read checks candidate.view on the candidate's job before reading any row", async () => {
    const calls: unknown[] = [];
    const resource = { jobId: JOB };
    const read = (refuse: boolean) =>
      listedProfileUseCases({
        authorize: async (_ctx, action, on) => {
          calls.push([action, on]);
          if (refuse) throw new ForbiddenError();
        },
        candidateJob: async () => resource,
        storeFor: () => ({ jobBound: async () => [] }) as never,
        readStoreFor: () => ({ listReaderAppUnavailable: async () => [] }) as never,
        linkStoreFor: () => ({}) as never,
        profileStoreFor: () =>
          ({
            listForCandidate: async () => (calls.push('read'), [expansion('not_expandable', 'c-credalent-example')]),
          }) as never,
      }).listListedProfiles({ workspaceId: W, tx: {} as Tx } as WorkspaceContext, MARIA, JOB);
    expect(await read(false)).toHaveLength(1);
    expect(calls).toEqual([['candidate.view', resource], 'read']);
    calls.length = 0;
    await expect(read(true)).rejects.toBeInstanceOf(ForbiddenError);
    expect(calls).toEqual([['candidate.view', resource]]);
  });

  // SAFETY: mutation check: removed the authorize call from listUnavailableRepositoryReads -> this test failed
  it('listUnavailableRepositoryReads checks candidate.view on the job before reading any row', async () => {
    const calls: unknown[] = [];
    const resource = { jobId: JOB };
    const read = (refuse: boolean) =>
      listedProfileUseCases({
        authorize: async (_ctx, action, on) => {
          calls.push([action, on]);
          if (refuse) throw new ForbiddenError();
        },
        candidateJob: async () => resource,
        storeFor: () => ({ jobBound: async () => [] }) as never,
        readStoreFor: () => ({ listReaderAppUnavailable: async () => (calls.push('read'), []) }) as never,
        linkStoreFor: () => ({}) as never,
        profileStoreFor: () => ({}) as never,
      }).listUnavailableRepositoryReads({ workspaceId: W, tx: {} as Tx } as WorkspaceContext, MARIA, JOB);
    await read(false);
    expect(calls).toEqual([['candidate.view', resource], 'read']);
    calls.length = 0;
    await expect(read(true)).rejects.toBeInstanceOf(ForbiddenError);
    expect(calls).toEqual([['candidate.view', resource]]);
  });

  // SAFETY: mutation check: removed the authorize call from listWorkLinks -> this test failed
  it('listWorkLinks checks candidate.view on the job before reading any row, and lists repositories then links', async () => {
    const calls: unknown[] = [];
    const resource = { jobId: JOB };
    const read = (refuse: boolean) =>
      listedProfileUseCases({
        authorize: async (_ctx, action, on) => {
          calls.push([action, on]);
          if (refuse) throw new ForbiddenError();
        },
        candidateJob: async () => resource,
        storeFor: () => ({ jobBound: async () => [] }) as never,
        readStoreFor: () =>
          ({
            listForCandidate: async () => (
              calls.push('repositories'),
              [{ sourceId: 's1', url: 'https://github.com/example-org/platform-sre', status: 'pending' }]
            ),
          }) as never,
        linkStoreFor: () => ({
          listForCandidate: async () => (
            calls.push('links'),
            [
              {
                sourceId: 's2',
                url: 'https://portfolio.credalent.example/maria',
                status: 'read' as const,
                via: null,
                failure: null,
              },
            ]
          ),
        }),
        profileStoreFor: () => ({}) as never,
      }).listWorkLinks({ workspaceId: W, tx: {} as Tx } as WorkspaceContext, MARIA, JOB);
    expect((await read(false)).map((r) => [r.kind, r.status])).toEqual([
      ['repository', 'pending'],
      ['link', 'read'],
    ]);
    expect(calls).toEqual([['candidate.view', resource], 'repositories', 'links']);
    calls.length = 0;
    await expect(read(true)).rejects.toBeInstanceOf(ForbiddenError);
    expect(calls).toEqual([['candidate.view', resource]]);
  });
});
