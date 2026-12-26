import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { createDb, type Db } from '@credalent/db';
import { IdentityError, type IdentityContract, type IdTokenIdentity } from '@credalent/identity';
import { createIdentity } from '@credalent/identity/composition';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// AIV-P0-009: upsertUserFromIdToken against real PostgreSQL, as the non-owner aivera_app role (ADR-004, ADR-009).

const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const dbCli = join(import.meta.dirname, '..', '..', '..', 'packages', 'db', 'src', 'cli.ts');
// The app's own External ID tenant (trusted without email_verified) and some other issuer (ADR-009 point 4).
const ISSUER = 'https://tenant.ciamlogin.credalent.example/v2.0';
const OTHER_ISSUER = 'https://other-idp.credalent.example';

let container: StartedPostgreSqlContainer;
let admin: Db;
let app: Db;
let identity: IdentityContract;

const urlFor = (role: string) =>
  `postgres://${role}:local_dev_only@${container.getHost()}:${container.getPort()}/${container.getDatabase()}`;

const token = (overrides: Partial<IdTokenIdentity>): IdTokenIdentity => ({
  issuer: ISSUER,
  subject: 'subject-1',
  email: 'alex@example.com',
  emailVerified: true,
  displayName: 'Alex Rivera',
  ...overrides,
});

const methodsOf = async (userId: string) =>
  (
    await admin.execute<{ subject: string }>(
      sql`select subject from identity.sign_in_method where user_id = ${userId} order by subject`,
    )
  ).map((r) => r.subject);

const usersWith = async (email: string) =>
  Number(
    (await admin.execute<{ n: string }>(sql`select count(*) as n from identity.user where email = ${email}`))[0]?.n,
  );

beforeAll(async () => {
  container = await new PostgreSqlContainer('pgvector/pgvector:pg17').withDatabase('aivera').start();
  admin = createDb(container.getConnectionUri(), { max: 1 });
  await admin.$client.unsafe(rolesSql);
  execFileSync(process.execPath, [dbCli, 'migrate'], {
    env: { ...process.env, DATABASE_MIGRATOR_URL: urlFor('aivera_migrator') },
  });
  app = createDb(urlFor('aivera_app'), { max: 2 });
  identity = createIdentity(app, { trustedIssuer: ISSUER });
});

afterAll(async () => {
  await app?.$client.end();
  await admin?.$client.end();
  await container?.stop();
});

describe('upsertUserFromIdToken', () => {
  it('creates the user once, and a repeat sign-in with the same method finds the same user', async () => {
    const first = await identity.upsertUserFromIdToken(token({ subject: 'alex-password' }));
    const again = await identity.upsertUserFromIdToken(token({ subject: 'alex-password' }));
    expect(again.id).toBe(first.id);
    expect(first.email).toBe('alex@example.com');
    expect(await usersWith('alex@example.com')).toBe(1);
    expect(await methodsOf(first.id)).toEqual(['alex-password']);
    expect(await identity.getUser(first.id)).toMatchObject({ id: first.id, email: 'alex@example.com' });
  });

  it('Scenario: One account per verified email: a second method for the same verified email joins the user', async () => {
    const password = await identity.upsertUserFromIdToken(
      token({ subject: 'nadia-password', email: 'nadia@example.com', displayName: 'Nadia Haddad' }),
    );
    const google = await identity.upsertUserFromIdToken(
      token({ subject: 'nadia-google', email: 'Nadia@Example.com', displayName: 'Nadia Haddad' }),
    );
    expect(google.id).toBe(password.id);
    expect(await usersWith('nadia@example.com')).toBe(1);
    expect(await methodsOf(password.id)).toEqual(['nadia-google', 'nadia-password']);
  });

  // SAFETY: mutation check: removed the `!trustedEmail(...)` refusal in identityUseCases -> this test, "does not create a user either" and "another issuer" failed
  it('Scenario: An unverified email never joins an existing account (explicit email_verified false, even from our tenant)', async () => {
    const nadia = await identity.upsertUserFromIdToken(
      token({ subject: 'nadia-password', email: 'nadia@example.com' }),
    );
    const unverified = identity.upsertUserFromIdToken(
      token({ subject: 'nadia-unverified', email: 'nadia@example.com', emailVerified: false }),
    );
    await expect(unverified).rejects.toThrow(IdentityError);
    await expect(unverified).rejects.toThrow('Verify your email to continue.');
    expect(await methodsOf(nadia.id)).not.toContain('nadia-unverified');
  });

  it('an unverified email does not create a user either, so no one can claim an address before its owner', async () => {
    await expect(
      identity.upsertUserFromIdToken(token({ subject: 'omar-x', email: 'omar@example.com', emailVerified: false })),
    ).rejects.toThrow(IdentityError);
    expect(await usersWith('omar@example.com')).toBe(0);
  });

  it('our own tenant without an email_verified claim counts as verified and joins the existing user', async () => {
    const huda = await identity.upsertUserFromIdToken(token({ subject: 'huda-password', email: 'huda@example.com' }));
    const google = await identity.upsertUserFromIdToken(
      token({ subject: 'huda-google', email: 'huda@example.com', emailVerified: undefined }),
    );
    expect(google.id).toBe(huda.id);
    expect(await usersWith('huda@example.com')).toBe(1);
    expect(await methodsOf(huda.id)).toEqual(['huda-google', 'huda-password']);
  });

  it('our own tenant without the claim also creates a new user', async () => {
    await identity.upsertUserFromIdToken(
      token({ subject: 'omar-password', email: 'omar.agency@example.com', emailVerified: undefined }),
    );
    expect(await usersWith('omar.agency@example.com')).toBe(1);
  });

  // SAFETY: mutation check: trustedEmail trusted a missing claim from any issuer (dropped the issuer comparison) -> this test failed
  it('another issuer without an email_verified claim is refused', async () => {
    await expect(
      identity.upsertUserFromIdToken(
        token({ issuer: OTHER_ISSUER, subject: 'faisal-x', email: 'faisal@example.com', emailVerified: undefined }),
      ),
    ).rejects.toThrow(IdentityError);
    expect(await usersWith('faisal@example.com')).toBe(0);
  });

  // Scenario: The same person is one account on both sides (AIV-P0-011). The candidate app registration on the same
  // tenant has the same issuer but its own (pairwise) subject, and sends no email_verified claim.
  // SAFETY: mutation check: trustedEmail stopped trusting our tenant without the claim -> this test failed
  it("a candidate sign-in for an existing recruiter's verified email reuses the identity user", async () => {
    const recruiter = await identity.upsertUserFromIdToken(
      token({ subject: 'nadia-freelance-recruiter-app', email: 'nadia.freelance@example.com' }),
    );
    const candidate = await identity.upsertUserFromIdToken(
      token({
        subject: 'nadia-freelance-candidate-app',
        email: 'nadia.freelance@example.com',
        emailVerified: undefined,
      }),
    );
    expect(candidate.id).toBe(recruiter.id);
    expect(await usersWith('nadia.freelance@example.com')).toBe(1);
  });

  // AIV-P1-397: which emails are trusted, and when a method may join an existing user.
  const GOOGLE = 'https://accounts.google.com';

  // SAFETY: mutation check: hd check removed from trustedEmail -> this test failed
  it('Scenario: Google on a company domain without hd is not trusted and adds no method', async () => {
    const rhea = await identity.upsertUserFromIdToken(
      token({ subject: 'rhea-password', email: 'rhea@agency.example.com' }),
    );
    const google = identity.upsertUserFromIdToken(
      token({ issuer: GOOGLE, subject: 'rhea-google', email: 'rhea@agency.example.com' }),
    );
    await expect(google).rejects.toThrow('We could not confirm this email. Use the sign-in you used before.');
    expect(await methodsOf(rhea.id)).toEqual(['rhea-password']);
    expect(await usersWith('rhea@agency.example.com')).toBe(1);
  });

  it('Scenario: Google on gmail.com, or with hd equal to the domain, is trusted', async () => {
    const dev = await identity.upsertUserFromIdToken(
      token({ issuer: GOOGLE, subject: 'dev-google', email: 'dev@gmail.com' }),
    );
    expect(await usersWith('dev@gmail.com')).toBe(1);
    expect(dev.email).toBe('dev@gmail.com');
    await identity.upsertUserFromIdToken(
      token({
        issuer: GOOGLE,
        subject: 'pia-google',
        email: 'pia@agency.example.com',
        hostedDomain: 'agency.example.com',
      }),
    );
    expect(await usersWith('pia@agency.example.com')).toBe(1);
  });

  // SAFETY: mutation check: removed the SSO refusal in identityUseCases -> this test failed
  it('Scenario: an SSO method never joins an existing user, even with email_verified true', async () => {
    const owner = await identity.upsertUserFromIdToken(
      token({ subject: 'omar-sso-owner', email: 'omar.sso@example.com' }),
    );
    const sso = identity.upsertUserFromIdToken(
      token({ subject: 'omar-sso', email: 'omar.sso@example.com', idp: 'okta.credalent.example' }),
    );
    await expect(sso).rejects.toThrow(IdentityError);
    expect(await methodsOf(owner.id)).toEqual(['omar-sso-owner']);
  });

  it('Scenario: an SSO token without email_verified is not trusted, and creates no user', async () => {
    await expect(
      identity.upsertUserFromIdToken(
        token({
          subject: 'sso-x',
          email: 'sso.new@example.com',
          idp: 'okta.credalent.example',
          emailVerified: undefined,
        }),
      ),
    ).rejects.toThrow('Verify your email to continue.');
    expect(await usersWith('sso.new@example.com')).toBe(0);
  });

  it('an SSO sign-in with an email nobody has creates the user, and is found by its method after', async () => {
    const first = await identity.upsertUserFromIdToken(
      token({ subject: 'lara-sso', email: 'lara.sso@example.com', idp: 'okta.credalent.example' }),
    );
    const again = await identity.upsertUserFromIdToken(
      token({ subject: 'lara-sso', email: 'lara.sso@example.com', idp: 'okta.credalent.example' }),
    );
    expect(again.id).toBe(first.id);
  });

  // SAFETY: mutation check: keyed the method on sub instead of oid -> this test failed (two rows)
  it('Scenario: the same oid under two app registrations is one method; an older sub-keyed row is found and upgraded', async () => {
    const recruiterApp = await identity.upsertUserFromIdToken(
      token({ subject: 'tala-recruiter-app', objectId: 'oid-tala', email: 'tala@example.com' }),
    );
    const candidateApp = await identity.upsertUserFromIdToken(
      token({
        subject: 'tala-candidate-app',
        objectId: 'oid-tala',
        email: 'tala@example.com',
        emailVerified: undefined,
      }),
    );
    expect(candidateApp.id).toBe(recruiterApp.id);
    expect(await methodsOf(recruiterApp.id)).toEqual(['oid-tala']);

    const legacy = await identity.upsertUserFromIdToken(token({ subject: 'kai-sub', email: 'kai@example.com' }));
    const upgraded = await identity.upsertUserFromIdToken(
      token({ subject: 'kai-sub', objectId: 'oid-kai', email: 'kai@example.com' }),
    );
    expect(upgraded.id).toBe(legacy.id);
    expect(await methodsOf(legacy.id)).toEqual(['kai-sub', 'oid-kai']);
  });

  it('updates the display name from the latest sign-in', async () => {
    const before = await identity.upsertUserFromIdToken(token({ subject: 'lina', email: 'lina@example.com' }));
    const after = await identity.upsertUserFromIdToken(
      token({ subject: 'lina', email: 'lina@example.com', displayName: 'Lina Q.' }),
    );
    expect(after).toMatchObject({ id: before.id, displayName: 'Lina Q.' });
    expect((await identity.getUser(before.id))?.displayName).toBe('Lina Q.');
  });

  it('two concurrent first sign-ins for one email make one user', async () => {
    const [a, b] = await Promise.all([
      identity.upsertUserFromIdToken(token({ subject: 'sam-password', email: 'sam@example.com' })),
      identity.upsertUserFromIdToken(token({ subject: 'sam-google', email: 'sam@example.com' })),
    ]);
    expect(a.id).toBe(b.id);
    expect(await methodsOf(a.id)).toEqual(['sam-google', 'sam-password']);
  });

  it('the database refuses a mixed-case email and a duplicate method', async () => {
    await expect(
      app.execute(sql`insert into identity.user (id, email) values (gen_random_uuid(), 'Mixed@Example.com')`),
    ).rejects.toMatchObject({ constraint: 'user_email_lower_case' });
    const [alex] = await admin.execute<{ id: string }>(
      sql`select id from identity.user where email = 'alex@example.com'`,
    );
    await expect(
      app.execute(
        sql`insert into identity.sign_in_method (user_id, issuer, subject) values (${alex?.id}, ${ISSUER}, 'alex-password')`,
      ),
    ).rejects.toMatchObject({ constraint: 'sign_in_method_pkey' });
  });

  it('getUser returns null for an unknown id', async () => {
    expect(await identity.getUser('0190d4a2-0000-7000-8000-00000000ffff')).toBeNull();
  });

  it('setDisplayName stores a trimmed name, refuses an empty or long one, and onlyIfEmpty keeps an existing name', async () => {
    const user = await identity.upsertUserFromIdToken(
      token({ subject: 'hana-1', email: 'hana@example.com', displayName: null }),
    );
    await identity.setDisplayName(user.id, '  Hana Owner ', { onlyIfEmpty: true });
    expect((await identity.getUser(user.id))?.displayName).toBe('Hana Owner');
    await identity.setDisplayName(user.id, 'Someone Else', { onlyIfEmpty: true });
    expect((await identity.getUser(user.id))?.displayName).toBe('Hana Owner');
    await identity.setDisplayName(user.id, 'Hana O.');
    expect((await identity.getUser(user.id))?.displayName).toBe('Hana O.');
    await expect(identity.setDisplayName(user.id, '   ')).rejects.toThrow(IdentityError);
    await expect(identity.setDisplayName(user.id, 'x'.repeat(121))).rejects.toThrow(IdentityError);
  });
});

// AIV-P1-398: "Sign out everywhere" and a password reset revoke sessions through identity.user.sessions_valid_after,
// which the web app's session check compares with each token's sign-in time (apps/web/src/server/auth.ts sessionAlive).
describe('revokeSessions', () => {
  it('stores the revocation time from the injected clock, per user, as the app role', async () => {
    const user = await identity.upsertUserFromIdToken(token({ subject: 'rhea-revoke', email: 'rhea@example.com' }));
    const other = await identity.upsertUserFromIdToken(token({ subject: 'omar-revoke', email: 'omar@example.com' }));
    expect(await identity.sessionsValidAfter(user.id)).toBeNull();
    const first = new Date('2026-12-08T10:00:00.250Z');
    await createIdentity(app, { trustedIssuer: ISSUER, now: () => first }).revokeSessions(user.id);
    expect(await identity.sessionsValidAfter(user.id)).toEqual(first);
    // A later revocation moves it forward; another user's sessions are untouched.
    const later = new Date('2026-12-08T11:00:00Z');
    await createIdentity(app, { trustedIssuer: ISSUER, now: () => later }).revokeSessions(user.id);
    expect(await identity.sessionsValidAfter(user.id)).toEqual(later);
    expect(await identity.sessionsValidAfter(other.id)).toBeNull();
  });

  it('an unknown user has no revocation', async () => {
    expect(await identity.sessionsValidAfter('0190d4a2-0000-7000-8000-00000000ffff')).toBeNull();
  });
});

// AIV-P2-201: last active is written sparingly, by one guarded update.
const at = (time: string) =>
  createIdentity(app, { trustedIssuer: ISSUER, now: () => new Date(`2026-12-26T${time}:00.000Z`) });

describe('markActive', () => {
  // SAFETY: mutation check: removed the `or(isNull(…), lte(user.lastActiveAt, before))` guard from markActive -> this test failed (10:02 moved the time)
  it('Scenario: Last active is written sparingly: 10:00 stays through 10:02, and 10:06 moves it', async () => {
    const rania = await identity.upsertUserFromIdToken(
      token({ subject: 'rania-active', email: 'rania.k@example.com' }),
    );
    const tom = await identity.upsertUserFromIdToken(token({ subject: 'tom-active', email: 'tom.b@example.com' }));
    expect(await identity.lastActive([rania.id, tom.id])).toEqual(new Map());
    await at('10:00').markActive(rania.id);
    await at('10:02').markActive(rania.id);
    expect(await identity.lastActive([rania.id])).toEqual(new Map([[rania.id, new Date('2026-12-26T10:00:00.000Z')]]));
    await at('10:06').markActive(rania.id);
    // Only her own row moved; someone never seen is absent.
    expect(await identity.lastActive([rania.id, tom.id])).toEqual(
      new Map([[rania.id, new Date('2026-12-26T10:06:00.000Z')]]),
    );
  });
});

describe('emailExists', () => {
  it('AIV-P1-531: true for a stored address in any case or padding, false for an unknown one', async () => {
    await identity.upsertUserFromIdToken(token({ subject: 'exists-1', email: 'known@example.com' }));
    expect(await identity.emailExists('  Known@Example.com ')).toBe(true);
    expect(await identity.emailExists('nobody@example.com')).toBe(false);
  });
});

// AIV-P2-187: the operator list and a member an operator names are found by email.
describe('findUsersByEmails', () => {
  it('returns the users who have any of the emails, whatever their case, and nobody for an unused one', async () => {
    const pia = await identity.upsertUserFromIdToken(token({ subject: 'find-pia', email: 'pia.platform@example.com' }));
    const found = await identity.findUsersByEmails([' Pia.Platform@Example.com ', 'nobody@example.com']);
    expect(found.map((u) => u.id)).toEqual([pia.id]);
    expect(await identity.findUsersByEmails([])).toEqual([]);
  });
});
