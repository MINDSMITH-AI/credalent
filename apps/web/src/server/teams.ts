import 'server-only';
import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import type { TeamsConnections } from '@credalent/interviews';
import { createTeamsConnections } from '@credalent/interviews/composition';
import { INTERVIEW_MINUTES } from '@credalent/notifications';
import { env } from './env';
import { getInterviews } from './interviews';
import { getJobs } from './jobs';
import { getAudit } from './operator';
import { getWorkspaces } from './workspace';

/**
 * Where Microsoft returns to (AIV-P1-198), registered on the app registration for each environment's origin. Outside
 * /app: there a lapsed session's redirect to sign-in would copy the address, and with it the code, into another page's.
 */
export const TEAMS_CALLBACK = '/api/teams/callback';
/** The PKCE verifier of the browser that chose "Connect Microsoft Teams", for the callback only. */
export const TEAMS_COOKIE = 'teams-connect';
/** The same two for "Allow Teams transcripts" (AIV-P2-100), the approval of a Microsoft 365 admin. */
export const CONSENT_CALLBACK = '/api/teams/consent';
export const CONSENT_COOKIE = 'teams-consent';

function settings() {
  const { AUTH_URL, TEAMS_CLIENT_ID, TEAMS_CLIENT_SECRET, TEAMS_TOKEN_ENCRYPTION_KEY } = env();
  if (!AUTH_URL || !TEAMS_CLIENT_ID || !TEAMS_CLIENT_SECRET || !TEAMS_TOKEN_ENCRYPTION_KEY) return undefined;
  return {
    clientId: TEAMS_CLIENT_ID,
    clientSecret: TEAMS_CLIENT_SECRET,
    encryptionKey: TEAMS_TOKEN_ENCRYPTION_KEY,
    callback: new URL(TEAMS_CALLBACK, AUTH_URL).href,
    consentCallback: new URL(CONSENT_CALLBACK, AUTH_URL).href,
  };
}

let teams: TeamsConnections | undefined;
/** The members' own Microsoft Teams; not `available` until the app registration's settings are set. */
export const getTeams = (): TeamsConnections =>
  (teams ??= createTeamsConnections({
    workspaces: getWorkspaces(),
    interviews: getInterviews(),
    jobs: getJobs(),
    audit: getAudit(),
    settings: settings(),
    minutes: INTERVIEW_MINUTES,
    async subject({ round, roundName, jobTitle }) {
      const t = await getTranslations(defaultLocale, defaultTimeZone);
      return t('teams.eventSubject', { round: roundName ?? t('interviews.roundNumber', { n: round }), job: jobTitle });
    },
  }));
