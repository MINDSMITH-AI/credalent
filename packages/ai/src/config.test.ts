import { describe, expect, it } from 'vitest';
import { costMicros, deploymentOf, generateTasks, modelOf, routedDeployment, type GenerateTask } from './config';

describe('Scenario: Only short drafts that feed no score are light (AIV-P1-791)', () => {
  // A task that feeds a score must never join this list: one job and rubric version is scored by one model (ADR-006).
  // SAFETY: mutation check: marked evidence.parseCv `light` in config.ts -> this test failed
  it('routes exactly these tasks to gpt-light', () => {
    const tasks = Object.keys(generateTasks) as GenerateTask[];
    expect(tasks.filter((task) => routedDeployment(task, true) === 'gpt-light').toSorted()).toEqual([
      'evidence.draftInvitation',
      'evidence.draftRequest',
      'evidence.firstPass',
      'jobs.detectDomain',
      'jobs.extractDetails',
    ]);
    for (const task of tasks) expect(routedDeployment(task, false)).toBe(generateTasks[task].deployment);
  });

  it('what a module stores as the model never depends on the switch', () => {
    expect(modelOf('evidence.mapToCompetency')).toBe('gpt-4.1-mini');
    expect(deploymentOf('assessment.explainRanking')).toBe('gpt-main');
    // @ts-expect-error a light task's deployment depends on the switch, so it cannot be recorded this way
    deploymentOf('evidence.firstPass');
  });
});

describe('Scenario Outline: Cached input tokens are priced per deployment (AIV-P1-791)', () => {
  it.each([
    ['gpt-main', 100_000],
    ['gpt-judge', 500_000],
    ['gpt-light', 25_000],
    ['embedding-main', 130_000], // no cached price: the full one
  ] as const)('%s', (deployment, micros) => {
    expect(costMicros(deployment, { inputTokens: 1_000_000, cachedInputTokens: 1_000_000, outputTokens: 0 })).toBe(
      micros,
    );
  });
});
