import { describe, expect, it } from 'vitest';
import type { CodeFinding, CodeReading } from '../domain/codeReading.ts';
import { creditedCode } from './codeReading.ts';
import type { RepositoryRead } from './repositoryRead.ts';

// AIV-P2-103: which lines a candidate may be asked to explain. Synthetic values only.
const lines = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => `line ${from + i}`).join('\n');
const finding = (over: Partial<CodeFinding> = {}): CodeFinding => ({
  anchorLevel: 3,
  observation: 'Compares each answer with the expected one.',
  path: 'eval/grader.py',
  startLine: 40,
  endLine: 92,
  excerpt: lines(40, 92),
  ...over,
});
const reading = (over: Partial<CodeReading> = {}) =>
  ({
    status: 'read',
    itemId: 'item-1',
    competencyId: 'retrieval',
    sourceId: 'eval-harness',
    commitSha: 'a1b2c3d',
    findings: [finding()],
    ...over,
  }) as CodeReading;
const read = (sourceId: string, authoredCommits: number, status = 'read') =>
  ({ sourceId, status, totalCommits: 40, authoredCommits }) as RepositoryRead;

describe('Scenario: Only credited files are offered', () => {
  it('offers the cited lines of a credited repository, each under its evidence item and competency', () => {
    expect(creditedCode([reading()], [read('eval-harness', 36)])).toEqual([
      {
        itemId: 'item-1',
        finding: 0,
        competencyId: 'retrieval',
        sourceId: 'eval-harness',
        commitSha: 'a1b2c3d',
        path: 'eval/grader.py',
        startLine: 40,
        endLine: 92,
        excerpt: lines(40, 92),
      },
    ]);
  });

  // SAFETY: mutation check: dropped the 'unmatched' check from creditedCode -> this test failed
  it('offers nothing of a repository with no commit of the candidate’s own, or with no finished read', () => {
    expect(creditedCode([reading()], [read('eval-harness', 0)])).toEqual([]);
    expect(creditedCode([reading()], [read('eval-harness', 36, 'not_accessible')])).toEqual([]);
    expect(creditedCode([reading()], [])).toEqual([]);
  });

  it('offers no reading that is no evidence, and no excerpt that lost a line, keeping each finding’s own place', () => {
    const reads = [read('eval-harness', 36)];
    expect(creditedCode([reading({ status: 'pending' }), reading({ itemId: null })], reads)).toEqual([]);
    const findings = [finding({ excerpt: lines(40, 91) }), finding({ startLine: 5, endLine: 6, excerpt: lines(5, 6) })];
    expect(creditedCode([reading({ findings })], reads).map((f) => [f.finding, f.startLine])).toEqual([[1, 5]]);
  });
});
