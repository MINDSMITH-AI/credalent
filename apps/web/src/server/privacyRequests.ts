import 'server-only';
import { createCorrections, type Corrections } from '@credalent/candidates/composition';
import { queueAccountEmail } from '@credalent/notifications/composition';
import { getIdentity } from './auth';
import { correctionBell } from './correctionBell';
import { pilotMode } from './flags';
import { getNotifications } from './notifications';
import { getAudit } from './operator';
import { getWorkspaces } from './workspace';

// A workspace admin's correction requests (AIV-P5-061). Not named `candidate*`: the recruiter app uses it, and reads no
// candidate account (ADR-009); the account id stays on the server.

let corrections: Corrections | undefined;
export const getCorrections = (): Corrections =>
  (corrections ??= createCorrections({
    authorize: (ctx, action) => getWorkspaces().authorize(ctx, action),
    audit: getAudit(),
    bell: correctionBell,
    // "Your correction request is done", as supportAnswerEmail: nothing where sending is off or the site is closed.
    onCompleted: async (tx, accountId, requestId) => {
      if (pilotMode()) return;
      const outbound = getNotifications();
      if (!outbound) return;
      const to = (await getIdentity().getUser(accountId, { tx }))?.email;
      if (!to) return;
      await queueAccountEmail(outbound.notifications, tx, {
        template: 'privacy-done',
        accountId,
        to,
        causedBy: requestId,
        link: `${outbound.origin}/candidates/me`,
      });
    },
  }));
