import 'server-only';

// Who is calling, as the proxies in front of the app tell it (AIV-P1-402). Read from process.env, not env(): every
// limiter calls this, and env.ts validates the same two settings at start.

/**
 * The caller's address, to rate-limit by. Every proxy appends the address it saw to X-Forwarded-For, so only the right
 * end is trustworthy and the rest is the client's to write. Behind Container Apps' ingress alone the last entry is the
 * client (TRUSTED_PROXY_HOPS 0); behind Front Door too it is the one before (1). A header too short for that is not
 * from our proxies.
 */
export function addressOf(headers: Pick<Headers, 'get'>): string {
  const hops = Number(process.env['TRUSTED_PROXY_HOPS'] ?? 0);
  const entries = headers.get('x-forwarded-for')?.split(',') ?? [];
  return entries.at(-1 - hops)?.trim() || 'unknown';
}

/** Whether the request passed our Front Door: its own profile id on the request. Always true where there is none. */
export function fromEdge(headers: Pick<Headers, 'get'>): boolean {
  const id = process.env['FRONT_DOOR_ID'];
  return !id || headers.get('x-azure-fdid') === id;
}
