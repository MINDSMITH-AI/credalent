import 'server-only';
import type { NotificationFeed } from '@credalent/notifications';
import { createNotificationFeed } from '@credalent/notifications/composition';
import { getEvidence } from './evidence';
import { getInterviews } from './interviews';
import { getJobs } from './jobs';
import { getWorkspaces } from './workspace';

// The bell's contract (AIV-P2-180). Apart from server/notifications.ts, which sends email and which evidence and
// interviews import. Every call runs on the request's own transaction (`ctx.tx`): no second one is opened.
let feed: NotificationFeed | undefined;
export const getNotificationFeed = (): NotificationFeed =>
  (feed ??= createNotificationFeed({
    workspaces: getWorkspaces(),
    jobs: getJobs(),
    evidence: getEvidence(),
    interviews: getInterviews(),
  }));
