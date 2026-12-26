// The last crash's reference, in this tab's memory, for a request for help sent after it (AIV-P2-185). The reference is
// the digest the server log has; nothing of the error itself is kept.
let reference: string | null = null;

/** Null once a request carried it, so a later question does not. */
export function rememberError(digest: string | null): void {
  reference = digest;
}

export const lastError = () => reference;
