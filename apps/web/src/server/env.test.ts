import { describe, expect, it, vi } from 'vitest';
import { parseWebEnv } from './env';

const warn = vi.hoisted(() => vi.fn());
vi.mock('@credalent/observability', () => ({ log: { warn } }));

const valid = {
  APP_ENV: 'dev',
  DATABASE_URL: 'postgres://aivera_app@db.example:5432/aivera',
  COMMIT_SHA: 'abc1234',
  AUTH_URL: 'https://app.credalent.example',
};
const missing = () => parseWebEnv({ ...valid, DATABASE_URL: undefined, COMMIT_SHA: 'secret-looking-value' });
const pilotYes = () => parseWebEnv({ ...valid, PILOT_MODE: 'yes' });
const malformed = () => parseWebEnv({ ...valid, DATABASE_URL: 'https://user:hunter2@db.example', APP_ENV: 'staging' });

describe('parseWebEnv', () => {
  it('returns typed configuration when every variable is valid', () => {
    expect(parseWebEnv(valid)).toEqual({
      ...valid,
      MALWARE_SCANNING: 'on',
      CV_PARSE_STUCK_MINUTES: 10,
      NEEDS_YOU_SUMMARY: 'off',
      ADMIN_SECOND_FACTOR: 'on',
      AZURE_STORAGE_EMULATOR: 'off',
      OAUTH_TEST_CLIENT: 'off',
      OUTBOUND: 'off',
      AI_LIGHT_DEPLOYMENT: 'off',
      PILOT_MODE: 'on',
      MAINTENANCE: 'off',
      TRUSTED_PROXY_HOPS: 0,
      auth: null,
      candidateAuth: null,
      platformOperators: new Set(),
    });
  });

  // SAFETY: mutation check: appended JSON.stringify(source) to the error -> both "without echoing" tests failed
  it('names a missing variable and does not print the values it did get', () => {
    expect(missing).toThrow('missing or invalid: DATABASE_URL');
    expect(missing).not.toThrow(/secret-looking-value|abc1234|dev/);
  });

  it('names a malformed variable without echoing it', () => {
    expect(malformed).toThrow(/missing or invalid: (DATABASE_URL, APP_ENV|APP_ENV, DATABASE_URL)$/);
    expect(malformed).not.toThrow(/hunter2|staging/);
  });

  it('takes the minutes a CV may wait for its read, whole and at least one (AIV-P1-705)', () => {
    expect(parseWebEnv({ ...valid, CV_PARSE_STUCK_MINUTES: '25' }).CV_PARSE_STUCK_MINUTES).toBe(25);
    for (const bad of ['0', 'soon', '1.5'])
      expect(() => parseWebEnv({ ...valid, CV_PARSE_STUCK_MINUTES: bad })).toThrow('CV_PARSE_STUCK_MINUTES');
  });

  it('requires COMMIT_SHA outside local and defaults it locally', () => {
    expect(() => parseWebEnv({ ...valid, COMMIT_SHA: undefined })).toThrow('missing or invalid: COMMIT_SHA');
    expect(parseWebEnv({ ...valid, APP_ENV: 'local', COMMIT_SHA: undefined }).COMMIT_SHA).toBe('local');
  });
});

describe('parseWebEnv malware scanning (AIV-P0-016)', () => {
  // SAFETY: mutation check: removed the MALWARE_SCANNING refine -> this test failed (pilot and prod started with it off)
  it.each(['pilot', 'prod'])('%s refuses to start with MALWARE_SCANNING=off', (APP_ENV) => {
    expect(() => parseWebEnv({ ...valid, APP_ENV, MALWARE_SCANNING: 'off' })).toThrow(
      'missing or invalid: MALWARE_SCANNING',
    );
  });

  it.each(['local', 'dev', 'test'])('%s may turn it off; unset, it is on', (APP_ENV) => {
    expect(parseWebEnv({ ...valid, APP_ENV, MALWARE_SCANNING: 'off' }).MALWARE_SCANNING).toBe('off');
    expect(parseWebEnv({ ...valid, APP_ENV }).MALWARE_SCANNING).toBe('on');
  });
});

describe('Scenario Outline: The storage emulator is refused outside local (AIV-P1-214)', () => {
  const emulator = { AZURE_STORAGE_EMULATOR: 'on', AZURE_STORAGE_BLOB_URL: 'http://127.0.0.1:10000/devstoreaccount1' };

  it('local starts with it on', () => {
    expect(parseWebEnv({ ...valid, ...emulator, APP_ENV: 'local' }).AZURE_STORAGE_EMULATOR).toBe('on');
    expect(parseWebEnv(valid).AZURE_STORAGE_EMULATOR).toBe('off');
  });

  // SAFETY: mutation check: removed the AZURE_STORAGE_EMULATOR refine -> this test failed (dev started with it on)
  it.each(['dev', 'test', 'pilot', 'prod'])('%s refuses to start, naming AZURE_STORAGE_EMULATOR', (APP_ENV) => {
    expect(() => parseWebEnv({ ...valid, ...emulator, APP_ENV })).toThrow(
      /missing or invalid: .*AZURE_STORAGE_EMULATOR/,
    );
  });

  // SAFETY: mutation check: removed the http AZURE_STORAGE_BLOB_URL refine -> this test failed (http storage accepted);
  // read the scheme with startsWith('http:') -> the HTTP:// case failed
  it.each(['http://127.0.0.1:10000/devstoreaccount1', 'HTTP://127.0.0.1:10000/devstoreaccount1'])(
    'refuses an http storage URL unless the emulator is on: %s',
    (AZURE_STORAGE_BLOB_URL) => {
      expect(() => parseWebEnv({ ...valid, AZURE_STORAGE_BLOB_URL })).toThrow(
        'missing or invalid: AZURE_STORAGE_BLOB_URL',
      );
    },
  );

  it('accepts an https storage URL with the emulator off', () => {
    expect(parseWebEnv({ ...valid, AZURE_STORAGE_BLOB_URL: 'https://st.blob.core.windows.net' })).toBeTruthy();
  });
});

describe('parseWebEnv OAuth test client (AIV-P1-224)', () => {
  // SAFETY: mutation check: removed the OAUTH_TEST_CLIENT refine -> this test failed (dev started with it on)
  it.each(['dev', 'test', 'pilot', 'prod'])('%s refuses to start with OAUTH_TEST_CLIENT=on', (APP_ENV) => {
    expect(() =>
      parseWebEnv({ ...valid, APP_ENV, AUTH_URL: 'https://app.credalent.example', OAUTH_TEST_CLIENT: 'on' }),
    ).toThrow('missing or invalid: OAUTH_TEST_CLIENT');
  });

  it('local may turn it on; unset, it is off', () => {
    expect(parseWebEnv({ ...valid, APP_ENV: 'local', OAUTH_TEST_CLIENT: 'on' }).OAUTH_TEST_CLIENT).toBe('on');
    expect(parseWebEnv(valid).OAUTH_TEST_CLIENT).toBe('off');
  });
});

describe('parseWebEnv outbound (AIV-P1-165)', () => {
  it('is off unless set, and on needs the email key and public origin', () => {
    expect(parseWebEnv(valid).OUTBOUND).toBe('off');
    expect(() => parseWebEnv({ ...valid, OUTBOUND: 'on' })).toThrow('missing or invalid: OUTBOUND');
    const email = { NOTIFICATIONS_ENCRYPTION_KEY: 'key', AUTH_URL: 'https://app.credalent.example' };
    expect(parseWebEnv({ ...valid, ...email, OUTBOUND: 'on' }).OUTBOUND).toBe('on');
  });
});

describe('parseWebEnv delete-link keys (AIV-P1-408)', () => {
  const email = { NOTIFICATIONS_ENCRYPTION_KEY: 'key', AUTH_URL: 'https://app.credalent.example' };
  const keys = `2:${Buffer.alloc(32, 2).toString('base64')},1:${Buffer.alloc(32, 1).toString('base64')}`;

  // SAFETY: mutation check: removed the DELETE_LINK_KEYS refine -> this test failed (pilot signed links with the fallback)
  it.each(['pilot', 'prod'])('%s refuses to start with the email key but no delete-link keys', (APP_ENV) => {
    const pilot = { ...valid, ...auth, ...email, APP_ENV, PILOT_MODE: 'on' };
    expect(() => parseWebEnv(pilot)).toThrow('missing or invalid: DELETE_LINK_KEYS');
    expect(parseWebEnv({ ...pilot, DELETE_LINK_KEYS: keys }).DELETE_LINK_KEYS).toBe(keys);
  });

  it('local and dev may leave them unset; a malformed list is refused without its value', () => {
    expect(parseWebEnv({ ...valid, ...email }).DELETE_LINK_KEYS).toBeUndefined();
    const bad = () => parseWebEnv({ ...valid, DELETE_LINK_KEYS: 'secret-value' });
    expect(bad).toThrow('missing or invalid: DELETE_LINK_KEYS');
    expect(bad).not.toThrow(/secret-value/);
    // A version is one byte: 255 is the last.
    const key = `${'k'.repeat(43)}=`;
    expect(parseWebEnv({ ...valid, DELETE_LINK_KEYS: `255:${key}` }).DELETE_LINK_KEYS).toBe(`255:${key}`);
    expect(() => parseWebEnv({ ...valid, DELETE_LINK_KEYS: `256:${key}` })).toThrow('DELETE_LINK_KEYS');
  });
});

describe('parseWebEnv pilot mode (AIV-P2-094)', () => {
  // SAFETY: mutation check: PILOT_MODE default 'on' -> 'off' -> this test failed
  it('is on when unset, so the candidate site stays shut (fails closed)', () => {
    expect(parseWebEnv(valid).PILOT_MODE).toBe('on');
  });

  it.each(['on', 'off'] as const)('takes %s', (PILOT_MODE) => {
    expect(parseWebEnv({ ...valid, PILOT_MODE }).PILOT_MODE).toBe(PILOT_MODE);
  });

  it('refuses to start on any other value, naming PILOT_MODE and not the value', () => {
    expect(pilotYes).toThrow(/missing or invalid: PILOT_MODE$/);
    expect(pilotYes).not.toThrow(/yes/);
  });
});

const TENANT = '0190d4a2-0000-7000-8000-0000000000aa';
const auth = {
  AUTH_SECRET: 'a'.repeat(32),
  AUTH_ENTRA_TENANT_SUBDOMAIN: 'aiverarecruiters',
  AUTH_ENTRA_TENANT_ID: TENANT,
  AUTH_ENTRA_CLIENT_ID: 'client-id',
  AUTH_ENTRA_CLIENT_SECRET: 'client-secret-value',
};
const partial = () => parseWebEnv({ ...valid, ...auth, AUTH_ENTRA_TENANT_ID: undefined });
const mock = { ...auth, AUTH_ENTRA_TENANT_SUBDOMAIN: undefined, AUTH_ENTRA_TENANT_ID: undefined };

describe('parseWebEnv sign-in settings (AIV-P0-009)', () => {
  it('derives the External ID issuer and metadata address from the tenant subdomain and id', () => {
    expect(parseWebEnv({ ...valid, ...auth }).auth).toEqual({
      secret: [auth.AUTH_SECRET],
      clientId: 'client-id',
      clientSecret: 'client-secret-value',
      issuer: `https://${TENANT}.ciamlogin.com/${TENANT}/v2.0`,
      discovery: `https://aiverarecruiters.ciamlogin.com/${TENANT}/v2.0/.well-known/openid-configuration`,
      google: null,
    });
  });

  it('lets local and dev run without sign-in until the tenant exists', () => {
    expect(parseWebEnv(valid).auth).toBeNull();
  });

  it('refuses a partial sign-in configuration, naming what is missing and never the secret', () => {
    expect(partial).toThrow('missing or invalid: AUTH_ENTRA_TENANT_ID');
    expect(partial).not.toThrow(/client-secret-value/);
  });

  it.each(['pilot', 'prod'])('requires sign-in in %s', (APP_ENV) => {
    expect(() => parseWebEnv({ ...valid, APP_ENV })).toThrow(/AUTH_SECRET.*AUTH_ENTRA_TENANT_ID/);
  });

  // Scenario: AUTH_URL is required outside local (AIV-P2-060, AIV-P1-401).
  // SAFETY: mutation check: removed the AUTH_URL refine -> this test failed (every environment started without it)
  // SAFETY: mutation check: limited the refine to pilot and prod -> this test failed (dev and test started without it)
  // SAFETY: mutation check: accepted any AUTH_URL scheme outside local -> this test failed (http was accepted)
  it.each(['dev', 'test', 'pilot', 'prod'])(
    '%s refuses to start without AUTH_URL, naming it and no secret value',
    (APP_ENV) => {
      const start = () => parseWebEnv({ ...valid, ...auth, APP_ENV, AUTH_URL: undefined });
      expect(start).toThrow('missing or invalid: AUTH_URL');
      // An http origin would send the session cookie's callbacks in the clear.
      expect(() => parseWebEnv({ ...valid, ...auth, APP_ENV, AUTH_URL: 'http://app.credalent.example' })).toThrow(
        'missing or invalid: AUTH_URL',
      );
      expect(start).not.toThrow(/client-secret-value|aaaa/);
      expect(parseWebEnv({ ...valid, ...auth, APP_ENV, AUTH_URL: 'https://app.credalent.example' }).AUTH_URL).toBe(
        'https://app.credalent.example',
      );
    },
  );

  it('accepts a mocked issuer in place of the tenant only locally', () => {
    const local = parseWebEnv({ ...valid, ...mock, APP_ENV: 'local', AUTH_ENTRA_ISSUER: 'http://localhost:3299' });
    expect(local.auth).toMatchObject({
      issuer: 'http://localhost:3299',
      discovery: 'http://localhost:3299/.well-known/openid-configuration',
    });
    expect(() => parseWebEnv({ ...valid, ...auth, AUTH_ENTRA_ISSUER: 'http://localhost:3299' })).toThrow(
      'missing or invalid: AUTH_ENTRA_ISSUER',
    );
  });
});

const candidate = {
  AUTH_ENTRA_CANDIDATE_CLIENT_ID: 'candidate-id',
  AUTH_ENTRA_CANDIDATE_CLIENT_SECRET: 'candidate-secret',
};
const google = { AUTH_GOOGLE_CLIENT_ID: 'google-id', AUTH_GOOGLE_CLIENT_SECRET: 'google-secret-value' };

// AIV-P1-772: the owner's switch for the auth_time check.
// SAFETY: mutation check: dropped requireAuthTime from the auth settings -> this test failed
it('turns the auth_time check on for both sides only when AUTH_ENTRA_REQUIRE_AUTH_TIME is 1', () => {
  const on = parseWebEnv({ ...valid, ...auth, ...candidate, AUTH_ENTRA_REQUIRE_AUTH_TIME: '1' });
  expect([on.auth?.requireAuthTime, on.candidateAuth?.requireAuthTime]).toEqual([true, true]);
  expect(parseWebEnv({ ...valid, ...auth }).auth).not.toHaveProperty('requireAuthTime');
  expect(() => parseWebEnv({ ...valid, ...auth, AUTH_ENTRA_REQUIRE_AUTH_TIME: 'true' })).toThrow(
    'missing or invalid: AUTH_ENTRA_REQUIRE_AUTH_TIME',
  );
});

describe('parseWebEnv Google sign-in settings (AIV-P0-928)', () => {
  it('adds Google to the recruiter sign-in when both values are set', () => {
    expect(parseWebEnv({ ...valid, ...auth, ...google }).auth?.google).toEqual({
      clientId: 'google-id',
      clientSecret: 'google-secret-value',
      issuer: undefined,
    });
  });

  // SAFETY: mutation check: removed `google: null` from candidateAuth -> this test failed
  it('never adds Google to the candidate side', () => {
    expect(parseWebEnv({ ...valid, ...auth, ...google, ...candidate }).candidateAuth?.google).toBeNull();
  });

  it('is all or nothing, naming only what is missing and never the secret', () => {
    const halfGoogle = { ...valid, ...auth, AUTH_GOOGLE_CLIENT_SECRET: 'google-secret-value' };
    expect(() => parseWebEnv(halfGoogle)).toThrow('missing or invalid: AUTH_GOOGLE_CLIENT_ID');
    expect(() => parseWebEnv(halfGoogle)).not.toThrow(/google-secret-value/);
  });

  it('accepts a mocked Google issuer only locally', () => {
    const issuer = { AUTH_GOOGLE_ISSUER: 'http://localhost:3299' };
    expect(parseWebEnv({ ...valid, ...auth, ...google, ...issuer, APP_ENV: 'local' }).auth?.google?.issuer).toBe(
      'http://localhost:3299',
    );
    expect(() => parseWebEnv({ ...valid, ...auth, ...google, ...issuer })).toThrow(
      'missing or invalid: AUTH_GOOGLE_ISSUER',
    );
  });
});

const half = () => parseWebEnv({ ...valid, ...auth, AUTH_ENTRA_CANDIDATE_CLIENT_SECRET: 'candidate-secret' });

describe('parseWebEnv Microsoft Teams settings (AIV-P1-198)', () => {
  const teams = {
    TEAMS_CLIENT_ID: '0190d4a2-0000-7000-8000-00000000c1d0',
    TEAMS_CLIENT_SECRET: 'teams-secret-value',
    TEAMS_TOKEN_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64'),
  };

  it('all three or none: without them the app starts as before', () => {
    expect(parseWebEnv({ ...valid, ...teams })).toMatchObject(teams);
    expect(parseWebEnv(valid).TEAMS_CLIENT_ID).toBeUndefined();
  });

  it.each(Object.keys(teams))('without %s alone, startup names it and no value', (key) => {
    const parse = () => parseWebEnv({ ...valid, ...teams, [key]: undefined });
    expect(parse).toThrow(`missing or invalid: ${key}`);
    expect(parse).not.toThrow('teams-secret-value');
  });

  it('a key that is not 32 bytes in base64 is refused', () => {
    expect(() => parseWebEnv({ ...valid, ...teams, TEAMS_TOKEN_ENCRYPTION_KEY: 'short' })).toThrow(
      'missing or invalid: TEAMS_TOKEN_ENCRYPTION_KEY',
    );
  });
});

describe('parseWebEnv candidate sign-in settings (AIV-P0-011)', () => {
  it('uses the same tenant and session secret with the candidate app registration', () => {
    const parsed = parseWebEnv({ ...valid, ...auth, ...candidate });
    expect(parsed.candidateAuth).toEqual({
      ...parsed.auth,
      clientId: 'candidate-id',
      clientSecret: 'candidate-secret',
      google: null,
    });
  });

  it('runs without candidate sign-in while the recruiter side is configured', () => {
    expect(parseWebEnv({ ...valid, ...auth }).candidateAuth).toBeNull();
  });

  it('is all or nothing, naming only what is missing and never the secret', () => {
    expect(half).toThrow(/missing or invalid: AUTH_ENTRA_CANDIDATE_CLIENT_ID$/);
    expect(half).not.toThrow(/candidate-secret/);
  });

  // Scenario: Recruiter and candidate secrets differ (AIV-P1-399).
  // SAFETY: mutation check: candidate secret reused for recruiter side -> cross-side-session-rejected test failed
  it('cross-side-session-rejected: the candidate side has its own secret list, needed in the pilot and production', () => {
    const own = 'c'.repeat(32);
    expect(parseWebEnv({ ...valid, ...auth, ...candidate, CANDIDATE_AUTH_SECRET: own }).candidateAuth?.secret).toEqual([
      own,
    ]);
    for (const APP_ENV of ['pilot', 'prod'])
      expect(() =>
        parseWebEnv({ ...valid, ...auth, ...candidate, APP_ENV, AUTH_URL: 'https://app.credalent.example' }),
      ).toThrow(/CANDIDATE_AUTH_SECRET/);
  });

  it('needs the tenant and session secret it shares with the recruiter side', () => {
    expect(() => parseWebEnv({ ...valid, ...candidate })).toThrow(/AUTH_SECRET.*AUTH_ENTRA_TENANT_ID$/);
  });
});

// AIV-P2-035 Background and "The console fails closed without a valid operator list" (ADR-012). Synthetic operators.
const operators = (value: string | undefined) =>
  parseWebEnv({ ...valid, PLATFORM_OPERATOR_EMAILS: value }).platformOperators;

describe('PLATFORM_OPERATOR_EMAILS', () => {
  it('holds each listed email lower-cased and trimmed', () => {
    expect(operators('pia.platform@example.com, Theo.Platform@example.com')).toEqual(
      new Set(['pia.platform@example.com', 'theo.platform@example.com']),
    );
    expect(warn).not.toHaveBeenCalled();
  });

  // SAFETY: mutation check: piped the list into z.array(z.string()) instead of z.array(z.email()).min(1) -> the malformed,
  // bad-entry and trailing-comma cases failed
  it.each([
    ['unset', undefined],
    ['empty', ''],
    ['blank', '  '],
    ['malformed', 'not-an-email,,'],
    ['one bad entry among good ones', 'pia.platform@example.com,theo.platform'],
    ['a trailing comma', 'pia.platform@example.com,'],
  ])('%s means nobody is an operator, and the app still starts', (_case, value) => {
    expect(operators(value)).toEqual(new Set());
  });

  it('logs an invalid list without its value', () => {
    warn.mockClear();
    operators('pia.platform@example.com,theo.platform');
    expect(warn).toHaveBeenCalledOnce();
    expect(JSON.stringify(warn.mock.calls)).toContain('platform operator config invalid');
    expect(JSON.stringify(warn.mock.calls)).not.toMatch(/pia|theo/);
  });
});

// Scenario: Secret rotation keeps sessions alive (AIV-P1-399): AUTH_SECRET is "new,old".
const [fresh, old] = ['n'.repeat(32), 'o'.repeat(32)];
const shortEntry = () => parseWebEnv({ ...valid, ...auth, AUTH_SECRET: `${fresh},short` });
describe('session secret lists', () => {
  it('keeps every secret in order, the newest first', () => {
    expect(parseWebEnv({ ...valid, ...auth, AUTH_SECRET: `${fresh}, ${old}` }).auth?.secret).toEqual([fresh, old]);
  });

  it('refuses a short entry, naming the variable and never the value', () => {
    expect(shortEntry).toThrow(/AUTH_SECRET/);
    expect(shortEntry).not.toThrow(/nnnn|short/);
  });
});

describe('parseWebEnv admin second factor (AIV-P1-396)', () => {
  // SAFETY: mutation check: removed the ADMIN_SECOND_FACTOR refine -> this test failed (pilot and prod started with it off)
  it.each(['pilot', 'prod'])('%s refuses to start with ADMIN_SECOND_FACTOR=off', (APP_ENV) => {
    expect(() => parseWebEnv({ ...valid, APP_ENV, ADMIN_SECOND_FACTOR: 'off' })).toThrow(
      'missing or invalid: ADMIN_SECOND_FACTOR',
    );
  });

  it.each(['local', 'dev', 'test'])('%s may turn it off; unset, it is on', (APP_ENV) => {
    expect(parseWebEnv({ ...valid, APP_ENV, ADMIN_SECOND_FACTOR: 'off' }).ADMIN_SECOND_FACTOR).toBe('off');
    expect(parseWebEnv({ ...valid, APP_ENV }).ADMIN_SECOND_FACTOR).toBe('on');
  });
});
