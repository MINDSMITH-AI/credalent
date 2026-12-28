import 'server-only';
import { createHash, timingSafeEqual } from 'node:crypto';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { env } from './env';

// Who may post Event Grid delivery reports (AIV-P1-416). Two credentials, never one in the URL: a secret Event Grid
// adds as a header, and, once the owner registers an app for it, a Microsoft Entra token.

/** The header the subscription adds (infra/modules/communication.bicep). */
export const SECRET_HEADER = 'x-webhook-secret';

const digest = (value: string) => createHash('sha256').update(value).digest();
const same = (given: string, expected: string) => timingSafeEqual(digest(given), digest(expected));

let keys: { tenant: string; set: ReturnType<typeof createRemoteJWKSet> } | undefined;

/** A token from our tenant, for our audience, issued to the Event Grid application, not expired. */
async function entraToken(token: string): Promise<boolean> {
  const { ACS_WEBHOOK_TENANT_ID: tenant, ACS_WEBHOOK_AUDIENCE: audience, ACS_WEBHOOK_CALLER_ID: caller } = env();
  if (!tenant || !audience || !caller) return false;
  if (keys?.tenant !== tenant)
    keys = {
      tenant,
      set: createRemoteJWKSet(new URL(`https://login.microsoftonline.com/${tenant}/discovery/v2.0/keys`)),
    };
  try {
    const { payload } = await jwtVerify(token, keys.set, {
      algorithms: ['RS256'],
      audience,
      issuer: [`https://login.microsoftonline.com/${tenant}/v2.0`, `https://sts.windows.net/${tenant}/`],
      requiredClaims: ['exp'],
    });
    // v2 tokens name the calling application `azp`, v1 tokens `appid`.
    return (payload['azp'] ?? payload['appid']) === caller;
  } catch {
    return false;
  }
}

/** Whether delivery reports are set up at all: without a credential to check, the route does not exist. */
export const webhookOn = (): boolean => Boolean(env().ACS_WEBHOOK_KEY || env().ACS_WEBHOOK_AUDIENCE);

export async function webhookAllowed(headers: Headers): Promise<boolean> {
  const given = headers.get(SECRET_HEADER);
  // The current secret, then the previous one while Event Grid still sends it (docs/runbooks/delivery-reports.md).
  const secrets = env().ACS_WEBHOOK_KEY?.split(',') ?? [];
  if (given && secrets.some((secret) => same(given, secret))) return true;
  const bearer = /^Bearer (\S+)$/i.exec(headers.get('authorization') ?? '')?.[1];
  return bearer ? entraToken(bearer) : false;
}
