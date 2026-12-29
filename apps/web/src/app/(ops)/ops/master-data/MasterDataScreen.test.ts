import { CATALOGUE_V1 } from '@/test/catalogue-v1.ts';
import type { ReactElement } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';
import type { HubCounts } from '@/features/ops/domain/masterData.ts';
import { MasterDataScreen } from './MasterDataScreen.tsx';

// AIV-P1-770 Scenario: Who may not manage plans does not see the two cards. Both reads refuse (403) or are not found
// (404) for anyone else, so asking for them would take the whole hub away.
const state = vi.hoisted(() => ({ role: 'owner', billing: true }));
const listFeatureMaster = vi.hoisted(() => vi.fn(async () => [{}, {}]));
const countriesAndVat = vi.hoisted(() => vi.fn());
vi.mock('@/server/operator', () => ({
  platformOperator: async () => ({ role: state.role }),
  billingScreens: () => state.billing,
  catalogueEditorView: async () => ({
    published: {
      ...CATALOGUE_V1,
      packs: CATALOGUE_V1.packs.map((p) => ({ ...p, competencies: [], hints: [] })),
    },
    draft: null,
  }),
  catalogueEvalRuns: async () => [],
  pendingSkillProposals: async () => [],
  listFeatureMaster,
  countriesAndVat,
}));
beforeEach(() => {
  vi.clearAllMocks();
  const country = { countryKey: 'ae', label: 'UAE', status: 'active' };
  countriesAndVat.mockResolvedValue({
    // A rate still to come is a second line of the same country, and a retired country is not counted.
    countries: [country, { ...country, status: 'scheduled' }, { ...country, countryKey: 'sa', status: 'retired' }],
  });
});
const counts = async () =>
  ((await MasterDataScreen({ section: { name: 'overview' } })) as ReactElement<{ counts: HubCounts }>).props.counts;

it('counts the features and the countries for an Owner', async () => {
  Object.assign(state, { role: 'owner', billing: true });
  expect(await counts()).toMatchObject({ features: 2, countries: 1 });
});

// SAFETY: mutation check: dropped either half of billingCounts' guard -> its case failed
it.each([
  ['an Admin', { role: 'admin', billing: true }],
  ['an Owner while the pilot runs', { role: 'owner', billing: false }],
])('reads and shows neither for %s', async (_, as) => {
  Object.assign(state, as);
  const shown = await counts();
  expect(shown.features).toBeUndefined();
  expect(shown.countries).toBeUndefined();
  expect(listFeatureMaster).not.toHaveBeenCalled();
  expect(countriesAndVat).not.toHaveBeenCalled();
});
