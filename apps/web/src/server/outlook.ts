import 'server-only';
import { createOutlook, createOutlookNotifications } from '@credalent/intake/composition';
import { env } from './env';
import { getIntake } from './intake';
import { getJobs } from './jobs';
import { getDb } from './db';
import { getAudit } from './operator';
import { getWorkspaces } from './workspace';

/** Where Microsoft returns to (AIV-P2-173), registered on the app registration for each environment's origin. */
export const OUTLOOK_CALLBACK = '/api/outlook/callback';
/** The PKCE verifier of the browser that chose "Connect Outlook", for the callback only. */
export const OUTLOOK_COOKIE = 'outlook-connect';

/** Undefined until the app registration and the key are set: the feature is off. */
export function outlookSettings() {
  const { AUTH_URL, TEAMS_CLIENT_ID, TEAMS_CLIENT_SECRET, OUTLOOK_TOKEN_ENCRYPTION_KEY } = env();
  if (!AUTH_URL || !TEAMS_CLIENT_ID || !TEAMS_CLIENT_SECRET || !OUTLOOK_TOKEN_ENCRYPTION_KEY) return undefined;
  return {
    clientId: TEAMS_CLIENT_ID,
    clientSecret: TEAMS_CLIENT_SECRET,
    encryptionKey: OUTLOOK_TOKEN_ENCRYPTION_KEY,
    callback: new URL(OUTLOOK_CALLBACK, AUTH_URL).href,
  };
}

let outlook: ReturnType<typeof createOutlook> | undefined;
/** The members' own Outlook; not `available` until the settings above are set. */
export const getOutlook = () =>
  (outlook ??= createOutlook({
    workspaces: getWorkspaces(),
    audit: getAudit(),
    jobs: getJobs(),
    // Resolved at the call: intake's file storage is only needed once mail is filed.
    intake: { setChannel: (ctx, input) => getIntake().setChannel(ctx, input) },
    settings: outlookSettings(),
  }));

/** Where Microsoft's change notifications are checked (AIV-P2-175); null while the feature is off. */
export function getOutlookNotifications() {
  const settings = outlookSettings();
  return settings ? createOutlookNotifications({ db: getDb(), encryptionKey: settings.encryptionKey }) : null;
}
