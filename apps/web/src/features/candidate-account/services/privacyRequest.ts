'use server';

import { log } from '@credalent/observability';
import { identityEmail } from '@/server/candidateAccounts';
import { getCandidateSessionUserId } from '@/server/candidateAuth';
import { confirmIdentity, requestMyData } from '@/server/candidatePrivacy';
import { candidateSite } from '@/server/flags';
import { publicEntry, sessionEntry } from '@/server/publicEntry';
import {
  dataRequestInput,
  identityToken,
  type DataRequestResult,
  type IdentityState,
} from '../domain/privacyRequest.ts';
import { dataRequestAllowed, identityLinkAllowed } from './limit.ts';

// AIV-P5-061. Neither logs the description, the email or the token (AGENTS.md 1.2): the error's type only.

const failed = (error: unknown) => {
  log.error({ area: 'candidate-privacy', 'error.type': error instanceof Error ? error.name : 'unknown' }, 'failed');
  return 'failed' as const;
};

/** "Export my data" or "Correct my data" for the signed-in candidate's own account: emails the identity-check link. */
export const requestData = sessionEntry(
  "records a request for the signed-in candidate's own account and emails the link to their verified address",
  async (input: unknown): Promise<DataRequestResult> => {
    candidateSite();
    const parsed = dataRequestInput.safeParse(input);
    const userId = await getCandidateSessionUserId();
    const email = userId && (await identityEmail(userId));
    if (!parsed.success || !userId || !email) return 'failed';
    if (!dataRequestAllowed(userId, parsed.data.kind)) return 'limited';
    return requestMyData(userId, email, parsed.data).catch(failed);
  },
);

/** The confirm button of the emailed link: uses the token up. */
export const confirmDataRequest = publicEntry(
  "the single-use token emailed to the account's verified address is the only credential: it confirms its own request",
  async (input: unknown): Promise<IdentityState> => {
    candidateSite();
    if (!(await identityLinkAllowed())) return 'limited';
    const token = identityToken.safeParse(input);
    if (!token.success) return 'invalid';
    return confirmIdentity(token.data)
      .then(({ state }): IdentityState => (state === 'ready' ? 'confirmed' : state))
      .catch(failed);
  },
);
