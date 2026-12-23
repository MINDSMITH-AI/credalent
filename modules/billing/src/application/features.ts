import type { NewPlatformEntry } from '@credalent/audit';
import {
  checkFields,
  checkKey,
  FeatureError,
  MIN_REASON_LENGTH,
  type Feature,
  type FeatureFields,
} from '../domain/feature.ts';

/** The master over one transaction, with the platform audit write in it. */
export type FeatureStore = {
  /** `share`: read the rows FOR SHARE, so a feature cannot be edited under a plan that is being checked against them. */
  list(options?: { share: boolean }): Promise<Feature[]>;
  /** The feature, locked for the change; null when the key is not in the master. */
  find(key: string, options?: { lock: boolean }): Promise<Feature | null>;
  /** False when the key is already in the master. */
  insert(feature: Feature): Promise<boolean>;
  /** True when a plan or a subscription's agreed override stores a value for the feature: that value was checked against the feature's type. */
  typeInUse(key: string): Promise<boolean>;
  /** Everything but the key. */
  update(key: string, fields: FeatureFields): Promise<void>;
  /** The platform audit log, in this transaction (last statement before commit, AGENTS.md 3.6). */
  recordPlatform(entry: NewPlatformEntry): Promise<void>;
};

export type Ports = { inTransaction<T>(work: (store: FeatureStore) => Promise<T>): Promise<T> };

/** An operator's change: the operator's id comes from the session, never the form. */
export type AddFeatureInput = { operatorId: string; reason: string; feature: Feature };
export type EditFeatureInput = { operatorId: string; reason: string; key: string; fields: FeatureFields };

const reasonOf = (raw: string) => {
  const reason = raw.trim();
  if (reason.length < MIN_REASON_LENGTH) throw new FeatureError('reason_required');
  return reason;
};

// Platform audit values are strings, numbers and booleans only: the routes go in as one line.
// shortcut: no audit subject (type and id): a platform entry's subject id is a uuid and a feature's key is text, so the key
// is in the values; give a feature a uuid id when the audit log must filter by it.
const valuesOf = (f: Feature) => ({
  featureKey: f.key,
  featureLabel: f.label,
  featureGroup: f.group,
  featureType: f.type,
  featureRoutes: f.routes.join(' '),
});

export function featureUseCases({ inTransaction }: Ports) {
  return {
    list: () => inTransaction((store) => store.list()),

    async addFeature({ operatorId, reason: raw, feature }: AddFeatureInput): Promise<void> {
      const reason = reasonOf(raw);
      const added: Feature = { key: checkKey(feature.key), ...checkFields(feature) };
      await inTransaction(async (store) => {
        if (!(await store.insert(added))) throw new FeatureError('key_taken');
        await store.recordPlatform({
          actorId: operatorId,
          action: 'feature.added',
          note: reason,
          after: valuesOf(added),
        });
      });
    },

    async editFeature({ operatorId, reason: raw, key, fields }: EditFeatureInput): Promise<void> {
      const reason = reasonOf(raw);
      const next = checkFields(fields);
      await inTransaction(async (store) => {
        const before = await store.find(key, { lock: true });
        if (!before) throw new FeatureError('not_found');
        const after: Feature = { key, ...next };
        // A stale page, or a second operator, may have made this change already: record no false "before".
        if (JSON.stringify(valuesOf(before)) === JSON.stringify(valuesOf(after))) throw new FeatureError('unchanged');
        // A value a plan or an override stores (a number, Off or On, an add-on) only means something under the type it was checked against.
        if (next.type !== before.type && (await store.typeInUse(key))) throw new FeatureError('type_in_use');
        await store.update(key, next);
        await store.recordPlatform({
          actorId: operatorId,
          action: 'feature.edited',
          note: reason,
          before: valuesOf(before),
          after: valuesOf(after),
        });
      });
    },
  };
}
