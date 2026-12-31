import 'server-only';
import { log } from '@credalent/observability';
import { operatorEmailsOf } from '@credalent/ops';
import { z } from 'zod';

// Runtime configuration (AIV-P0-007). In Azure, Container Apps fills these from plain settings and Key Vault
// references; locally from the repo-root .env.local. Add a variable here in the ticket that first reads it.
const AUTH_KEYS = [
  'AUTH_SECRET',
  'AUTH_ENTRA_TENANT_SUBDOMAIN',
  'AUTH_ENTRA_TENANT_ID',
  'AUTH_ENTRA_CLIENT_ID',
  'AUTH_ENTRA_CLIENT_SECRET',
  'AUTH_ENTRA_ISSUER',
  'AUTH_ENTRA_CANDIDATE_CLIENT_ID',
  'AUTH_ENTRA_CANDIDATE_CLIENT_SECRET',
  'AUTH_GOOGLE_CLIENT_ID',
  'AUTH_GOOGLE_CLIENT_SECRET',
  'AUTH_GOOGLE_ISSUER',
] as const;
const CANDIDATE_KEYS = ['AUTH_ENTRA_CANDIDATE_CLIENT_ID', 'AUTH_ENTRA_CANDIDATE_CLIENT_SECRET'] as const;
const GOOGLE_KEYS = ['AUTH_GOOGLE_CLIENT_ID', 'AUTH_GOOGLE_CLIENT_SECRET'] as const;

// AIV-P1-399: a session secret is a comma-separated list, the newest first: sessions are sealed with the first and opened
// with any, so a new secret can go in front of the old one and no one is signed out. Each at least 32 characters.
const secretList = z
  .string()
  .transform((value) => value.split(',').map((secret) => secret.trim()))
  .pipe(z.array(z.string().min(32)).min(1));

/**
 * The operator emails, or none when unset, empty or invalid (fails closed, and the app still starts). An invalid list
 * is logged without its value: it holds the operators' emails (AGENTS.md 1.2). Exported for its test.
 */
export function parseOperatorEmails(value: string | undefined): ReadonlySet<string> {
  const emails = operatorEmailsOf(value);
  if (emails) return emails;
  log.warn({ area: 'ops' }, 'platform operator config invalid');
  return new Set();
}

const webEnvSchema = z
  .object({
    APP_ENV: z.enum(['local', 'dev', 'test', 'pilot', 'prod']),
    DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
    COMMIT_SHA: z.string().min(1).optional(),
    APPLICATIONINSIGHTS_CONNECTION_STRING: z.string().min(1).optional(),
    // Recruiter sign-in on the Entra External ID tenant (AIV-P0-009, docs/runbooks/recruiter-sign-in.md).
    AUTH_SECRET: secretList.optional(),
    // AIV-P1-399: the candidate side's own session secret list, so one leaked secret opens one side only. Required in the
    // pilot and production when candidate sign-in is configured; elsewhere the candidate side falls back to AUTH_SECRET.
    CANDIDATE_AUTH_SECRET: secretList.optional(),
    AUTH_ENTRA_TENANT_SUBDOMAIN: z
      .string()
      .regex(/^[a-z0-9-]+$/i)
      .optional(),
    AUTH_ENTRA_TENANT_ID: z.uuid().optional(),
    AUTH_ENTRA_CLIENT_ID: z.string().min(1).optional(),
    AUTH_ENTRA_CLIENT_SECRET: z.string().min(1).optional(),
    // Local only: the mocked provider of the end-to-end tests, in place of the tenant subdomain and id.
    AUTH_ENTRA_ISSUER: z.url({ protocol: /^https?$/ }).optional(),
    // AIV-P1-396: the `acr` value the tenant's Conditional Access sets after a second factor, when its ID token does not
    // list "mfa" in `amr` (docs/runbooks/operator-console.md). Unset, only `amr` counts.
    AUTH_ENTRA_MFA_ACR: z.string().min(1).optional(),
    // AIV-P1-772: "1" signs a person in at the tenant only when its ID token's `auth_time` is from this attempt, on both
    // sides. Unset, the verdict is only logged. Turn it on once the tenant sends the claim
    // (docs/runbooks/recruiter-sign-in.md, owner step), or nobody can sign in there.
    AUTH_ENTRA_REQUIRE_AUTH_TIME: z.literal('1').optional(),
    // Candidate sign-in (AIV-P0-011, docs/runbooks/candidate-sign-in.md): the same tenant and session secret, the
    // candidate app registration. Needs the recruiter settings too; optional everywhere until the candidate site ships.
    AUTH_ENTRA_CANDIDATE_CLIENT_ID: z.string().min(1).optional(),
    AUTH_ENTRA_CANDIDATE_CLIENT_SECRET: z.string().min(1).optional(),
    // Recruiter "Continue with Google" straight to Google (AIV-P0-928): the tenant cannot create Google users. Unset, the
    // button is hidden. AUTH_GOOGLE_ISSUER is local only: the end-to-end tests' mocked provider.
    AUTH_GOOGLE_CLIENT_ID: z.string().min(1).optional(),
    AUTH_GOOGLE_CLIENT_SECRET: z.string().min(1).optional(),
    AUTH_GOOGLE_ISSUER: z.url({ protocol: /^https?$/ }).optional(),
    // Never refuses to start: a bad list means no operators (parseOperatorEmails).
    PLATFORM_OPERATOR_EMAILS: z.string().optional(),
    // The ACS delivery-report webhook's credentials (AIV-P0-017, AIV-P1-416, server/webhookAuth.ts): the header secret
    // (Key Vault acs-webhook-key, `current` or `current,previous`), and for Event Grid's Microsoft Entra token its
    // tenant, audience and calling application. None set, the webhook answers 404.
    ACS_WEBHOOK_KEY: z
      .string()
      .refine((value) => value.split(',').every((secret) => secret.length >= 32))
      .optional(),
    ACS_WEBHOOK_TENANT_ID: z.string().optional(),
    ACS_WEBHOOK_AUDIENCE: z.string().optional(),
    ACS_WEBHOOK_CALLER_ID: z.string().optional(),
    // Email (AIV-P0-017, AIV-P1-003): the send log's column key (Key Vault notifications-encryption-key) and the public
    // origin for links in emails (also read by Auth.js; set on Azure in infra/modules/web.bicep). Unset, no email can be
    // queued, so nothing that sends one (an invitation) can be done.
    NOTIFICATIONS_ENCRYPTION_KEY: z.string().min(1).optional(),
    // AIV-P1-408: the delete-data links' own keys (Key Vault delete-link-keys): `<version>:<base64 32 bytes>`, comma-
    // separated, current first, then the previous one. Unset, a key derived from the column key signs them (not in the
    // pilot or production, below).
    DELETE_LINK_KEYS: z
      .string()
      // A version is 0 to 255 (one byte of the link).
      .regex(/^(?:25[0-5]|2[0-4]\d|1?\d?\d):[A-Za-z0-9+/]{43}=(?:,(?:25[0-5]|2[0-4]\d|1?\d?\d):[A-Za-z0-9+/]{43}=)*$/)
      .optional(),
    GITHUB_PROOF_CLIENT_ID: z.string().min(1).optional(),
    GITHUB_PROOF_CLIENT_SECRET: z.string().min(1).optional(),
    GITHUB_PROOF_MOCK_PORT: z
      .string()
      .regex(/^[1-9][0-9]{0,4}$/)
      .optional(),
    // Microsoft Teams (AIV-P1-198, ADR-020, docs/runbooks/microsoft-teams-app.md): Credalent's app registration and the key
    // (base64 of 32 bytes, Key Vault teams-token-encryption-key) that seals the refresh tokens; all three or none. Unset,
    // nobody can connect Teams and the Schedule dialog takes a pasted link only.
    TEAMS_CLIENT_ID: z.uuid().optional(),
    TEAMS_CLIENT_SECRET: z.string().min(1).optional(),
    TEAMS_TOKEN_ENCRYPTION_KEY: z
      .string()
      .regex(/^[A-Za-z0-9+/]{43}=$/)
      .optional(),
    // Outlook (AIV-P2-173, ADR-034, docs/runbooks/outlook-import.md): the key (base64 of 32 bytes, Key Vault
    // outlook-token-encryption-key) that seals the mail refresh tokens. It uses the Teams app registration above, so it
    // needs TEAMS_CLIENT_ID and TEAMS_CLIENT_SECRET; unset, Outlook reads "Not set up" and no mailbox is touched.
    OUTLOOK_TOKEN_ENCRYPTION_KEY: z
      .string()
      .regex(/^[A-Za-z0-9+/]{43}=$/)
      .optional(),
    // Candidate Plus (AIV-P4-004, docs/runbooks/plus-payments.md): Stripe's secret key and the webhook endpoint's signing
    // secret (Key Vault stripe-secret-key and stripe-webhook-secret). Without both, Plus cannot be bought.
    STRIPE_SECRET_KEY: z.string().min(1).optional(),
    STRIPE_WEBHOOK_SECRET: z.string().min(1).optional(),
    AUTH_URL: z.url({ protocol: /^https?$/ }).optional(),
    // AIV-P1-224: the end-to-end tests' stand-in MCP client (server/oauth.ts), whose metadata cannot be fetched from
    // localhost through the SSRF guard. Local only.
    OAUTH_TEST_CLIENT: z.enum(['on', 'off']).default('off'),
    // AIV-P1-165: whether anything leaves the app (an email, an invitation, a public job listing). Off unless set to on,
    // so the pilot sends nothing; the send tickets (P2) turn it on.
    OUTBOUND: z.enum(['on', 'off']).default('off'),
    // AIV-P2-182: the worker sends the 09:00 summary, so the emails it replaces are left to it. Set by the same Bicep
    // change on web and worker; unset, each of those emails goes alone, as before.
    NEEDS_YOU_SUMMARY: z.enum(['on', 'off']).default('off'),
    // `on` only where the gpt-light deployment exists and its tasks passed the live eval on it (infra/modules/ai.bicep,
    // AIV-P1-791); off, every task runs on gpt-main.
    AI_LIGHT_DEPLOYMENT: z.enum(['on', 'off']).default('off'),
    // AIV-P5-014: Credalent's own team inbox, where the website's "Tell us the role you need" goes. Unset (or OUTBOUND
    // off), the button is hidden and nothing is sent.
    // shortcut: not in infra/modules/web.bicep yet, so an Azure environment shows no button; add it as a parameter there
    // when the owner names the team inbox for dev.
    TEAM_INBOX: z.email().optional(),
    // AIV-P2-094: the recruiter pilot. On unless set to off, so a missing setting keeps the candidate site shut and no
    // price or plan shows (server/flags.ts).
    PILOT_MODE: z.enum(['on', 'off']).default('on'),
    // AIV-P1-347: on takes every page down behind the branded 503 (proxy.ts); only the probes keep answering. STATUS_URL is
    // the status page the 503 links to; unset, no link shows.
    MAINTENANCE: z.enum(['on', 'off']).default('off'),
    // AIV-P1-402 (server/client.ts): the proxies in front of the ingress whose X-Forwarded-For entries are trusted (1
    // behind Front Door), and that profile's id, without which a request is refused.
    TRUSTED_PROXY_HOPS: z.coerce.number().int().min(0).max(3).default(0),
    FRONT_DOOR_ID: z.string().optional(),
    STATUS_URL: z.url({ protocol: /^https$/ }).optional(),
    // Uploads (AIV-P0-016): the storage account's blob endpoint (infra/modules/storage.bicep); unset, no upload or
    // download is offered. MALWARE_SCANNING defaults on and the pilot and production refuse to start without it.
    // shortcut: malware scanning off in dev (synthetic data, owner decision 20 Nov 2026); the pilot sets MALWARE_SCANNING=on
    AZURE_STORAGE_BLOB_URL: z.url({ protocol: /^https?$/ }).optional(),
    MALWARE_SCANNING: z.enum(['on', 'off']).default('on'),
    // AIV-P1-705 (`cvParseStuckMinutes`): how long a CV waits for its read before it says "CV not read yet" with "Try again".
    CV_PARSE_STUCK_MINUTES: z.coerce.number().int().min(1).max(1440).default(10),
    // AIV-P1-396: `off` lifts the second-factor requirement for a workspace admin's Settings and admin-only actions (owner,
    // 18 Dec 2026: dev and test have no tenant MFA for recruiters); the operator console keeps its own. Pilot and prod refuse it.
    ADMIN_SECOND_FACTOR: z.enum(['on', 'off']).default('on'),
    // AIV-P1-214: Azurite in the end-to-end tests, signed with its development account (server/files.ts). Local only.
    AZURE_STORAGE_EMULATOR: z.enum(['on', 'off']).default('off'),
  })
  // Deployed environments must say which commit runs (health and the deploy smoke test rely on it).
  .refine((e) => e.APP_ENV === 'local' || e.COMMIT_SHA, { path: ['COMMIT_SHA'] })
  // SAFETY: an upload is never marked clean without Defender's scan where real candidate files live.
  .refine((e) => e.MALWARE_SCANNING === 'on' || ['local', 'dev', 'test'].includes(e.APP_ENV), {
    path: ['MALWARE_SCANNING'],
  })
  // SAFETY: an admin's second factor is never waived where real candidate data lives and the pilot's people sign in.
  .refine((e) => e.ADMIN_SECOND_FACTOR === 'on' || ['local', 'dev', 'test'].includes(e.APP_ENV), {
    path: ['ADMIN_SECOND_FACTOR'],
  })
  // SAFETY: storage is never signed with a shared key, nor reached over http, outside a developer's machine and CI.
  .refine((e) => e.AZURE_STORAGE_EMULATOR === 'off' || e.APP_ENV === 'local', { path: ['AZURE_STORAGE_EMULATOR'] })
  .refine(
    (e) =>
      !e.AZURE_STORAGE_BLOB_URL ||
      new URL(e.AZURE_STORAGE_BLOB_URL).protocol === 'https:' ||
      e.AZURE_STORAGE_EMULATOR === 'on',
    {
      path: ['AZURE_STORAGE_BLOB_URL'],
    },
  )
  // SAFETY: the test client's callback is never an allowed redirect outside a developer's machine and CI.
  .refine((e) => !e.GITHUB_PROOF_MOCK_PORT || e.APP_ENV === 'local', { path: ['GITHUB_PROOF_MOCK_PORT'] })
  .refine((e) => Boolean(e.GITHUB_PROOF_CLIENT_ID) === Boolean(e.GITHUB_PROOF_CLIENT_SECRET), {
    path: ['GITHUB_PROOF_CLIENT_ID'],
  })
  .superRefine((e, ctx) => {
    const teams = ['TEAMS_CLIENT_ID', 'TEAMS_CLIENT_SECRET', 'TEAMS_TOKEN_ENCRYPTION_KEY'] as const;
    if (teams.some((key) => e[key]))
      for (const key of teams) if (!e[key]) ctx.addIssue({ code: 'custom', path: [key], message: '' });
  })
  .refine((e) => !e.OUTLOOK_TOKEN_ENCRYPTION_KEY || (e.TEAMS_CLIENT_ID && e.TEAMS_CLIENT_SECRET), {
    path: ['OUTLOOK_TOKEN_ENCRYPTION_KEY'],
  })
  .refine((e) => e.OAUTH_TEST_CLIENT === 'off' || e.APP_ENV === 'local', { path: ['OAUTH_TEST_CLIENT'] })
  .refine((e) => e.DELETE_LINK_KEYS || !e.NOTIFICATIONS_ENCRYPTION_KEY || !['pilot', 'prod'].includes(e.APP_ENV), {
    path: ['DELETE_LINK_KEYS'],
  })
  // Sending on needs what every send needs, so no confirmed action goes through with its email silently dropped.
  .refine((e) => e.OUTBOUND === 'off' || (e.NOTIFICATIONS_ENCRYPTION_KEY && e.AUTH_URL), { path: ['OUTBOUND'] })
  // Auth.js trusts the request host (trustHost); every environment but a developer's machine pins the public origin
  // instead, so one run outside Bicep cannot build its sign-in URLs from the Host header (AIV-P1-401, S-26).
  .refine((e) => e.AUTH_URL?.startsWith('https://') || e.APP_ENV === 'local', {
    path: ['AUTH_URL'],
  })
  // Sign-in is all or nothing, and pilot and prod cannot run without it. Local and dev may run without it until the
  // tenant exists: then no session can be made, so every recruiter page redirects to /sign-in (fails closed).
  .superRefine((e, ctx) => {
    const missing = (key: (typeof AUTH_KEYS)[number]) => ctx.addIssue({ code: 'custom', path: [key], message: '' });
    if (e.AUTH_ENTRA_ISSUER && e.APP_ENV !== 'local') missing('AUTH_ENTRA_ISSUER');
    if (e.AUTH_GOOGLE_ISSUER && e.APP_ENV !== 'local') missing('AUTH_GOOGLE_ISSUER');
    if (!(e.APP_ENV === 'pilot' || e.APP_ENV === 'prod' || AUTH_KEYS.some((key) => e[key]))) return;
    const needed = ['AUTH_SECRET', 'AUTH_ENTRA_CLIENT_ID', 'AUTH_ENTRA_CLIENT_SECRET'] as const;
    const tenant = ['AUTH_ENTRA_TENANT_SUBDOMAIN', 'AUTH_ENTRA_TENANT_ID'] as const;
    for (const key of e.AUTH_ENTRA_ISSUER ? needed : [...needed, ...tenant]) if (!e[key]) missing(key);
    if (CANDIDATE_KEYS.some((key) => e[key])) for (const key of CANDIDATE_KEYS) if (!e[key]) missing(key);
    // shortcut: dev and test fall back to AUTH_SECRET for candidates (salted apart by the cookie name) until the owner
    // writes candidate-auth-secret; the pilot and production never share it.
    if (e.AUTH_ENTRA_CANDIDATE_CLIENT_ID && !e.CANDIDATE_AUTH_SECRET && (e.APP_ENV === 'pilot' || e.APP_ENV === 'prod'))
      ctx.addIssue({ code: 'custom', path: ['CANDIDATE_AUTH_SECRET'], message: '' });
    if (GOOGLE_KEYS.some((key) => e[key]) || e.AUTH_GOOGLE_ISSUER)
      for (const key of GOOGLE_KEYS) if (!e[key]) missing(key);
  })
  .transform(
    ({ AUTH_SECRET: secret, AUTH_ENTRA_CLIENT_ID: clientId, AUTH_ENTRA_CLIENT_SECRET: clientSecret, ...e }) => {
      const {
        AUTH_ENTRA_TENANT_SUBDOMAIN: subdomain,
        AUTH_ENTRA_TENANT_ID: tenantId,
        AUTH_ENTRA_ISSUER: mock,
        AUTH_ENTRA_MFA_ACR: mfaAcr,
        AUTH_ENTRA_REQUIRE_AUTH_TIME: requireAuthTime,
        AUTH_ENTRA_CANDIDATE_CLIENT_ID: candidateClientId,
        AUTH_ENTRA_CANDIDATE_CLIENT_SECRET: candidateClientSecret,
        CANDIDATE_AUTH_SECRET: candidateSecret,
        AUTH_GOOGLE_CLIENT_ID: googleClientId,
        AUTH_GOOGLE_CLIENT_SECRET: googleClientSecret,
        AUTH_GOOGLE_ISSUER: googleIssuer,
        PLATFORM_OPERATOR_EMAILS: operatorEmails,
        ...rest
      } = e;
      // External ID serves its metadata on the subdomain host but names the tenant-id host as the issuer.
      const discoveryBase = mock ?? (subdomain && tenantId && `https://${subdomain}.ciamlogin.com/${tenantId}/v2.0`);
      const auth =
        secret && clientId && clientSecret && discoveryBase
          ? {
              secret,
              clientId,
              clientSecret,
              issuer: mock ?? `https://${tenantId}.ciamlogin.com/${tenantId}/v2.0`,
              discovery: `${discoveryBase}/.well-known/openid-configuration`,
              ...(mfaAcr && { mfaAcr }),
              ...(requireAuthTime && { requireAuthTime: true }),
              google:
                googleClientId && googleClientSecret
                  ? { clientId: googleClientId, clientSecret: googleClientSecret, issuer: googleIssuer }
                  : null,
            }
          : null;
      return {
        ...rest,
        COMMIT_SHA: rest.COMMIT_SHA ?? 'local',
        auth,
        candidateAuth:
          auth && candidateClientId && candidateClientSecret
            ? // No Google on the candidate side: its redirect URI is not registered (AIV-P0-928 is recruiter only).
              {
                ...auth,
                secret: candidateSecret ?? auth.secret,
                clientId: candidateClientId,
                clientSecret: candidateClientSecret,
                google: null,
              }
            : null,
        platformOperators: parseOperatorEmails(operatorEmails),
      };
    },
  );

export type WebEnv = z.output<typeof webEnvSchema>;

/** Parses the environment, or throws an error that names the missing or invalid variables and never their values. */
export function parseWebEnv(source: Record<string, string | undefined>): WebEnv {
  const result = webEnvSchema.safeParse(source);
  if (result.success) return result.data;
  const names = [...new Set(result.error.issues.map((issue) => issue.path.join('.')))].join(', ');
  throw new Error(`Invalid configuration, missing or invalid: ${names}`);
}

let parsed: WebEnv | undefined;
export const env = (): WebEnv => (parsed ??= parseWebEnv(process.env));
