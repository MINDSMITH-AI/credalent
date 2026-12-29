import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { createAudit } from '@credalent/audit/composition';
import { VatError, type VatMasterContract } from '@credalent/billing';
import { createVatMaster } from '@credalent/billing/composition';
import { createDb, type Db } from '@credalent/db';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// AIV-P5-074: countries and VAT master data against real PostgreSQL as the non-owner aivera_app role. Synthetic cast only.

const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const dbCli = join(import.meta.dirname, '..', '..', '..', 'packages', 'db', 'src', 'cli.ts');
const PIA = '0190d4a2-0000-7000-8000-000000000009';
const NOW = new Date('2026-12-11T09:00:00Z');
const REASON = 'Synthetic rate change test';

let container: StartedPostgreSqlContainer;
let admin: Db;
let app: Db;
let master: VatMasterContract;

const urlFor = (role: string) =>
  `postgres://${role}:local_dev_only@${container.getHost()}:${container.getPort()}/${container.getDatabase()}`;
const audit = () => createAudit(app);

const version = async () => (await master.list()).version;
const code = async (work: Promise<unknown>) =>
  work.then(
    () => null,
    (error: unknown) => (error instanceof VatError ? error.code : String(error)),
  );
const platformLog = () =>
  admin.execute<{
    action: string;
    actor_id: string;
    note: string | null;
    subject_id: string;
    after: Record<string, unknown>;
  }>(
    sql`select action, actor_id, note, subject_id, after from audit.platform_entry where action like 'vat.%' order by occurred_at`,
  );
const addCountry = async (
  rule: Partial<Parameters<VatMasterContract['addCountry']>[0]['rule']> = {},
  reason = REASON,
) =>
  master.addCountry({
    operatorId: PIA,
    reason,
    expectedVersion: await version(),
    rule: {
      countryKey: 'qa',
      label: 'Example Country',
      treatment: 'standard',
      rateBp: 500,
      currency: 'AED',
      effectiveFrom: '2026-12-11',
      ...rule,
    },
  });

beforeAll(async () => {
  container = await new PostgreSqlContainer('pgvector/pgvector:pg17').withDatabase('aivera').start();
  admin = createDb(container.getConnectionUri(), { max: 1 });
  await admin.$client.unsafe(rolesSql);
  execFileSync(process.execPath, [dbCli, 'migrate'], {
    env: { ...process.env, DATABASE_MIGRATOR_URL: urlFor('aivera_migrator') },
  });
  app = createDb(urlFor('aivera_app'), { max: 1 });
  master = createVatMaster(app, audit(), () => NOW);
});

afterAll(async () => {
  await app?.$client.end();
  await admin?.$client.end();
  await container?.stop();
});

describe('Countries and VAT master data (AIV-P5-074)', () => {
  it('is seeded with the UAE only: 5%, AED, from 1 Jan 2018, no Saudi Arabia, no SAR', async () => {
    const listed = await master.list();
    const { rules } = listed;
    expect(listed.version).toBe(1);
    expect(rules).toHaveLength(1);
    expect(rules[0]).toMatchObject({
      countryKey: 'ae',
      label: 'United Arab Emirates',
      treatment: 'standard',
      rateBp: 500,
      currency: 'AED',
      effectiveFrom: '2018-01-01',
      retired: false,
    });
    expect(await master.vatTreatmentFor('sa', '2026-12-11')).toBeNull();
  });

  it('publishes a new rate as the next version, audits it last, and leaves the earlier version as it was', async () => {
    const issued = await master.vatTreatmentFor('ae', '2026-12-31'); // what an invoice stores when it is issued
    await master.addRate({
      operatorId: PIA,
      reason: REASON,
      expectedVersion: 1,
      countryKey: 'ae',
      treatment: 'standard',
      rateBp: 600,
      effectiveFrom: '2027-01-01',
    });

    expect(await version()).toBe(2);
    expect(await master.vatTreatmentFor('ae', '2026-12-31')).toEqual(issued);
    expect(issued).toMatchObject({ rateBp: 500, version: 1 });
    expect(await master.vatTreatmentFor('ae', '2027-01-01')).toMatchObject({ rateBp: 600, version: 2 });

    const [entry] = (await platformLog()).filter((e) => e.action === 'vat.rate_added');
    const published = await master.vatTreatmentFor('ae', '2027-01-01');
    expect(entry).toMatchObject({ actor_id: PIA, note: REASON, subject_id: published?.versionId });
    expect(entry?.after).toMatchObject({ countryKey: 'ae', vatRateBp: 600, vatVersion: 2 });
  });

  it('publishes nothing when the audit write fails, so the audit write is inside the same transaction', async () => {
    const broken = createVatMaster(app, { recordPlatform: () => Promise.reject(new Error('audit down')) }, () => NOW);
    expect(
      await code(
        broken.addRate({
          operatorId: PIA,
          reason: REASON,
          expectedVersion: 2,
          countryKey: 'ae',
          treatment: 'standard',
          rateBp: 700,
          effectiveFrom: '2027-06-01',
        }),
      ),
    ).toBe('Error: audit down');
    expect(await version()).toBe(2);
  });

  it.each([
    ['country key "uae"', { countryKey: 'uae' }, 'key_invalid'],
    ['rate 10001 basis points', { rateBp: 10_001 }, 'rate_invalid'],
    ['rate 4.5', { rateBp: 4.5 }, 'rate_invalid'],
    ['currency "AEDX"', { currency: 'AEDX' }, 'currency_invalid'],
    ['a date before today', { effectiveFrom: '2026-12-10' }, 'date_in_past'],
  ])('refuses %s and publishes no version', async (_name, rule, expected) => {
    const before = await version();
    expect(await code(addCountry(rule))).toBe(expected);
    expect(await version()).toBe(before);
  });

  it('refuses an empty reason, a taken key and a stale save', async () => {
    const before = await version();
    expect(await code(addCountry({}, '  '))).toBe('reason_required');
    expect(await code(addCountry({ countryKey: 'ae' }))).toBe('key_taken');
    expect(
      await code(
        master.addCountry({
          operatorId: PIA,
          reason: REASON,
          expectedVersion: before - 1,
          rule: {
            countryKey: 'qa',
            label: 'Example Country',
            treatment: 'standard',
            rateBp: 500,
            currency: 'AED',
            effectiveFrom: '2026-12-11',
          },
        }),
      ),
    ).toBe('stale');
    expect(await version()).toBe(before);
  });

  it('lets only one of two saves from the same page win', async () => {
    const second = createDb(urlFor('aivera_app'), { max: 1 });
    try {
      const other = createVatMaster(second, createAudit(second), () => NOW);
      const expectedVersion = await version();
      const save = (m: VatMasterContract, countryKey: string) =>
        m.addCountry({
          operatorId: PIA,
          reason: REASON,
          expectedVersion,
          rule: {
            countryKey,
            label: 'Example Country',
            treatment: 'standard',
            rateBp: 500,
            currency: 'AED',
            effectiveFrom: '2026-12-11',
          },
        });
      const results = await Promise.all([code(save(master, 'sg')), code(save(other, 'my'))]);
      expect(results.toSorted()).toEqual([null, 'stale']);
      expect(await version()).toBe(expectedVersion + 1);
    } finally {
      await second.$client.end();
    }
  });

  it('refuses a new rate that starts today: an invoice may already have gone out at today’s', async () => {
    const before = await version();
    const rate = (effectiveFrom: string) =>
      code(
        master.addRate({
          operatorId: PIA,
          reason: REASON,
          expectedVersion: before,
          countryKey: 'ae',
          treatment: 'standard',
          rateBp: 700,
          effectiveFrom,
        }),
      );
    expect(await rate('2026-12-11')).toBe('date_not_after_today');
    expect(await rate('2026-12-10')).toBe('date_in_past');
    expect(await version()).toBe(before);
  });

  it('lists what applies and what starts later, with who published each version, when and why', async () => {
    const { countries, rules } = await master.list();
    expect(countries.filter((c) => c.countryKey === 'ae')).toMatchObject([
      { status: 'active', rateBp: 500, version: 1 },
      { status: 'scheduled', rateBp: 600, version: 2 },
    ]);
    expect(rules.find((r) => r.version === 1)).toMatchObject({ publishedBy: 'system:seed' });
    expect(rules.find((r) => r.version === 2)).toMatchObject({ publishedBy: PIA, publishedAt: NOW, reason: REASON });
  });

  it('keeps a reverse-charge country as data with no rate', async () => {
    await addCountry({ countryKey: 'qa', treatment: 'reverse_charge', rateBp: null });
    expect(await master.vatTreatmentFor('qa', '2026-12-11')).toMatchObject({
      treatment: 'reverse_charge',
      rateBp: null,
      currency: 'AED',
    });
  });

  // SAFETY: mutation check: notHome() emptied in vat.ts -> this test failed (the UAE was retired)
  it('never retires the UAE nor makes it reverse charge: everyone with no billing details is billed in it', async () => {
    const before = await version();
    const change = { operatorId: PIA, reason: REASON, expectedVersion: before, countryKey: 'ae' };
    expect(await code(master.retireCountry(change))).toBe('home_country');
    expect(
      await code(master.addRate({ ...change, treatment: 'reverse_charge', rateBp: null, effectiveFrom: '2027-06-01' })),
    ).toBe('home_country');
    expect(await version()).toBe(before);
  });

  it('retires a country, never deletes it: issued invoices still read it, new rates are refused', async () => {
    await addCountry({ countryKey: 'bh' });
    await master.retireCountry({ operatorId: PIA, reason: REASON, expectedVersion: await version(), countryKey: 'bh' });
    expect(await master.vatTreatmentFor('bh', '2026-12-11')).toMatchObject({ retired: true, countryKey: 'bh' });
    expect(await master.list().then((l) => l.rules.filter((r) => r.countryKey === 'bh'))).toHaveLength(2);
    expect(
      await code(
        master.addRate({
          operatorId: PIA,
          reason: REASON,
          expectedVersion: await version(),
          countryKey: 'bh',
          treatment: 'standard',
          rateBp: 100,
          effectiveFrom: '2027-01-01',
        }),
      ),
    ).toBe('retired');
    expect(
      await code(
        master.retireCountry({ operatorId: PIA, reason: REASON, expectedVersion: await version(), countryKey: 'fr' }),
      ),
    ).toBe('not_found');
    expect((await platformLog()).map((e) => e.action)).toContain('vat.country_retired');
  });

  it('retires a country at once even when a rate is scheduled, and refuses a supply date that is not a day', async () => {
    await addCountry({ countryKey: 'om' });
    await master.addRate({
      operatorId: PIA,
      reason: REASON,
      expectedVersion: await version(),
      countryKey: 'om',
      treatment: 'standard',
      rateBp: 600,
      effectiveFrom: '2027-01-01',
    });
    await master.retireCountry({ operatorId: PIA, reason: REASON, expectedVersion: await version(), countryKey: 'om' });
    for (const day of ['2026-12-11', '2027-06-01'])
      expect(await master.vatTreatmentFor('om', day)).toMatchObject({ retired: true });
    expect(await code(master.vatTreatmentFor('ae', '2026-02-30'))).toBe('date_invalid');
    expect(await code(master.vatTreatmentFor('ae', '2026-1-5'))).toBe('date_invalid');
  });

  // SAFETY: mutation check: dropped the vat_rule_frozen_check trigger -> "refuses UPDATE and DELETE" failed on the rule row
  it('refuses UPDATE, DELETE and TRUNCATE on a published version, for the app role and the owner alike', async () => {
    const attempts = [
      sql`update billing.vat_rule set rate_bp = 0 where version = 1`,
      sql`delete from billing.vat_rule where version = 1`,
      sql`update billing.vat_version set reason = 'changed' where version = 1`,
      sql`delete from billing.vat_version where version = 1`,
      sql`truncate billing.vat_rule`,
      sql`truncate billing.vat_version cascade`,
    ];
    const migrator = createDb(urlFor('aivera_migrator'), { max: 1 });
    try {
      for (const attempt of attempts) {
        await expect(admin.execute(attempt)).rejects.toThrow(
          /vat_frozen_check|vat_version_no_truncate|vat_rule_no_truncate/,
        );
        await expect(migrator.execute(attempt)).rejects.toThrow(
          /vat_frozen_check|vat_version_no_truncate|vat_rule_no_truncate/,
        );
        await expect(app.execute(attempt)).rejects.toThrow(
          /42501|vat_frozen_check|vat_version_no_truncate|vat_rule_no_truncate/,
        );
      }
    } finally {
      await migrator.$client.end();
    }
    expect((await master.vatTreatmentFor('ae', '2026-12-11'))?.rateBp).toBe(500);
  });

  it('audits every save with the operator, the version id and the reason, and nothing personal', async () => {
    const log = await platformLog();
    expect(log.map((e) => e.action)).toEqual(
      expect.arrayContaining(['vat.rate_added', 'vat.country_added', 'vat.country_retired']),
    );
    for (const e of log) expect(e).toMatchObject({ actor_id: PIA, note: REASON });
    expect(log.every((e) => e.subject_id)).toBe(true);
  });
});
