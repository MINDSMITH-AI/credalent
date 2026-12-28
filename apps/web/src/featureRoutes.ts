// Which key guards which route of the feature master (AIV-P5-043, AIV-P5-070): one entry per route the master lists,
// compared with the seeded master by `tests/architecture/src/feature-routes.test.ts`, which also checks that every file
// named here names the key. A new guarded route is declared here in the ticket that guards it.
import type { FeatureKey } from '@credalent/billing';

export type FeatureRoute = { route: string } & (
  | { at: readonly string[] }
  /** In every plan (ADR-023 point 14): the route is declared, no call asks for the key and nothing locks. */
  | { alwaysOn: string }
  /** No such page or call exists yet: the ticket that builds it guards it. */
  | { notBuilt: string }
  /** Built, and guarded by another ticket. */
  | { waitsFor: string }
);

const web = (path: string) => `apps/web/src/${path}`;
const app = (path: string) => web(`app/(recruiter)/app/${path}`);
const worker = 'apps/backend/worker/src/featureGate.ts';
// Settings reads the locks its controls show.
const settings = app('settings/(form)/page.tsx');
const intake = { waitsFor: 'AIV-P2-177 (#1834)' };

export const FEATURE_ROUTES: Record<FeatureKey, readonly FeatureRoute[]> = {
  // The team list shows the places used (AIV-P2-208) and Add people the places its form shows (AIV-P2-209); the
  // actions refuse a paying role at the limit.
  'core.members': [
    {
      route: '/settings/people',
      at: [
        app('settings/members/(list)/page.tsx'),
        web('features/members/services/memberActions.ts'),
        web('features/members/services/loadAddPeople.ts'),
        // Shared by the invitations and "Yes" to a person asking to join (AIV-P2-218).
        web('features/members/services/teamRules.ts'),
        web('features/members/services/teamImport.ts'),
        // An operator's "Send again" of a company's ended invitation claims the same limit (AIV-P2-204).
        web('server/features.ts'),
      ],
    },
  ],
  'core.jobs': [
    {
      route: '/jobs',
      at: [app('jobs/(list)/page.tsx'), web('features/job-header/services/closeJob.ts')],
    },
    {
      route: '/jobs/new',
      at: [app('jobs/new/page.tsx'), web('features/job-new/services/addJob.ts'), web('features/mcp/services/jobs.ts')],
    },
  ],
  'evidence.checks': [
    { route: '/jobs/:id/evidence', at: [web('server/features.ts')] },
    { route: 'POST /api/evidence/check', at: [web('features/evidence-profile/services/retryCv.ts'), worker] },
  ],
  'evidence.authorship': [{ route: '/jobs/:id/evidence', alwaysOn: 'A score cites the authorship checks.' }],
  'interviews.calendar': [{ route: '/interviews?view=calendar', at: [app('interviews/(list)/page.tsx')] }],
  'interviews.live': [
    {
      route: '/interviews/:id/live',
      at: [app('interviews/[interviewId]/live/page.tsx'), app('interviews/[interviewId]/page.tsx')],
    },
  ],
  'lang.arabic': [{ route: '/interviews/:id/guide?lang=ar', notBuilt: 'No Arabic interview guide exists.' }],
  'brand.workspace': [
    {
      route: '/settings/brand',
      at: [settings, web('features/branding/services/saveBranding.ts')],
    },
    { route: 'All workspace emails', at: [web('server/notifications.ts')] },
  ],
  'packs.client': [
    {
      route: '/packs/:id/send',
      at: [app('jobs/(job)/[jobId]/pack/page.tsx'), web('features/decision-pack/services/sendShortlist.ts')],
    },
    {
      route: '/share/:token',
      at: [
        web('features/decision-pack/services/loadClientShare.ts'),
        web('features/decision-pack/services/clientDecisions.ts'),
        worker,
      ],
    },
    { route: 'POST /api/packs/:id/share', at: [web('features/decision-pack/services/clientShare.ts')] },
  ],
  'brand.domain': [{ route: '/settings/domain', notBuilt: 'No custom domain page.' }],
  'auth.sso': [
    { route: '/settings/security', notBuilt: 'No security settings page.' },
    {
      route: '/sign-in',
      notBuilt: 'No workspace is known before sign-in; the callback refusal is AIV-P1-457 (#1294).',
    },
  ],
  // The CSV download; the job header has no button for it (AIV-P1-670).
  'export.audit': [{ route: '/jobs/:id/export', at: [web('features/audit-trail/services/exportAuditTrail.ts')] }],
  'api.access': [
    { route: '/settings/api', at: [settings, web('features/settings/services/apiKeys.ts')] },
    // The inbound applications API (AIV-P2-172) is the one token-authenticated API: every API-key route goes through it.
    // Its monthly CV allowance (`intake.cvs`) is AIV-P2-177's.
    {
      route: '/api/*',
      at: [
        web('server/apiKeyEndpoint.ts'),
        // The job's Add CVs page: its API switch is locked too.
        web('features/channels/services/loadChannels.ts'),
        web('features/channels/services/channels.ts'),
      ],
    },
  ],
  'api.connector': [
    { route: '/api/mcp', at: [web('server/mcp.ts')] },
    { route: '/settings/integrations', at: [settings, web('features/settings/services/setConnector.ts')] },
  ],
  'intake.email': [
    { route: '/jobs/:id/import', ...intake },
    { route: 'POST /api/inbound-email', ...intake },
  ],
  'intake.outlook': [
    { route: '/settings/integrations', ...intake },
    { route: '/jobs/:id/import', ...intake },
    { route: 'Outlook folder import (worker)', ...intake },
  ],
  'intake.cvs': [
    { route: '/jobs/:id/import', ...intake },
    { route: 'POST /api/inbound-email', ...intake },
    { route: 'POST /api/v1/jobs/:jobId/applications', ...intake },
  ],
};
