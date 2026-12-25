import { describe, expect, it } from 'vitest';
import { deployments, generateTasks } from '../src/config.ts';
import { taskThresholds } from './config.ts';
import { recordedResults, reduce } from './reduce.ts';
import { evalSummary, summarySchema } from './summary.ts';

// AIV-P1-741: the numbers-only summary the operator console shows. The live results here are synthetic: none was run.

const COMMAND = 'pnpm ai:eval:summary';
const fresh = await recordedResults();
const reduced = reduce({}, fresh);

describe('the committed eval summary', () => {
  it('Scenario: A summary that no longer matches the eval set fails CI', () => {
    const committed = evalSummary().recorded;
    const now = reduced.recorded;
    expect(
      committed?.tasks.map((t) => t.task),
      `the tasks differ: run ${COMMAND}`,
    ).toEqual(now?.tasks.map((t) => t.task));
    // The date is the run's own and is not compared.
    for (const task of now?.tasks ?? [])
      expect(
        committed?.tasks.find((t) => t.task === task.task),
        `${task.task} differs: run ${COMMAND}`,
      ).toEqual(task);
    expect(committed?.coverage, `the coverage grid differs: run ${COMMAND}`).toEqual(now?.coverage);
  });

  it('holds every task and the judge, each with its prompt version and deployment', () => {
    const tasks = reduced.recorded?.tasks ?? [];
    expect(tasks.map((t) => t.task)).toContain('evals.judge');
    expect(tasks.filter((t) => !t.promptVersion || !t.deployment)).toEqual([]);
  });

  it('Scenario: An unknown field fails validation', () => {
    const [first] = reduced.recorded?.tasks ?? [];
    for (const bad of [
      { ...reduced, note: 'x' },
      { recorded: { ...reduced.recorded, tasks: [{ ...first, failures: [] }] } },
      { recorded: { ...reduced.recorded, tasks: [{ ...first, task: 'a case about Sara Haddad' }] } },
    ])
      expect(summarySchema.safeParse(bad).success).toBe(false);
  });

  it('takes every real task, deployment and case group, and no case id in their places', () => {
    const [first] = reduced.recorded?.tasks ?? [];
    const takes = (over: object) =>
      summarySchema.safeParse({ recorded: { ...reduced.recorded, tasks: [{ ...first, ...over }] } }).success;
    for (const name of [...Object.keys(taskThresholds), ...Object.keys(generateTasks)])
      expect(takes({ task: name, promptVersion: `${name}@12` }), name).toBe(true);
    for (const name of Object.keys(deployments)) expect(takes({ deployment: name }), name).toBe(true);
    const gate = (name: string) => takes({ gates: [{ gate: name, group: true, value: 1, threshold: 1 }] });
    for (const { groups } of Object.values(taskThresholds))
      for (const name of Object.keys(groups ?? {})) expect(gate(name), name).toBe(true);
    const id = 'sara-personal-details';
    expect([takes({ task: id }), takes({ promptVersion: id }), takes({ deployment: id }), gate(id)]).toEqual([
      false,
      false,
      false,
      false,
    ]);
    expect(takes({ promptVersion: 'evidence.parseCv' })).toBe(false);
  });
});

/** The fresh run dressed as a repeated live one, with everything that must never reach the file. */
const liveResults = () => ({
  ...fresh,
  mode: 'live',
  commit: 'abcdef1234567',
  reports: fresh.reports.map((report) => ({
    ...report,
    tokens: { spent: 10, cap: 20, costMicros: 30 },
    spreads: [{ task: report.task, id: 'SECRET-spread', runs: 3 }],
    cases: report.cases.map((c, i) => ({
      ...c,
      id: `SECRET-id-${i}`,
      error: 'SECRET-error',
      runs: 3,
      passes: { safety: i === 0 ? 2 : 3, judge: 3 },
      scores: { safety: { n: 0, total: 1, failures: ['SECRET-failure'] } },
    })),
  })),
});

describe('the reducer', () => {
  // SAFETY: mutation check: results cases read with `z.looseObject` and copied onto each task, task schema loosened -> this test failed
  it('Scenario: The summary carries numbers and task names only', () => {
    const written = JSON.stringify(reduce(reduced, liveResults()));
    expect(written).not.toContain('SECRET');
    for (const id of fresh.reports.flatMap((r) => r.cases.map((c) => c.id))) expect(written).not.toContain(`"${id}"`);
  });

  it('writes the live section beside the recorded one, with the fewest runs passed of any case and the tokens', () => {
    const summary = reduce(reduced, liveResults());
    expect(summary.recorded).toEqual(reduced.recorded);
    expect(summary.live?.repeats).toBe(3);
    const mapping = summary.live?.tasks.find((t) => t.task === 'evidence.mapToCompetency');
    expect(mapping?.tokens).toEqual({ spent: 10, cap: 20, costMicros: 30 });
    expect(mapping?.gates.find((g) => g.gate === 'safety')?.runsPassed).toBe(2);
  });

  it('a skipped task keeps no rates and is not passed', () => {
    const results = liveResults();
    const skipped = results.reports.map((r) =>
      r.task === 'assistant.answer'
        ? { ...r, passed: false, cases: [], groups: [], rates: { safety: null }, tokens: undefined }
        : r,
    );
    const task = reduce(reduced, { ...results, reports: skipped }).live?.tasks.find(
      (t) => t.task === 'assistant.answer',
    );
    expect(task).toEqual(expect.objectContaining({ passed: false, cases: 0, gates: [] }));
  });

  it('writes no live section from a recorded run', () => {
    expect(reduced.live).toBeUndefined();
  });

  it('refuses a partial run, naming what it lacks', () => {
    const reports = fresh.reports.filter((r) => r.task !== 'evidence.parseCv');
    expect(() => reduce(reduced, { ...liveResults(), reports })).toThrow(/partial run.*evidence\.parseCv/);
  });
});
