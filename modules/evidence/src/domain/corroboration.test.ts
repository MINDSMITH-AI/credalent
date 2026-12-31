import { describe, expect, it } from 'vitest';
import {
  corroboratedItems,
  isIndependent,
  pairKey,
  comparablePairs,
  heldBack,
  openContradictions,
  shownAs,
  type Comparison,
  type OriginSource,
  type RuleLink,
} from './corroboration.ts';

// AIV-P1-029, synthetic cast only (docs/00-product/personas.md).
const DISTRIBUTED = 'distributed-systems';
const LOGINS = ['arjun-menon-example'];

const source = (id: string, over: Partial<OriginSource> = {}): OriginSource => ({
  id,
  kind: 'document',
  sharedHistory: false,
  loginProven: true,
  via: null,
  owner: null,
  pullRequests: [],
  ...over,
});
const SOURCES: Record<string, OriginSource> = {
  'candidate write-up': source('write-up'),
  'CV line': source('cv', { kind: 'cv' }),
  'personal blog post': source('blog', { kind: 'portal_submission' }),
  'reference call': source('reference', { kind: 'reference_call' }),
  'commit history': source('commits', { kind: 'repository', sharedHistory: true }),
  'pull request merged by another maintainer': source('pr-other', {
    kind: 'repository',
    pullRequests: [{ repository: 'queue-org/queue', mergedBy: 'maintainer-b', selfMerged: false }],
  }),
  'self-merged pull request': source('pr-self', {
    kind: 'repository',
    pullRequests: [{ repository: 'queue-org/queue', mergedBy: 'arjun-menon-example', selfMerged: true }],
  }),
  "pull request into the candidate's own repository": source('pr-own', {
    kind: 'repository',
    pullRequests: [{ repository: 'arjun-menon-example/queue', mergedBy: 'maintainer-b', selfMerged: false }],
  }),
};

const link = (sourceId: string, provenance: RuleLink['provenance'] = 'submitted'): RuleLink => ({
  competencyId: DISTRIBUTED,
  sourceId,
  provenance,
  excerpt: sourceId,
  level: 3,
});
const confirmation = (sourceId: string, excerpt = sourceId) => ({
  sourceId: 'reference',
  origin: 'nominated' as const,
  claims: [{ answer: 'confirmed' as const, sourceId, excerpt, competencies: [DISTRIBUTED] }],
});
const evaluate = (sources: OriginSource[], originGroups: string[][] = []) =>
  corroboratedItems({ links: sources.map((s) => link(s.id)), sources, originGroups, logins: LOGINS }).size
    ? 'Independently corroborated'
    : 'Candidate-submitted';

/** The recruiter's provenance copy for the competency's links (AIV-P1-183). */
const shown = (sources: OriginSource[], logins: readonly string[] = []) =>
  corroboratedItems({ links: sources.map((s) => link(s.id)), sources, originGroups: [], logins }).size
    ? 'Confirmed by a second source'
    : 'Sent by the candidate';

const excerptLink = (sourceId: string, excerpt: string, competencyId = DISTRIBUTED) => ({
  ...link(sourceId),
  competencyId,
  excerpt,
});
const contradiction = (over: Partial<Comparison>): Comparison => ({
  id: 'c1',
  workspaceId: 'w',
  candidateId: 'c',
  jobId: 'j',
  mappingId: 'm',
  competencyId: DISTRIBUTED,
  itemId: 'i1',
  otherItemId: 'i2',
  outcome: 'contradiction',
  method: 'numeric_precheck',
  resolvedBy: null,
  resolvedAt: null,
  resolutionNote: null,
  resolutionLimit: null,
  resolutionStandingSourceId: null,
  createdAt: new Date('2026-11-20T09:00:00Z'),
  ...over,
});

// SAFETY: mutation check: accepted a typed login as independent -> 'only a proven login makes another owner’s repository independent' failed.
it('only a proven login makes another owner’s repository independent', () => {
  const other = source('other', { kind: 'repository', sharedHistory: true, owner: 'queue-org-credalent-example' });
  expect(isIndependent({ ...other, loginProven: false }, LOGINS)).toBe(false);
  expect(isIndependent(other, LOGINS)).toBe(true);
});

// SAFETY: mutation check: `isIndependent` returned true for any measured history -> this test failed
it('AIV-P1-790: a repository another account owns confirms nothing while every commit in it is the candidate’s', () => {
  const other = source('other', { kind: 'repository', owner: 'queue-org-credalent-example' });
  expect(isIndependent({ ...other, sharedHistory: false }, LOGINS)).toBe(false);
  expect(isIndependent({ ...other, sharedHistory: true }, LOGINS)).toBe(true);
});

describe('corroboratedItems', () => {
  // SAFETY: mutation check: confirmed every link of the group with no bound (Infinity) -> this test failed
  it('AIV-P1-790: a link is confirmed at most at the level an independent origin shows', () => {
    const sources = [SOURCES['candidate write-up'], SOURCES['commit history']].flatMap((s) => (s ? [s] : []));
    const writeUp = { ...link('write-up'), level: 4 };
    const commits = [
      { ...link('commits'), level: 1 },
      { ...link('commits'), level: 2 },
    ];
    const confirmed = corroboratedItems({ links: [writeUp, ...commits], sources, originGroups: [], logins: LOGINS });
    expect(confirmed.get(writeUp)).toBe(2);
    expect(commits.map((l) => confirmed.get(l))).toEqual([Infinity, Infinity]);
    // The one item a nominated reference confirms is confirmed as it stands.
    const byReference = corroboratedItems({
      references: [confirmation('write-up')],
      links: [writeUp, ...commits],
      sources: [...sources, source('reference', { kind: 'reference_call' })],
      originGroups: [],
      logins: LOGINS,
    });
    expect(byReference.get(writeUp)).toBe(Infinity);
  });

  // SAFETY: mutation check: let two candidate-authored origins corroborate (dropped the independent-origin condition) -> "CV line + personal blog post" row failed
  it.each([
    ['candidate write-up', 'reference call', 'Candidate-submitted'],
    ['candidate write-up', 'commit history', 'Independently corroborated'],
    ['candidate write-up', 'pull request merged by another maintainer', 'Independently corroborated'],
    ['candidate write-up', 'self-merged pull request', 'Candidate-submitted'],
    ['candidate write-up', "pull request into the candidate's own repository", 'Candidate-submitted'],
    ['CV line', 'personal blog post', 'Candidate-submitted'],
    ['reference call', 'commit history', 'Candidate-submitted'],
  ])('a "%s" and a "%s" source: %s', (first, second, provenance) => {
    expect(evaluate([SOURCES[first] as OriginSource, SOURCES[second] as OriginSource])).toBe(provenance);
  });

  // SAFETY: mutation check: let self-merged PRs corroborate (dropped `!pr.selfMerged` and the merger-login check) -> merged-PR rule test failed
  // SAFETY: mutation check (re-run for AIV-P1-192, 17 Dec 2026): dropped `!pr.selfMerged` and the merger-login check -> 5 tests here failed
  it.each([
    ['maintainer-b', 'queue-org', 'Independently corroborated'],
    ['arjun-menon-example', 'queue-org', 'Candidate-submitted'],
    ['maintainer-b', 'arjun-menon-example', 'Candidate-submitted'],
    ['arjun-menon-example', 'arjun-menon-example', 'Candidate-submitted'],
    // GitHub no longer names the merger: nobody can be shown to have judged the work.
    [null, 'queue-org', 'Candidate-submitted'],
  ])('merged-PR rule: a pull request merged by %s into a repository owned by %s is %s', (merger, owner, provenance) => {
    const pr = source('pr', {
      kind: 'repository',
      pullRequests: [
        {
          repository: `${owner}/queue`,
          mergedBy: merger,
          // As the repository read records it: merged by the login the candidate supplied.
          selfMerged: merger === 'arjun-menon-example',
        },
      ],
    });
    expect(evaluate([source('write-up'), pr])).toBe(provenance);
  });

  describe("the candidate's own repositories never corroborate each other (AIV-P1-183)", () => {
    const HESSA = ['hessa-credalent-example'];
    const read = (id: string, over: Partial<OriginSource>) =>
      source(id, { kind: 'repository', sharedHistory: true, ...over });

    // SAFETY: mutation check: removed the `via === 'cv_profile'` clause from isIndependent -> this test failed
    it('two repositories reached through the CV\'s GitHub profile are "Sent by the candidate"', () => {
      const rag = read('rag-notebook', { via: 'cv_profile', owner: 'maria-credalent-example' });
      const qa = read('qa-suite', { via: 'cv_profile', owner: 'maria-credalent-example' });
      expect(shown([rag, qa])).toBe('Sent by the candidate');
      expect(isIndependent(rag, [])).toBe(false);
    });

    // SAFETY: mutation check: removed the owner-in-logins clause from isIndependent -> this test failed
    it('two repositories under the login she supplied are "Sent by the candidate"', () => {
      const e2e = read('checkout-e2e', { owner: 'hessa-credalent-example' });
      const load = read('load-suite', { owner: 'hessa-credalent-example' });
      expect(shown([e2e, load], HESSA)).toBe('Sent by the candidate');
      expect(isIndependent(e2e, HESSA)).toBe(false);
    });

    it.each([
      [
        'an upstream repository whose every merged pull request another maintainer merged',
        source('upstream', {
          kind: 'repository',
          pullRequests: [{ repository: 'queue-org/queue', mergedBy: 'maintainer-b', selfMerged: false }],
        }),
      ],
    ])('a "cv_profile" repository and %s still read "Confirmed by a second source"', (_other, other) => {
      const profile = read('rag-notebook', { via: 'cv_profile', owner: 'hessa-credalent-example' });
      expect(shown([profile, other], HESSA)).toBe('Confirmed by a second source');
    });

    it('an upstream repository where one of her pull requests was merged by her own login is not independent', () => {
      const upstream = source('upstream', {
        kind: 'repository',
        pullRequests: [
          { repository: 'queue-org/queue', mergedBy: 'maintainer-b', selfMerged: false },
          { repository: 'queue-org/queue', mergedBy: 'hessa-credalent-example', selfMerged: false },
        ],
      });
      expect(isIndependent(upstream, HESSA)).toBe(false);
    });

    it("a repository someone else owns, linked directly, keeps today's rule", () => {
      expect(isIndependent(read('saga', { owner: 'orbit-credalent-example' }), HESSA)).toBe(true);
    });
  });

  it('a self-merge is caught by the login even when the read did not flag it, case-insensitively', () => {
    const pr = source('pr', {
      kind: 'repository',
      pullRequests: [{ repository: 'queue-org/queue', mergedBy: 'Arjun-Menon-Example', selfMerged: false }],
    });
    expect(isIndependent(pr, LOGINS)).toBe(false);
  });

  it('an upstream repository where the candidate self-merged once is not independent for any of its pull requests', () => {
    const pr = source('pr', {
      kind: 'repository',
      pullRequests: [
        { repository: 'queue-org/queue', mergedBy: 'maintainer-b', selfMerged: false },
        { repository: 'queue-org/queue', mergedBy: 'arjun-menon-example', selfMerged: true },
      ],
    });
    expect(isIndependent(pr, LOGINS)).toBe(false);
  });

  // SAFETY: mutation check: let near-duplicate sources corroborate (counted origins by source id, ignoring originGroups) -> duplicate-source guard test failed
  it('duplicate-source guard: a near-duplicate pair under different kinds and titles is one origin and stays Candidate-submitted', () => {
    // Sara's write-up as a document, and the same text, lightly edited, as a portal submission; AIV-P1-071 groups them.
    // The reference call notes were copied from it too, so even the reference is the same origin.
    const document = source('doc');
    const portal = source('portal', { kind: 'portal_submission' });
    const copiedReference = source('reference', { kind: 'reference_call' });
    // The assertion that bites: a copied reference would corroborate if grouping were ignored.
    const decide = (originGroups: string[][]) =>
      corroboratedItems({
        links: [link('doc')],
        sources: [document, copiedReference],
        originGroups,
        logins: [],
        references: [confirmation('doc')],
      }).size;
    expect(decide([['doc', 'reference']])).toBe(0);
    expect(decide([['doc'], ['reference']])).toBe(1);
    expect(evaluate([document, portal], [['doc', 'portal']])).toBe('Candidate-submitted');
  });

  it('a single independent source, claims and other competencies do not corroborate', () => {
    expect(evaluate([source('reference', { kind: 'reference_call' })])).toBe('Candidate-submitted');
    const sources = [source('write-up'), source('reference', { kind: 'reference_call' })];
    const asClaim = corroboratedItems({
      links: [link('write-up', 'claim'), link('reference')],
      sources,
      originGroups: [],
      logins: LOGINS,
    });
    expect(asClaim.size).toBe(0);
    const split = corroboratedItems({
      links: [link('write-up'), { ...link('reference'), competencyId: 'other' }],
      sources,
      originGroups: [],
      logins: LOGINS,
    });
    expect(split.size).toBe(0);
  });

  // SAFETY: mutation check: ignored `withheld` in corroboratedItems -> this test failed
  it('a source in an open contradiction vouches for nothing', () => {
    const sources = [source('write-up'), source('write-up-2'), source('reference', { kind: 'reference_call' })];
    const links = [link('write-up'), link('write-up-2'), link('reference')];
    expect(
      corroboratedItems({ references: [confirmation('write-up')], links, sources, originGroups: [], logins: LOGINS })
        .size,
    ).toBe(1);
    const withheld = new Set(['write-up', 'reference']);
    expect(
      corroboratedItems({
        references: [confirmation('write-up')],
        links,
        sources,
        originGroups: [],
        logins: LOGINS,
        withheld,
      }).size,
    ).toBe(0);
  });

  // SAFETY: mutation check: a confirmation corroborated every item on the competency -> 'confirmed from nominated' failed
  // SAFETY: mutation check: let 'could_not_say' corroborate -> 'could_not_say from nominated' failed
  // SAFETY: mutation check: dropped `ref.origin !== 'nominated'` -> 'confirmed from back_channel' failed
  it.each([
    ['confirmed', 'nominated', 1],
    ['could_not_say', 'nominated', 0],
    ['did_not_confirm', 'nominated', 0],
    ['confirmed', 'back_channel', 0],
  ] as const)('only the confirmed item counts: %s from %s', (answer, origin, count) => {
    const target = excerptLink('doc', 'cut inference cost by 40%');
    const ref = confirmation('doc', target.excerpt);
    const links = [target, excerptLink('doc', 'moved scoring to spot'), excerptLink('other', target.excerpt)];
    const result = corroboratedItems({
      links,
      sources: [source('doc'), source('other')],
      originGroups: [],
      logins: [],
      references: [{ ...ref, origin, claims: ref.claims.map((c) => ({ ...c, answer })) }],
    });
    expect([...result.keys()]).toEqual(count ? [target] : []);
  });
  it('a confirmed CV line and an ambiguous repeated quote stay unverified', () => {
    const cv = link('cv', 'claim');
    const doc = link('doc');
    expect(
      corroboratedItems({
        links: [cv, doc, { ...doc }],
        sources: [source('cv', { kind: 'cv' }), source('doc')],
        originGroups: [],
        logins: [],
        references: [confirmation('cv'), confirmation('doc')],
      }).size,
    ).toBe(0);
  });

  it('an unread repository and an interview note are not independent', () => {
    expect(isIndependent(source('repo', { kind: 'repository' }), LOGINS)).toBe(false);
    expect(isIndependent(source('note', { kind: 'interview_note' }), LOGINS)).toBe(false);
  });

  // SAFETY: mutation check: counted interview_note links as an origin (dropped `!notes.has(l.sourceId)`) -> this test
  // failed (the reference call was corroborated on the interviewer's summary)
  it("an interview note is no second origin: a reference call beside the interviewer's summary stays Candidate-submitted", () => {
    expect(
      evaluate([source('note', { kind: 'interview_note' }), source('reference', { kind: 'reference_call' })]),
    ).toBe('Candidate-submitted');
  });
});

describe('comparablePairs', () => {
  it('flags a scoped number that differs, records a match as agreement, leaves worded numbers to the AI comparison', () => {
    const links = [
      excerptLink('write-up', 'led a team of 12 engineers'),
      excerptLink('reference', 'managed 5 engineers'),
      excerptLink('scorecard', 'ran a 12-person team'),
      excerptLink('blog', 'about 9,000 merchants use the assistant'),
      excerptLink('call', 'a few hundred merchants'),
    ];
    expect(comparablePairs(links, [])).toEqual([
      { a: 0, b: 1, outcome: 'contradiction' },
      { a: 0, b: 2, outcome: 'agreement' },
      { a: 1, b: 2, outcome: 'contradiction' },
      { a: 3, b: 4, outcome: 'not_settled' },
    ]);
  });

  it('never compares one origin with itself or across competencies', () => {
    const links = [
      excerptLink('doc', 'led a team of 12 engineers'),
      excerptLink('portal', 'led a team of 5 engineers'),
      excerptLink('reference', 'managed 5 engineers', 'other'),
    ];
    expect(comparablePairs(links, [['doc', 'portal']])).toEqual([]);
  });
});

const resolvedWith = (standing: string | null) =>
  contradiction({
    resolvedBy: 'u',
    resolvedAt: new Date('2026-11-21T09:00:00Z'),
    resolutionNote: 'The repository shows the work',
    resolutionLimit: 'The CV overstated the scale.',
    resolutionStandingSourceId: standing,
  });

describe('shownAs and pairKey', () => {
  const item = { id: 'i1', sourceId: 's1', provenance: 'corroborated' as const, limit: 'Own limit.' };
  // SAFETY: mutation check: returned the item's own provenance for an open contradiction -> this test failed
  it('an open contradiction shows "Contradictory"; a resolved one shows its own provenance and the resolution limit', () => {
    expect(shownAs(item, [contradiction({})])).toEqual({ provenance: 'contradictory', limit: 'Own limit.' });
    const resolved = contradiction({
      resolvedBy: 'u',
      resolvedAt: new Date('2026-11-21T09:00:00Z'),
      resolutionNote: 'Reference confirmed scale only roughly',
      resolutionLimit: 'The reference confirmed the scale only roughly.',
    });
    expect(shownAs(item, [resolved])).toEqual({
      provenance: 'corroborated',
      limit: 'The reference confirmed the scale only roughly.',
    });
    expect(shownAs(item, [contradiction({ outcome: 'agreement' })])).toEqual({
      provenance: 'corroborated',
      limit: 'Own limit.',
    });
  });

  // SAFETY: mutation check: ignored the standing source in shownAs -> this test failed
  it('Scenario: Resolving a contradiction is a recorded decision: the source set aside stays "Contradictory" (AIV-P2-063)', () => {
    const limit = 'The CV overstated the scale.';
    expect(shownAs(item, [resolvedWith('s1')])).toEqual({ provenance: 'corroborated', limit });
    expect(shownAs(item, [resolvedWith('s2')])).toEqual({ provenance: 'contradictory', limit });
    expect(shownAs(item, [resolvedWith(null)])).toEqual({ provenance: 'corroborated', limit });
  });

  // SAFETY: mutation check: let an open contradiction with an answer to a request withhold the CV claim (dropped the
  // `withSubmission` condition in shownAs) -> this test failed
  it('Scenario: A submission that disagrees with the CV is a contradiction to check, and takes nothing away (AIV-P1-275)', () => {
    const cvClaim = { id: 'i1', sourceId: 'cv', provenance: 'claim' as const, limit: 'A claim.' };
    const answer = { id: 'i2', sourceId: 'portal', provenance: 'claim' as const, limit: 'Her own account.' };
    const open = { ...contradiction({}), withSubmission: true };
    // Both still count as they did: the CV claim widens "up to", the answer is a claim that counts zero.
    expect(shownAs(cvClaim, [open])).toEqual({ provenance: 'claim', limit: 'A claim.' });
    expect(shownAs(answer, [open])).toEqual({ provenance: 'claim', limit: 'Her own account.' });
    // Backed work she had is not withheld by what she sent either.
    expect(shownAs(item, [open])).toEqual({ provenance: 'corroborated', limit: 'Own limit.' });
    expect(openContradictions('i1', [open]).map((c) => c.id)).toEqual(['c1']);
    // Once a person resolves it against the CV, the CV line counts nowhere, as any resolution decides.
    const resolved = { ...resolvedWith('portal'), withSubmission: true };
    expect(shownAs(cvClaim, [resolved]).provenance).toBe('contradictory');
    expect(openContradictions('i1', [resolved])).toEqual([]);
    // Between two sources she did not send in answer to a request, an open contradiction still withholds both.
    expect(shownAs(cvClaim, [{ ...contradiction({}), withSubmission: false }]).provenance).toBe('contradictory');
  });

  // SAFETY: mutation check: held back both sources of a contradiction with an answer (heldBack returned sourceIds) ->
  // this test failed
  it('a contradiction with an answer to a request holds back only the answer from corroborating (AIV-P1-275)', () => {
    const answers = new Set(['portal']);
    // Her reference call keeps corroborating her repository though her answer disagrees with it.
    expect(heldBack(['reference', 'portal'], answers)).toEqual(['portal']);
    expect(heldBack(['reference', 'repository'], answers)).toEqual(['reference', 'repository']);
  });

  it('pairs two excerpts the same way in either order', () => {
    const a = { sourceId: 's1', excerpt: 'led a team of 12 engineers' };
    const b = { sourceId: 's2', excerpt: 'managed 5 engineers' };
    expect(pairKey(a, b)).toBe(pairKey(b, a));
    expect(pairKey(a, b)).not.toBe(pairKey(a, { ...b, excerpt: 'managed 6 engineers' }));
  });
});
