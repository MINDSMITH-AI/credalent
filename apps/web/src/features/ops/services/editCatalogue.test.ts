import { CatalogueError } from '@credalent/jobs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  runCatalogueEvalAction,
  saveDraftCompetencyAction,
  saveDraftJobTypeAction,
  saveDraftPackAction,
  savePlatformCompetencyAction,
  setEntryStateAction,
} from './editCatalogue.ts';

// AIV-P2-045: the catalogue draft's server actions, called directly. Synthetic operators and catalogue text only.
const PIA = '0190d4a2-0000-7000-8000-00000000a001';
const THEO = '0190d4a2-0000-7000-8000-00000000a002';
const operator = vi.fn<() => Promise<{ userId: string }>>();
const saveCatalogueCompetency = vi.fn(async (..._args: unknown[]) => {});
const saveCataloguePack = vi.fn(async (..._args: unknown[]) => {});
const requestCatalogueEval = vi.fn(async (..._args: unknown[]) => {});
const saveCatalogueJobType = vi.fn(async (..._args: unknown[]) => {});
const saveCataloguePlatformCompetency = vi.fn(async (..._args: unknown[]) => {});
const setCatalogueEntryState = vi.fn(async (..._args: unknown[]) => {});
const revalidatePath = vi.fn();

vi.mock('next/cache', () => ({ revalidatePath: (...args: unknown[]) => revalidatePath(...args) }));
vi.mock('@/server/operator', () => ({
  platformOperator: () => operator(),
  saveCataloguePack: (...args: unknown[]) => saveCataloguePack(...args),
  saveCatalogueCompetency: (...args: unknown[]) => saveCatalogueCompetency(...args),
  saveCatalogueJobType: (...args: unknown[]) => saveCatalogueJobType(...args),
  saveCataloguePlatformCompetency: (...args: unknown[]) => saveCataloguePlatformCompetency(...args),
  requestCatalogueEval: (...args: unknown[]) => requestCatalogueEval(...args),
  setCatalogueEntryState: (...args: unknown[]) => setCatalogueEntryState(...args),
  operatorName: async (id: string) => (id === THEO ? 'Theo Platform' : null),
}));

const claims = {
  version: 2,
  revision: 4,
  packKey: 'insurance',
  position: null,
  name: 'Claims processing systems',
  meaning: 'Builds and runs the systems that take a claim from notice to payment.',
  evidence: 'Claims workflow code and tests',
  levels: {
    1: 'Has fixed a claim bug',
    2: 'Works alone with guidance',
    3: 'Owns a claims service',
    4: 'Leads the hard cases',
    5: 'Designs claims platforms',
  },
  indicators: [],
  negativeIndicators: [],
  appliesTo: ['software_engineering'],
  core: ['software_engineering'],
  levelNeeded: 3,
};

const deprecate = {
  version: 2,
  revision: 4,
  entry: 'competency',
  packKey: 'insurance',
  position: 0,
  to: 'deprecated',
  reason: 'Replaced by a clearer definition',
};

beforeEach(() => {
  vi.clearAllMocks();
  operator.mockResolvedValue({ userId: PIA });
});

describe('the catalogue draft server actions', () => {
  it('a save goes to the module and the page is reloaded', async () => {
    expect(await saveDraftCompetencyAction(claims)).toEqual({ ok: true });
    expect(saveCatalogueCompetency).toHaveBeenCalledWith(claims);
    expect(revalidatePath).toHaveBeenCalledWith('/ops/master-data', 'layout');
  });

  it('a fairness refusal comes back with the field it goes under', async () => {
    saveCatalogueCompetency.mockRejectedValueOnce(new CatalogueError('fairness_employer', { field: 'name' }));
    expect(await saveDraftCompetencyAction({ ...claims, name: 'Worked at a top insurer' })).toEqual({
      ok: false,
      error: 'fairness_employer',
      field: 'name',
    });
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it('Scenario: A stale save is refused with the name of who changed the draft', async () => {
    saveCataloguePack.mockRejectedValueOnce(new CatalogueError('stale', { by: THEO }));
    expect(
      await saveDraftPackAction({ version: 2, revision: 4, previousKey: 'insurance', key: 'insurance', label: 'x' }),
    ).toEqual({
      ok: false,
      error: 'stale',
      by: 'Theo Platform',
    });
  });

  it('input outside the schema is refused before the module, naming the field', async () => {
    expect(
      await saveDraftPackAction({ version: 2, revision: 0, previousKey: null, key: 'Insurance!', label: 'x' }),
    ).toEqual({
      ok: false,
      error: 'invalid',
      field: 'key',
    });
    expect(await saveDraftCompetencyAction({ ...claims, type: 'mandatory' })).toEqual({ ok: false, error: 'failed' });
    expect(saveCataloguePack).not.toHaveBeenCalled();
    expect(saveCatalogueCompetency).not.toHaveBeenCalled();
  });

  // SAFETY: mutation check: removed `await platformOperator()` from saveDraftCompetencyAction -> this test failed
  // SAFETY: mutation check: removed `await platformOperator()` from runCatalogueEvalAction -> this test failed
  // SAFETY: mutation check: removed `await platformOperator()` from setEntryStateAction -> this test failed
  // SAFETY: mutation check: removed `await platformOperator()` from savePlatformCompetencyAction -> this test failed
  it('Scenario: Only operators can edit: a non-operator gets 403 and the draft is unchanged', async () => {
    operator.mockRejectedValue(new Error('NEXT_HTTP_ERROR_FALLBACK;403'));
    for (const action of [
      () => saveDraftCompetencyAction(claims),
      () => saveDraftPackAction({ version: 2, revision: 0, previousKey: null, key: 'insurance', label: 'Insurance' }),
      () => runCatalogueEvalAction({ version: 2, revision: 0 }),
      () => saveDraftJobTypeAction(security),
      () => setEntryStateAction(deprecate),
      // AIV-P1-683: the competency save, posted directly.
      () =>
        savePlatformCompetencyAction({
          version: 2,
          revision: 0,
          adding: true,
          key: 'threat_modelling',
          name: 'Threat modelling',
          meaning: 'Finds what can go wrong in a design.',
          evidence: 'Threat models with their fixes.',
          levels: { 1: 'a', 2: 'b', 3: 'c', 4: 'd', 5: 'e' },
          skills: [],
        }),
    ])
      await expect(action()).rejects.toThrow('403');
    expect(saveCatalogueCompetency).not.toHaveBeenCalled();
    expect(saveCataloguePack).not.toHaveBeenCalled();
    expect(requestCatalogueEval).not.toHaveBeenCalled();
    expect(saveCatalogueJobType).not.toHaveBeenCalled();
    expect(setCatalogueEntryState).not.toHaveBeenCalled();
    expect(saveCataloguePlatformCompetency).not.toHaveBeenCalled();
  });
});

// AIV-P1-555.
describe('Change state', () => {
  it('goes to the module with the reason and reloads the page', async () => {
    expect(await setEntryStateAction(deprecate)).toEqual({ ok: true });
    expect(setCatalogueEntryState).toHaveBeenCalledWith(deprecate);
    expect(revalidatePath).toHaveBeenCalledWith('/ops/master-data', 'layout');
  });

  it('a reason under ten characters or an unknown state never reaches the module', async () => {
    expect(await setEntryStateAction({ ...deprecate, reason: 'short' })).toEqual({
      ok: false,
      error: 'invalid',
      field: 'reason',
    });
    expect(await setEntryStateAction({ ...deprecate, to: 'retired' })).toEqual({
      ok: false,
      error: 'invalid',
      field: 'to',
    });
    expect(setCatalogueEntryState).not.toHaveBeenCalled();
  });

  it('a move the lifecycle refuses comes back as a value', async () => {
    setCatalogueEntryState.mockRejectedValueOnce(new CatalogueError('bad_state'));
    expect(await setEntryStateAction(deprecate)).toEqual({ ok: false, error: 'bad_state' });
  });

  it('a duplicate comes back with the name it looks like', async () => {
    saveCatalogueCompetency.mockRejectedValueOnce(
      new CatalogueError('duplicate', { field: 'name', duplicateOf: 'Prompt engineering' }),
    );
    expect(await saveDraftCompetencyAction({ ...claims, name: 'Prompt Engineering ' })).toEqual({
      ok: false,
      error: 'duplicate',
      field: 'name',
      duplicateOf: 'Prompt engineering',
    });
  });
});

describe('Run the eval (AIV-P2-048)', () => {
  it('asks the module for a run on the draft the page showed, and reloads the page', async () => {
    expect(await runCatalogueEvalAction({ version: 2, revision: 4 })).toEqual({ ok: true });
    expect(requestCatalogueEval).toHaveBeenCalledWith({ version: 2, revision: 4 });
    expect(revalidatePath).toHaveBeenCalledWith('/ops/master-data', 'layout');
  });

  it('Scenario: Runs do not overlap: a run in progress is refused with its message code', async () => {
    requestCatalogueEval.mockRejectedValueOnce(new CatalogueError('eval_running'));
    expect(await runCatalogueEvalAction({ version: 2, revision: 4 })).toEqual({ ok: false, error: 'eval_running' });
  });

  it('input outside the schema never reaches the module', async () => {
    expect(await runCatalogueEvalAction({ version: 2, revision: 4, operatorId: 'x' })).toEqual({
      ok: false,
      error: 'failed',
    });
    expect(requestCatalogueEval).not.toHaveBeenCalled();
  });
});

// AIV-P2-047: the job type save.
const security = {
  version: 2,
  revision: 4,
  adding: true,
  key: 'security_engineering',
  label: 'Security engineering',
  evidence: 'Threat models, security reviews, fixed vulnerabilities',
  competencies: [
    { competency: 'threat_modelling', weightPercent: 60, levelNeeded: 3, type: 'mandatory' },
    { competency: 'secure_code_review', weightPercent: 40, levelNeeded: 3, type: 'desirable' },
  ],
  position: 2,
};

describe('the job type save action', () => {
  it('a save goes to the module and the page is reloaded', async () => {
    expect(await saveDraftJobTypeAction(security)).toEqual({ ok: true });
    expect(saveCatalogueJobType).toHaveBeenCalledWith(security);
    expect(revalidatePath).toHaveBeenCalledWith('/ops/master-data', 'layout');
  });

  it('Scenario Outline: Keys are checked; no competency, or a weight over 100, is refused under the competencies', async () => {
    expect(await saveDraftJobTypeAction({ ...security, key: 'Security Engineering' })).toEqual({
      ok: false,
      error: 'invalid',
      field: 'key',
    });
    for (const competencies of [[], [{ ...security.competencies[0], weightPercent: 101 }]])
      expect(await saveDraftJobTypeAction({ ...security, competencies })).toEqual({
        ok: false,
        error: 'invalid',
        field: 'competencies',
      });
    expect(saveCatalogueJobType).not.toHaveBeenCalled();
    saveCatalogueJobType.mockRejectedValueOnce(new CatalogueError('key_taken', { field: 'key' }));
    expect(await saveDraftJobTypeAction({ ...security, key: 'software_engineering' })).toEqual({
      ok: false,
      error: 'key_taken',
      field: 'key',
    });
  });

  it('Scenario: Error: a failed save says nothing changed, without the refused text', async () => {
    saveCatalogueJobType.mockRejectedValueOnce(new Error('insert failed: Security engineering'));
    expect(await saveDraftJobTypeAction(security)).toEqual({ ok: false, error: 'failed' });
    expect(revalidatePath).not.toHaveBeenCalled();
  });
});
