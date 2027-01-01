import type {
  ComplimentaryFields,
  Feature,
  FeatureFields,
  PlanFields,
  WorkspaceSubscriptionFields,
} from '@credalent/billing';
import type { User } from '@credalent/identity';
import { CatalogueError } from '@credalent/jobs';
import { SubscriptionError } from '@credalent/billing';
import {
  ApprovalError,
  OPERATOR_ROLES,
  operatorMay,
  type OperatorAction,
  type OperatorRole,
  ModelChangeError,
} from '@credalent/ops';
import { SupportError } from '@credalent/support';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  addFeatureToMaster,
  agreeRequest,
  previewRequest,
  refuseRequest,
  withdrawRequest,
  saveCataloguePack,
  setCatalogueEntryState,
  teamList,
  waitingRequests,
  cancelWorkspaceSubscriptionEnd,
  changeDraftPlan,
  countWorkspacesPerFeature,
  deleteWorkspaceSubscription,
  listDeletedPlans,
  listDeletedSubscriptions,
  previewPlanDeletion,
  previewSubscriptionDeletion,
  removePlan,
  restoreDeletedPlan,
  restoreWorkspaceSubscription,
  createDraftPlan,
  applyStatusChange,
  changeWorkspacePlan,
  extendWorkspaceTrial,
  getWorkspaceSubscription,
  previewPlanChange,
  dashboardReads,
  editFeatureInMaster,
  giveComplimentaryPlus,
  getCatalogueVersion,
  getWorkspaceFacts,
  catalogueEvalRuns,
  listCatalogueVersions,
  isPlatformOperator,
  listFeatureMaster,
  listPlans,
  putPlanOnSale,
  listOperatorActions,
  decideListing,
  decideListingAppeal,
  listPlatformAudit,
  moderationAppeals,
  listWorkspaceFacts,
  countOnTrial,
  createWorkspaceForCustomer,
  platformOperator,
  previewWorkspaceSubscription,
  setWorkspaceAiBudget,
  startWorkspaceSubscription,
  assignSupportRequest,
  createSupportRequestFor,
  answerSupportProblem,
  fixSupportProblem,
  groupSupportRequest,
  openSupportProblem,
  openOperatorBell,
  operatorBellCount,
  supportOpenCount,
  supportProblem,
  supportQueue,
  supportRequest,
  supportSavedAnswers,
  supportWorkspaces,
} from './operator';
import { BroadcastError } from '@credalent/notifications';
import * as operatorModule from './operator';

// AIV-P2-035 (ADR-012): the platformOperator policy. Synthetic operators from docs/00-product/personas.md.
const PIA = '0190d4a2-0000-7000-8000-00000000a001';
const THEO = '0190d4a2-0000-7000-8000-00000000a002';
const ALEX = '0190d4a2-0000-7000-8000-00000000a003';
const NADIA = '0190d4a2-0000-7000-8000-00000000a004';
const users: Record<string, User> = {
  [PIA]: {
    id: PIA,
    email: 'pia.platform@example.com',
    displayName: 'Pia Platform',
    createdAt: new Date('2026-11-19T00:00:00Z'),
  },
  [THEO]: {
    id: THEO,
    email: 'theo.platform@example.com',
    displayName: 'Theo Platform',
    createdAt: new Date('2026-11-19T00:00:00Z'),
  },
  [ALEX]: {
    id: ALEX,
    email: 'alex@example.com',
    displayName: 'Alex Recruiter',
    createdAt: new Date('2026-11-19T00:00:00Z'),
  },
  [NADIA]: {
    id: NADIA,
    email: 'nadia@example.com',
    displayName: 'Nadia Freelance',
    createdAt: new Date('2026-11-19T00:00:00Z'),
  },
};

const config = vi.hoisted(() => ({ list: undefined as string | undefined }));
const session = vi.fn<() => Promise<string | null>>();
// AIV-P2-187: support, behind its contract.
const supportConsole = vi.hoisted(() => ({
  requestsSince: vi.fn(async () => []),
  search: vi.fn(async (_term: string, _limit: number): Promise<unknown[]> => []),
  listRequests: vi.fn(),
  openCounts: vi.fn(),
  todayFigures: vi.fn(),
  counts: vi.fn(),
  assignRequest: vi.fn(),
  createForCustomer: vi.fn(),
  getRequestAsTeam: vi.fn(),
  getProblem: vi.fn(),
  labelOf: vi.fn(async (_id: string): Promise<unknown> => null),
  listProblems: vi.fn(),
  openProblem: vi.fn(),
  groupRequest: vi.fn(),
  answerProblem: vi.fn(),
  fixProblem: vi.fn(),
  heldBy: vi.fn(async (_userId: string): Promise<{ requestId: string; number: string }[]> => []),
  handOver: vi.fn(async (_tx: unknown, _input: unknown) => 0),
}));
// AIV-P2-202, AIV-P2-203: what the console does to the team, behind its contract, and the ports it is built with.
const teamConsole = vi.hoisted(() => ({
  invite: vi.fn(async (_input: unknown, _options?: unknown): Promise<unknown[]> => []),
  resendInvitation: vi.fn(async (_input: unknown, _withLink?: unknown) => ({ token: 'new-token' })),
  takeBackInvitation: vi.fn(async (_input: unknown) => {}),
  invitations: vi.fn(async (): Promise<unknown[]> => []),
  person: vi.fn(async (_operatorId: string): Promise<unknown> => null),
  changeRole: vi.fn(async (_input: unknown, _options?: unknown) => {}),
  setPaused: vi.fn(async (_input: unknown) => {}),
  setLastDay: vi.fn(async (_input: unknown) => {}),
  remove: vi.fn(async (_input: unknown, _options?: unknown) => {}),
  signOut: vi.fn(async (_input: unknown, _revoke: (userId: string) => Promise<void>) => true),
}));
const teamPorts = vi.hoisted(() => ({
  handOver: undefined as ((tx: unknown, input: unknown) => Promise<number>) | undefined,
}));
// AIV-P2-230: the bell's own rules run as they are; only what they read and the person's own row are stand-ins.
const bellRead = vi.hoisted(() => ({
  workspaces: vi.fn(async (): Promise<unknown[]> => []),
  support: vi.fn(async (): Promise<unknown[]> => []),
  listings: vi.fn(async (): Promise<unknown[]> => []),
  skills: vi.fn(async (): Promise<unknown[]> => []),
  entries: vi.fn(async (_actions: string[], _since: Date): Promise<unknown[]> => []),
  open: vi.fn(async (_userId: string, _readAt: Date | null) => ({ seenAt: null, email: true })),
  setEmail: vi.fn(async (_userId: string, _on: boolean) => {}),
}));
vi.mock('./roleRequests', () => ({
  getRoleRequests: () => ({
    list: async () => ({ counts: { open: 0, handled: 0, declined: 0 }, rows: [] }),
    markHandled: async () => {},
    decline: async () => {},
  }),
}));
vi.mock('@credalent/ops/composition', async (actual) => ({
  readBell: (await actual<typeof import('@credalent/ops/composition')>()).readBell,
  createBellSettings: () => bellRead,
  createTeamConsole: (_db: unknown, _audit: unknown, ports: { handOver: (typeof teamPorts)['handOver'] }) => {
    teamPorts.handOver = ports.handOver;
    return teamConsole;
  },
}));
const queueOperatorEmail = vi.hoisted(() =>
  vi.fn(async (_notifications: unknown, _tx: unknown, _input: unknown) => {}),
);
const revokeSessions = vi.fn(async (_userId: string) => {});
// AIV-P2-204: a company's people, behind the workspaces contract, and the limited "how to sign in" email.
const calls = vi.hoisted(() => [] as string[]);
const queueSignInHelp = vi.hoisted(() => vi.fn(async (_notifications: unknown, _tx: unknown, _input: unknown) => true));
const companyPeopleConsole = vi.hoisted(() => ({
  firstAdminInvitation: vi.fn(async (_workspaceId: string): Promise<unknown> => null),
  resendFirstAdmin: vi.fn(async (_input: unknown, _send?: unknown): Promise<string> => 'sent'),
  changeFirstAdmin: vi.fn(async (_input: unknown, _send?: unknown): Promise<string> => 'sent'),
  listPeople: vi.fn(async (_workspaceId: string): Promise<unknown> => {
    calls.push('listPeople');
    return { members: [], invitations: [] };
  }),
  helpToSignIn: vi.fn(async (_input: unknown, send: (tx: string) => Promise<boolean>): Promise<string> =>
    (await send('tx')) ? 'sent' : 'limited',
  ),
  resendInvitation: vi.fn(
    async (
      _input: unknown,
      _send: (...args: never[]) => Promise<void>,
      _placesFull: (tx: never) => Promise<boolean>,
    ): Promise<string> => 'sent',
  ),
}));
// The members limit an operator's "Send again" claims: the web app's own guard, behind its module.
const membersLock = vi.hoisted(() => vi.fn(async (_scope: unknown): Promise<unknown> => null));
vi.mock('./features', () => ({ membersLock }));
// AIV-P5-083: each module's read of the setup, told apart by name.
const noRows = vi.hoisted(() => () => vi.fn(async (..._args: unknown[]): Promise<unknown> => []));
const reads = vi.hoisted(() => {
  const job = { id: 'j1', title: 'QA Lead', description: 'Synthetic.', stage: 'closed', clientId: null };
  return {
    supportSettingsAsSystem: vi.fn(async (..._args: unknown[]) => ({
      connectorEnabled: true,
      teamsTranscripts: false,
    })),
    supportMembersAsSystem: noRows(),
    supportInvitationsAsSystem: noRows(),
    supportClientsAsSystem: noRows(),
    supportJobsAsSystem: vi.fn(async (..._args: unknown[]) => [{ ...job, hiringOwnerUserId: null, published: false }]),
    supportGuidesAsSystem: noRows(),
    supportRoundsAsSystem: noRows(),
    supportTeamsAsSystem: noRows(),
    supportApiKeysAsSystem: noRows(),
    supportDeliveriesAsSystem: noRows(),
    supportErrorContextAsSystem: vi.fn(async (..._args: unknown[]) => null),
  };
});
vi.mock('@credalent/identity/composition', async (actual) => ({
  ...(await actual<object>()),
  supportApiKeysAsSystem: reads.supportApiKeysAsSystem,
}));
vi.mock('@credalent/interviews/composition', async (actual) => ({
  ...(await actual<object>()),
  supportRoundsAsSystem: reads.supportRoundsAsSystem,
  supportTeamsAsSystem: reads.supportTeamsAsSystem,
}));
// AIV-P2-226: the hand-written messages, behind their console: the count, and the two writes.
const news = vi.hoisted(() => ({
  expected: vi.fn(async (_message: unknown, _id?: string | null) => 0),
  get: vi.fn(async (_id: string): Promise<unknown> => null),
  create: vi.fn(async (_by: string, _message: unknown, agreed?: (tx: unknown) => Promise<void>) => {
    await agreed?.('tx');
    return 'b1';
  }),
  change: vi.fn(async (_by: string, _id: string, _message: unknown, agreed?: (tx: unknown) => Promise<void>) => {
    await agreed?.('tx');
  }),
}));
vi.mock('@credalent/notifications/composition', async (actual) => ({
  ...(await actual<object>()),
  createMessageConsole: () => ({ messages: news }),
  supportDeliveriesAsSystem: reads.supportDeliveriesAsSystem,
  queueOperatorEmail,
  queueSignInHelp,
}));
vi.mock('@credalent/support/composition', () => ({
  createSupportConsole: () => supportConsole,
  openSupportRequests: () => bellRead.support(),
  problemWorkspaces: async () => [],
  supportErrorContextAsSystem: reads.supportErrorContextAsSystem,
}));
// AIV-P5-060: support access, behind its contract.
const supportAccess = vi.hoisted(() => ({
  askAccess: vi.fn(),
  takeBackAccess: vi.fn(),
  currentAccess: vi.fn(async () => ({ access: null, adminUserIds: [] })),
  readUnderGrant: vi.fn(async (_input: unknown, read: (tx: string, grant: object) => Promise<unknown>) =>
    read('grant tx', { expiresAt: new Date('2026-11-22T05:20:00Z'), supportRequestId: 'r1' }),
  ),
}));
vi.mock('./supportAccess', () => ({ getSupportAccess: () => ({ console: supportAccess }) }));
const findUsersByEmails = vi.fn(async (emails: string[]) =>
  Object.values(users).filter((u) => emails.includes(u.email)),
);
const getUser = vi.fn(async (id: string) => users[id] ?? null);
const getUsers = vi.fn(async (..._args: unknown[]) => new Map());

const warn = vi.hoisted(() => vi.fn());
// The real module under the fake log: the db package's consumer, which assessment imports, needs `meter`.
vi.mock('@credalent/observability', async (actual) => ({ ...(await actual()), log: { warn } }));
// AIV-P5-062: the jobs module's decisions run `alongside` as it does, in its transaction.
const appealsContract = vi.hoisted(() => ({
  listAppeals: vi.fn(async (_workspaceId: string): Promise<unknown[]> => []),
  decideListing: vi.fn(async (_input: unknown, alongside?: (tx: unknown, id: string) => Promise<void>) =>
    alongside?.('tx', 'd1'),
  ),
  decideAppeal: vi.fn(async (_input: unknown, alongside?: (tx: unknown, now: object) => Promise<void>) =>
    alongside?.('tx', { published: true }),
  ),
}));
const listFlagged = vi.hoisted(() => vi.fn(async (_workspaceId: string): Promise<unknown[]> => []));
// AIV-P2-038: the console's reads and the budget change, behind their contracts.
const DEMO = '0190d4a2-0000-7000-8000-000000000001';
const modelChanges = vi.hoisted(() => ({
  list: vi.fn(async () => []),
  preview: vi.fn(async (input: unknown) => input),
  add: vi.fn(async (_input: unknown, _by: string) => {}),
  correct: vi.fn(async (_id: string, _input: unknown, _by: string) => {}),
}));
vi.mock('./modelChanges', () => ({ getModelChanges: () => modelChanges }));
const MODEL_CHANGE = { version: '2026.12', releasedOn: '2026-12-09', sentence: 'x', templateVersions: [] };
const summary = {
  id: DEMO,
  name: 'Demo Hiring Co',
  type: 'in_house',
  createdAt: new Date('2026-11-19T00:00:00Z'),
  synthetic: true,
  status: 'active',
  activeMembers: 3,
};
const ai = vi.hoisted(() => ({ usage: vi.fn(), setDailyBudget: vi.fn(async (_input: unknown) => undefined) }));
const listStatuses = vi.hoisted(() => vi.fn());
const listPending = vi.hoisted(() => vi.fn());
// AIV-P2-039: the creator's decision email, queued in the change's transaction; null is "sending is off".
const queueEmail = vi.hoisted(() => vi.fn(async (_ctx: unknown, _input: unknown) => ({ messageId: 'm' })));
const cancelQueued = vi.hoisted(() => vi.fn(async (_ctx: unknown, _causedBy: string, _template: string) => true));
const notifications = vi.hoisted(() => ({
  on: true as boolean,
}));
const queueTestMessage = vi.hoisted(() => vi.fn(async (_db: unknown, _input: { to: string }) => {}));
vi.mock('./notifications', () => ({
  getTestMessages: () => ({ inbox: { queueTestMessage }, origin: 'https://app.credalent.example' }),
  getNotifications: () =>
    notifications.on ? { notifications: { queueEmail, cancelQueued }, origin: 'https://app.credalent.example' } : null,
}));
const getSummary = vi.hoisted(() => vi.fn(async (_id: string) => summary));
const listSummaries = vi.hoisted(() => vi.fn(async (_search: unknown) => ({ total: 1, summaries: [summary] })));
// The dashboard's reads (AIV-P2-051) and the catalogue history's (AIV-P2-050).
const saveDraftPack = vi.hoisted(() =>
  vi.fn(async (_by: string, _input: unknown, alongside?: (tx: string) => Promise<void>) => alongside?.('tx')),
);
// AIV-P2-200: the save run and rolled back, behind the jobs contract: what it would change, or its refusal.
const dryRun = vi.hoisted(() => vi.fn(async (_save: string, _by: string, _input: unknown): Promise<unknown[]> => []));
const setEntryState = vi.hoisted(() => vi.fn(async () => {}));
const catalogue = vi.hoisted(() => ({
  getEditor: vi.fn(),
  getDraftEval: vi.fn(),
  getLiveEval: vi.fn(),
  listVersions: vi.fn(),
  listEvalRuns: vi.fn(),
  getVersion: vi.fn(),
  live: { saveDraftPack, setEntryState, dryRun },
}));
// AIV-P1-404, AIV-P1-425: the deletion queue and the parked events, behind their contracts.
const deletions = vi.hoisted(() => ({
  listDeletionRequests: vi.fn(async (): Promise<unknown[]> => []),
  listPrivacyRequests: vi.fn(async (): Promise<unknown[]> => []),
  sendPrivacyRequest: vi.fn(async () => 'sent'),
  closePrivacyRequest: vi.fn(async () => 'closed'),
  markDeletionRequest: vi.fn(async (_input: unknown) => {}),
  approveDeletionRequest: vi.fn(async (_input: unknown) => 'approved'),
  closeDeletionRequest: vi.fn(async (_input: unknown) => {}),
  rerunErasure: vi.fn(async (_input: unknown) => 'started'),
}));
vi.mock('@credalent/candidates/composition', () => ({ createDeletionQueue: () => deletions }));
const parked = vi.hoisted(() => ({
  listParked: vi.fn(async (): Promise<unknown[]> => []),
  requeueParked: vi.fn(async () => true),
  WORKSPACE_OUTBOXES: ['candidates'],
}));
vi.mock('@credalent/db/retention', () => parked);
vi.mock('@credalent/workspaces/composition', () => ({
  createWorkspaceDirectory: () => ({
    getSummary: (id: string) => getSummary(id),
    listSummaries: (search: unknown) => listSummaries(search),
    listStatuses: () => listStatuses(),
    listPending: () => listPending(),
    listForBell: () => bellRead.workspaces(),
  }),
  createAiBudgetConsole: () => ai,
  createAiCallReads: () => ({ useFor: (workspaceId: string, sinceDay: string) => aiCallUse(workspaceId, sinceDay) }),
  createCompanyPeople: () => companyPeopleConsole,
  activeMemberAsSystem: async () => true,
  clientsAsSystem: async () => [],
  membersByRoleAsSystem: async () => [],
  supportClientsAsSystem: reads.supportClientsAsSystem,
  supportInvitationsAsSystem: reads.supportInvitationsAsSystem,
  supportMembersAsSystem: reads.supportMembersAsSystem,
  supportSettingsAsSystem: reads.supportSettingsAsSystem,
}));
vi.mock('@credalent/jobs/composition', () => ({
  createJobCounts: () => ({ countJobs: async () => 2 }),
  createCatalogueEditor: () => catalogue,
  createListingModeration: () => ({
    flaggedEverywhere: () => bellRead.listings(),
    listFlagged: (workspaceId: string) => listFlagged(workspaceId),
    ...appealsContract,
  }),
  createSkillReview: () => ({ listPending: () => bellRead.skills() }),
  supportGuidesAsSystem: reads.supportGuidesAsSystem,
  supportJobsAsSystem: reads.supportJobsAsSystem,
}));
// The list is parsed on every env() call here, so changing `config.list` is "the app reloads its configuration".
vi.mock('./env', async (actual) => {
  const real = await actual<typeof import('./env')>();
  return {
    ...real,
    env: () => ({
      platformOperators: real.parseOperatorEmails(config.list),
      AUTH_URL: 'https://app.credalent.example',
    }),
  };
});
// AIV-P2-198: the team's roles, behind its contract: a configured email is an Owner, anyone else holds the role the
// test gives them here (as ops.operator would), or none.
const roles = vi.hoisted(() => new Map<string, OperatorRole>());
// AIV-P2-201: the team list's read, behind the same contract, and identity's last-active times.
const teamMembers = vi.hoisted(() => vi.fn(async (): Promise<unknown[]> => []));
const lastActive = vi.fn(async (_ids: readonly string[]) => new Map<string, Date>());
// AIV-P2-200: a second person's OK, behind its contract.
const approvals = vi.hoisted(() => ({
  ask: vi.fn(async (_input: unknown) => ({ id: 'request-1', alreadyWaiting: false })),
  waiting: vi.fn(async (): Promise<unknown[]> => []),
  agree: vi.fn(async (_tx: unknown, _input: unknown) => {}),
  refuse: vi.fn(async (_input: unknown) => {}),
  withdraw: vi.fn(async (_input: unknown) => {}),
}));
vi.mock('./operatorTeam', async () => {
  const { parseOperatorEmails } = await vi.importActual<typeof import('./env')>('./env');
  return {
    getOperatorTeam: () => ({
      roleOf: async (email: string) =>
        parseOperatorEmails(config.list).has(email) ? 'owner' : (roles.get(email) ?? null),
      emailsWhoMay: async (action: OperatorAction) => [
        ...parseOperatorEmails(config.list),
        ...[...roles].flatMap(([email, role]) => (operatorMay(role, action) ? [email] : [])),
      ],
      list: () => teamMembers(),
    }),
    getApprovals: () => approvals,
  };
});
type Proof = { operator: boolean; mfaAt: number | null; google: boolean };
const MFA: Proof = { operator: true, mfaAt: 1_765_000_000, google: false };
const operatorSession = vi.fn(async (): Promise<Proof | null> => MFA);
vi.mock('./auth', () => ({
  getSessionUserId: () => session(),
  getIdentity: () => ({
    getUser,
    getUsers,
    findUsersByEmails,
    lastActive: (ids: readonly string[]) => lastActive(ids),
    revokeSessions: (userId: string) => revokeSessions(userId),
  }),
  sessionProof: () => operatorSession(),
}));
vi.mock('./db', () => ({ getDb: () => ({}) }));
// AIV-P5-039: the feature master, behind its contract, and the pilot flag.
const master = vi.hoisted(() => ({
  list: vi.fn(async () => []),
  addFeature: vi.fn(async (_input: unknown) => {}),
  editFeature: vi.fn(async (_input: unknown) => {}),
}));
const pilot = vi.hoisted(() => ({ on: false }));
vi.mock('./featureMaster', () => ({ getFeatureMaster: () => master }));
// AIV-P5-027: plans, behind their contract.
const planContract = vi.hoisted(() => ({
  list: vi.fn(async () => []),
  createPlan: vi.fn(async (_input: unknown) => 'plan-1'),
  putOnSale: vi.fn(async (_input: unknown) => {}),
  editDraftPlan: vi.fn(async (_input: unknown) => {}),
}));
const business = vi.hoisted(() => ({
  months: vi.fn(async () => [
    {
      month: '2026-12',
      costs: { aiCloud: 1, cardFees: 2, support: 3, product: 4, marketing: 5, office: 6 },
      bankMinor: 7,
      spend: { linkedin: 5 },
      goals: { salesMinor: 8, profitMinor: 9, newCompanies: 1, lostCompanies: 0 },
      example: false,
    },
  ]),
  visitsByMonth: vi.fn(async () => []),
  companySources: vi.fn(async () => ({})),
  decisionOn: vi.fn(async () => null),
  saveMonth: vi.fn(async (_input: unknown) => {}),
  setDecisionOn: vi.fn(async (_input: unknown) => {}),
}));
const salesReads = vi.hoisted(() => ({ companies: vi.fn(async () => []), plusMembers: vi.fn(async () => []) }));
vi.mock('./business', () => ({ getBusinessRecords: () => business, getSalesReads: () => salesReads }));
vi.mock('./plans', () => ({ getPlans: () => planContract }));
// AIV-P5-028: subscriptions, behind their contract; the test also gets the two existence checks operator.ts passes in.
const subscriptionContract = vi.hoisted(() => ({
  previewWorkspaceSubscription: vi.fn(async (_fields: unknown) => ({
    total: { amountMinor: 152_250, currency: 'AED' },
  })),
  createWorkspaceSubscription: vi.fn(async (_input: unknown) => ({ id: 'sub-1' })),
  grantComplimentaryPlus: vi.fn(async (_input: unknown) => {}),
  workspacesPerFeature: vi.fn(async () => ({ 'packs.client': 2 })),
  deletedSubscriptions: vi.fn(async (): Promise<object[]> => []),
  // AIV-P2-205: more places. As the module: what runs alongside runs in the change's transaction.
  subscriptionOf: vi.fn(async (_workspaceId: string): Promise<object | null> => ({ members: 10 })),
  previewPlaces: vi.fn(async (_workspaceId: string, members: number) => ({
    from: { planName: 'Team', members: 10 },
    to: { planName: 'Team', members },
    basedOn: 0,
    currentNext: { amountMinor: 145_000, currency: 'AED' },
    next: { amountMinor: 169_000, currency: 'AED' },
    renewsOn: '2027-01-01',
  })),
  givePlaces: vi.fn(async (_input: unknown, alongside?: (tx: string) => Promise<void>) => alongside?.('tx')),
  // As the module: every refusal `givePlaces` has, with nothing written.
  checkPlaces: vi.fn(async (_input: unknown) => {}),
}));
const existence = vi.hoisted(() => ({
  ports: undefined as
    | {
        workspaceExists(id: string): Promise<boolean>;
        accountExists(id: string): Promise<boolean>;
        seatsInUse(id: string): Promise<number>;
      }
    | undefined,
}));
const seatsUsed = vi.hoisted(() => vi.fn(async (_ctx: unknown) => 5));
vi.mock('@credalent/db/with-workspace', () => ({
  withWorkspace: async (_db: unknown, workspaceId: string, work: (tx: string) => unknown) =>
    work(`tx of ${workspaceId}`),
}));
vi.mock('./subscriptions', () => ({
  createConsoleSubscriptions: (ports: NonNullable<typeof existence.ports>) => {
    existence.ports = ports;
    return subscriptionContract;
  },
}));
// Invoices (AIV-P5-046 onward), behind their contract: every call is recorded.
const invoiceCall = vi.hoisted(() => vi.fn(async (_name: string, _input?: unknown): Promise<unknown> => []));
vi.mock('./invoices', () => ({
  getInvoices: () => new Proxy({}, { get: (_, name: string) => (input?: unknown) => invoiceCall(name, input) }),
  getVatMaster: () =>
    new Proxy({}, { get: (_, name: string) => (input?: unknown) => invoiceCall(`vat.${name}`, input) }),
}));
vi.mock('./flags', () => ({ pilotMode: () => pilot.on }));
const listOperatorEntries = vi.fn();
const listSubjectsOf = vi.fn(
  async (_workspaceId: string, _action: string) => [] as { subjectId: string; occurredAt: Date }[],
);
// AIV-P2-253: the ledger read behind /ops/ai.
const aiCallUse = vi.hoisted(() =>
  vi.fn(async (_workspaceId: string, _sinceDay: string) => ({ rows: [] as object[], firstDays: [] as object[] })),
);
const listScoreCauses = vi.fn(
  async (_workspaceId: string, _cause: string) => [] as { resultId: string; causeId: string }[],
);
const listPlatformEntries = vi.fn();
// AIV-P2-252: the two reads behind releaseReads; everything else of the modules is real.
const release = vi.hoisted(() => ({
  factsFor: vi.fn(
    async (_workspaceId: string, _levelChanges: unknown): Promise<{ runs: unknown[]; changes: unknown[] }> => ({
      runs: [],
      changes: [],
    }),
  ),
  effectsFor: vi.fn(
    async (_workspaceId: string, _facts: unknown): Promise<{ releases: unknown[]; overrides: unknown[] }> => ({
      releases: [],
      overrides: [],
    }),
  ),
  // AIV-P2-253: the counts behind /ops/ai. A verdict read answers with the time it was asked from, so a test can tell
  // the period's read from the longer one.
  countsFor: vi.fn(async (_workspaceId: string, since: Date) => ({
    feedback: [
      { templateVersion: since.toISOString(), deployment: null, verdict: 'helpful', reasonCode: null, count: 1 },
    ],
    outcomes: [],
  })),
  assessedSince: vi.fn(async (_workspaceId: string, _since: Date) => 12),
  packsDecidedSince: vi.fn(async (_workspaceId: string, _since: Date) => 3),
}));
vi.mock('@credalent/evidence/composition', async (original) => ({
  ...(await original<typeof import('@credalent/evidence/composition')>()),
  createMappingRunReads: () => ({ factsFor: release.factsFor, assessedSince: release.assessedSince }),
}));
vi.mock('@credalent/assessment/composition', async (original) => ({
  ...(await original<typeof import('@credalent/assessment/composition')>()),
  createReleaseEffects: () => ({ effectsFor: release.effectsFor }),
  createQualitySignals: () => ({ countsFor: release.countsFor, agreementFor: async () => [] }),
}));
vi.mock('@credalent/decisions/composition', async (original) => ({
  ...(await original<typeof import('@credalent/decisions/composition')>()),
  createOverrideReads: () => ({ overridesFor: async () => [], packsDecidedSince: release.packsDecidedSince }),
}));
const recorded = vi.hoisted(() => ({
  record: vi.fn(async () => {}),
  recordPlatform: vi.fn(async (_entry: unknown) => {
    calls.push('recordPlatform');
  }),
}));
vi.mock('@credalent/audit/composition', () => ({
  createAudit: () => ({
    listOperatorEntries,
    listSubjectsOf: (workspaceId: string, action: string) => listSubjectsOf(workspaceId, action),
    listScoreCauses: (workspaceId: string, cause: string) => listScoreCauses(workspaceId, cause),
    listPlatformEntries,
    listPlatformNews: (actions: string[], since: Date) => bellRead.entries(actions, since),
    ...recorded,
  }),
}));
// AIV-P5-056: the module creates the workspace and runs what goes with it, inside its transaction.
type Sent = (step: { tx: string; invitation: object; token: string }) => Promise<void>;
const createForCustomer = vi.fn(async (_input: unknown, _alongside?: unknown): Promise<object | null> => null);
const changeStatus = vi.fn(async (_input: unknown, alongside?: (tx: string) => Promise<void>) => alongside?.('tx'));
const pausePublicListings = vi.fn(async () => {});
// AIV-P2-205: a company's owner, behind the workspaces contract. As the module: the email and the agreement run
// alongside, in its transaction, with what it stored.
const ownerFacts = vi.fn(async (_workspaceId: string): Promise<object | null> => null);
const replaceOwner = vi.fn(
  async (input: { toUserId: string }, alongside?: (tx: string, replacement: object) => Promise<void>) => {
    const facts = (await ownerFacts('')) as { ownerUserId: string };
    await alongside?.('tx', {
      fromUserId: facts.ownerUserId,
      toUserId: input.toUserId,
      applyAt: new Date('2026-12-31T09:00:00Z'),
    });
  },
);
vi.mock('./workspace', () => ({
  getWorkspaces: () => ({
    changeStatus,
    ownerChangeFacts: (workspaceId: string) => ownerFacts(workspaceId),
    replaceOwner,
    seatsUsed,
    workspaceNameTaken: async () => false,
    createForCustomer: (input: unknown, alongside: unknown) => createForCustomer(input, alongside),
  }),
}));
vi.mock('./jobs', () => ({
  getJobs: () => ({ pausePublicListings }),
  getCatalogue: () => ({ getPublishedCatalogue: async () => ({ jobTypes: [] }) }),
}));
vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('NEXT_HTTP_ERROR_FALLBACK;404');
  },
  forbidden: () => {
    throw new Error('NEXT_HTTP_ERROR_FALLBACK;403');
  },
  redirect: (to: string) => {
    throw new Error(`NEXT_REDIRECT;${to}`);
  },
  unstable_rethrow: (error: unknown) => {
    if (error instanceof Error && error.message.startsWith('NEXT_')) throw error;
  },
}));

beforeEach(() => {
  vi.clearAllMocks();
  roles.clear();
  config.list = 'pia.platform@example.com,Theo.Platform@example.com';
  pilot.on = false;
  notifications.on = true;
  operatorSession.mockResolvedValue(MFA);
});

describe('platformOperator', () => {
  it('Scenario: An operator opens the console: lets Pia in with her user id', async () => {
    session.mockResolvedValue(PIA);
    await expect(platformOperator('console.open')).resolves.toMatchObject({ userId: PIA });
  });

  it('Scenario: Email matching ignores case: Theo is listed as "Theo.Platform@example.com"', async () => {
    session.mockResolvedValue(THEO);
    await expect(platformOperator('console.open')).resolves.toMatchObject({ userId: THEO });
  });

  it('Scenario: Not signed in: sends to sign-in and back to /ops', async () => {
    session.mockResolvedValue(null);
    await expect(platformOperator('console.open')).rejects.toThrow('NEXT_REDIRECT;/sign-in?next=%2Fops');
  });

  // SAFETY: mutation check: removed `if (!user) forbidden()` from platformOperator -> this test failed
  it('Scenario Outline: Everyone else is refused on the server: a signed-in non-operator gets 403', async () => {
    session.mockResolvedValue(ALEX);
    await expect(platformOperator('console.open')).rejects.toThrow('NEXT_HTTP_ERROR_FALLBACK;403');
  });

  // AIV-P2-060: a session signed in before Pia was listed has no one-hour idle limit, so she signs in again.
  // SAFETY: mutation check: removed the proof.operator check from platformOperator -> this test failed
  it('an operator whose session was not signed in as one is sent to sign in again', async () => {
    session.mockResolvedValue(PIA);
    operatorSession.mockResolvedValue({ ...MFA, operator: false });
    await expect(platformOperator('console.open')).rejects.toThrow('NEXT_REDIRECT;/sign-in?next=%2Fops');
  });

  // Scenario: An operator without MFA is refused the console (AIV-P1-396, ADR-012 point 10).
  // SAFETY: mutation check: amr check removed from platformOperator -> operator-requires-mfa test failed
  it('operator-requires-mfa: an operator whose ID token proved no second factor is sent to sign in with one', async () => {
    session.mockResolvedValue(PIA);
    operatorSession.mockResolvedValue({ ...MFA, mfaAt: null });
    await expect(platformOperator('console.open')).rejects.toThrow(
      'NEXT_REDIRECT;/sign-in?next=%2Fops&error=mfa_required',
    );
  });

  // Scenario: An operator signed in with Google opens the console (ADR-012 point 10, amended 9 Dec 2026).
  // SAFETY: mutation check: put back `if (proof?.google) forbidden()` in platformOperator -> this test failed
  it('an operator signed in with Google opens the console', async () => {
    session.mockResolvedValue(THEO);
    operatorSession.mockResolvedValue({ ...MFA, google: true });
    await expect(platformOperator('console.open')).resolves.toMatchObject({ userId: THEO });
  });

  // SAFETY: mutation check: removed the PLATFORM_OPERATOR_EMAILS check (`if (!user) forbidden()`) -> this test failed
  it('a Google sign-in is no way in for someone not on the list', async () => {
    session.mockResolvedValue(ALEX);
    operatorSession.mockResolvedValue({ ...MFA, operator: false, google: true });
    await expect(platformOperator('console.open')).rejects.toThrow('NEXT_HTTP_ERROR_FALLBACK;403');
  });

  // A non-operator is refused before the flag is read: the other order would send them to sign in, round and round.
  // SAFETY: mutation check: moved the proof.operator check above operatorUser -> this test failed (sign-in loop)
  it('a non-operator without the flag still gets 403, never a sign-in loop', async () => {
    session.mockResolvedValue(ALEX);
    operatorSession.mockResolvedValue({ ...MFA, operator: false, mfaAt: null });
    await expect(platformOperator('console.open')).rejects.toThrow('NEXT_HTTP_ERROR_FALLBACK;403');
  });

  it('a session whose identity user no longer exists gets 403', async () => {
    session.mockResolvedValue('0190d4a2-0000-7000-8000-00000000a0ff');
    await expect(platformOperator('console.open')).rejects.toThrow('NEXT_HTTP_ERROR_FALLBACK;403');
  });

  it('Scenario: Removing an operator takes effect on the next request', async () => {
    session.mockResolvedValue(PIA);
    await expect(platformOperator('console.open')).resolves.toMatchObject({ userId: PIA });
    config.list = 'theo.platform@example.com';
    await expect(platformOperator('console.open')).rejects.toThrow('NEXT_HTTP_ERROR_FALLBACK;403');
  });
});

/** Whether the call was refused with a 403; any other outcome (served, or a mock that holds nothing) is not. */
const refused = (call: () => Promise<unknown>) =>
  call().then(
    () => false,
    (error: unknown) => error instanceof Error && error.message === 'NEXT_HTTP_ERROR_FALLBACK;403',
  );

// AIV-P2-252: what a release moved and how often a person corrected a prompt, as counts per workspace.
describe('releaseReads', () => {
  // SAFETY: mutation check: removed `await platformOperator('quality.view')` from releaseReads -> this test failed
  it('Scenario: Only an operator reads it: a workspace admin gets 403 and nothing is read', async () => {
    session.mockResolvedValue(ALEX);
    listSummaries.mockClear();
    listSubjectsOf.mockClear();
    listScoreCauses.mockClear();
    release.factsFor.mockClear();
    release.effectsFor.mockClear();
    await expect(operatorModule.releaseReads()).rejects.toThrow('NEXT_HTTP_ERROR_FALLBACK;403');
    expect(listSummaries).not.toHaveBeenCalled();
    expect(listSubjectsOf).not.toHaveBeenCalled();
    expect(listScoreCauses).not.toHaveBeenCalled();
    expect(release.factsFor).not.toHaveBeenCalled();
    expect(release.effectsFor).not.toHaveBeenCalled();
  });

  // SAFETY: mutation check: handed the assessment read no first runs -> this test failed
  it("hands the audit log's changed items to the evidence read, its runs and the run behind each result to the assessment read, and returns the counts by workspace name", async () => {
    session.mockResolvedValue(PIA);
    const at = new Date('2027-01-06T09:00:00Z');
    const run = { id: 'run-1', promptVersion: 'evidence.mapToCompetency@9', model: 'gpt-4.1-mini', createdAt: at };
    const facts = { runs: [run], changes: [{ mappingId: 'run-1', candidateId: 'person-1', at }] };
    listScoreCauses.mockResolvedValueOnce([{ resultId: 'result-1', causeId: 'run-1' }]);
    const counts = {
      releases: [],
      overrides: [{ promptVersion: 'evidence.mapToCompetency@9', people: 'too_few' as const }],
    };
    listSubjectsOf.mockResolvedValueOnce([{ subjectId: 'item-1', occurredAt: at }]);
    release.factsFor.mockResolvedValueOnce(facts);
    release.effectsFor.mockResolvedValueOnce(counts);

    expect(await operatorModule.releaseReads()).toEqual([{ id: summary.id, name: summary.name, ...counts }]);
    expect(listSubjectsOf).toHaveBeenLastCalledWith(summary.id, 'evidence.level_changed');
    expect(release.factsFor).toHaveBeenLastCalledWith(summary.id, [{ itemId: 'item-1', at }]);
    expect(listScoreCauses).toHaveBeenLastCalledWith(summary.id, 'evidence');
    expect(release.effectsFor).toHaveBeenLastCalledWith(summary.id, {
      ...facts,
      causes: [{ resultId: 'result-1', mappingId: 'run-1' }],
      // The first run of each version across every workspace read.
      firstRuns: [{ promptVersion: 'evidence.mapToCompetency@9', model: 'gpt-4.1-mini', at }],
    });
  });
  // SAFETY: mutation check: dated each version from the workspace's own runs alone -> this test failed
  // SAFETY: mutation check: kept the latest run of a version in place of the earliest -> this test failed
  it('dates each version by its first run in any workspace, and hands every workspace the same dates', async () => {
    session.mockResolvedValue(PIA);
    const other = { ...summary, id: '0190d4a2-0000-7000-8000-0000000000f2', name: 'Gulf Talent Partners' };
    listSummaries.mockResolvedValueOnce({ total: 2, summaries: [summary, other] });
    const nine = { promptVersion: 'evidence.mapToCompetency@9', model: 'gpt-4.1-mini' };
    const [day5, day6] = [new Date('2027-01-05T09:00:00Z'), new Date('2027-01-06T09:00:00Z')];
    release.factsFor.mockImplementation(async (workspaceId: string) => ({
      runs: [{ id: `run-${workspaceId}`, ...nine, createdAt: workspaceId === other.id ? day5 : day6 }],
      changes: [],
    }));
    release.effectsFor.mockClear();
    try {
      await operatorModule.releaseReads();
    } finally {
      release.factsFor.mockImplementation(async () => ({ runs: [], changes: [] }));
    }
    expect(
      release.effectsFor.mock.calls.map(([workspaceId, facts]) => [
        workspaceId,
        (facts as { firstRuns: unknown }).firstRuns,
      ]),
    ).toEqual([
      [summary.id, [{ ...nine, at: day5 }]],
      [other.id, [{ ...nine, at: day5 }]],
    ]);
  });
});

// AIV-P2-253: the reads behind /ops/ai.
/** The verdict the mocked read answers with: it carries the time the read was asked from. */
const verdictFrom = (since: string) => [
  { templateVersion: since, deployment: null, verdict: 'helpful', reasonCode: null, count: 1 },
];

describe('the AI quality and cost reads', () => {
  const period = { since: new Date('2026-12-07T00:00:00Z'), before: new Date('2026-11-07T00:00:00Z') };

  // SAFETY: mutation check: removed `await platformOperator('quality.view')` from aiQualityReads, aiCostReads and aiWorkspaces in turn -> this test failed each time
  it('Scenario: Who may open it: a workspace member who is no operator gets 403 and nothing is read', async () => {
    session.mockResolvedValue(ALEX);
    listSummaries.mockClear();
    aiCallUse.mockClear();
    for (const read of [
      () => operatorModule.aiWorkspaces(),
      () => operatorModule.aiQualityReads(period),
      () => operatorModule.aiCostReads(period),
    ])
      await expect(read()).rejects.toThrow('NEXT_HTTP_ERROR_FALLBACK;403');
    expect(listSummaries).not.toHaveBeenCalled();
    expect(aiCallUse).not.toHaveBeenCalled();
  });

  // SAFETY: mutation check: swapped `since` and `before` on the two verdict reads -> this test failed
  // SAFETY: mutation check: counted the people mapped and the packs decided from `before` -> this test failed
  it('returns, per workspace, the ledger from the period before on, the verdicts of each window, the people mapped and the packs decided', async () => {
    session.mockResolvedValue(PIA);
    expect(await operatorModule.aiWorkspaces()).toEqual([{ id: summary.id, name: summary.name }]);
    const use = { rows: [{ task: 'evidence.parseCv', requests: 2 }], firstDays: [] };
    aiCallUse.mockResolvedValue(use);

    expect(await operatorModule.aiQualityReads(period)).toEqual([
      {
        id: summary.id,
        name: summary.name,
        use,
        feedback: verdictFrom('2026-12-07T00:00:00.000Z'),
        feedbackFromBefore: verdictFrom('2026-11-07T00:00:00.000Z'),
      },
    ]);
    // The ledger is asked by UTC day, from the start of the period before.
    expect(aiCallUse).toHaveBeenLastCalledWith(summary.id, '2026-11-07');

    expect(await operatorModule.aiCostReads(period)).toEqual([
      { id: summary.id, name: summary.name, use, assessed: 12, packs: 3 },
    ]);
    expect(release.assessedSince).toHaveBeenLastCalledWith(summary.id, period.since);
    expect(release.packsDecidedSince).toHaveBeenLastCalledWith(summary.id, period.since);
  });
});

// AIV-P2-199 (ADR-029 point 6): every read and write of the console, called as each role, against the permission map.
describe('each operator role reaches only its own part of the console', () => {
  const RANIA = '0190d4a2-0000-7000-8000-00000000a005';
  const any = {} as never;
  const m = operatorModule;
  const ENTRIES: [keyof typeof operatorModule, OperatorAction, () => Promise<unknown>][] = [
    // AIV-P2-190 to AIV-P2-192.
    ['listMessages', 'news.write', () => m.listMessages(any)],
    ['getMessage', 'news.write', () => m.getMessage('b')],
    ['composeFacts', 'news.write', () => m.composeFacts()],
    ['createMessage', 'news.write', () => m.createMessage(any)],
    ['changeMessage', 'news.write', () => m.changeMessage('b', any)],
    ['endMessage', 'news.write', () => m.endMessage('b')],
    ['sendTestMessage', 'news.write', () => m.sendTestMessage(any)],
    ['listNotificationRules', 'news.write', () => m.listNotificationRules()],
    ['changeNotificationRule', 'news.act_now', () => m.changeNotificationRule(any)],
    ['listWorkspaceFacts', 'workspaces.view', () => m.listWorkspaceFacts(any)],
    ['consoleSearch', 'console.open', () => m.consoleSearch('demo')],
    ['getWorkspaceFacts', 'workspaces.view', () => m.getWorkspaceFacts(DEMO)],
    ['listOperatorActions', 'workspaces.view', () => m.listOperatorActions(DEMO)],
    ['statusChangeWaiting', 'workspaces.view', () => m.statusChangeWaiting(DEMO, 'suspend')],
    ['getWorkspaceSubscription', 'workspaces.view', () => m.getWorkspaceSubscription(DEMO)],
    ['setWorkspaceAiBudget', 'ai_limit.change', () => m.setWorkspaceAiBudget(any)],
    ['applyStatusChange', 'workspaces.suspend', () => m.applyStatusChange(DEMO, 'suspend', 'r')],
    ['applyStatusChange', 'workspaces.reactivate', () => m.applyStatusChange(DEMO, 'reactivate', 'r')],
    ['applyStatusChange', 'workspaces.approve', () => m.applyStatusChange(DEMO, 'approve', 'r')],
    ['applyStatusChange', 'workspaces.approve', () => m.applyStatusChange(DEMO, 'reject', 'r')],
    ['listPendingApprovals', 'workspaces.approve', () => m.listPendingApprovals()],
    ['approvalRequired', 'workspaces.approve', () => m.approvalRequired()],
    ['setApprovalRequired', 'approval_mode.switch', () => m.setApprovalRequired(true, 'r')],
    ['dashboardReads', 'console.open', () => m.dashboardReads()],
    ['operatorName', 'console.open', () => m.operatorName(PIA)],
    ['moderationEmailsOn', 'listings.moderate', () => m.moderationEmailsOn()],
    ['moderationQueue', 'listings.moderate', () => m.moderationQueue()],
    ['decideListing', 'listings.moderate', () => m.decideListing(any)],
    ['moderationAppeals', 'listings.moderate', () => m.moderationAppeals()],
    ['decideListingAppeal', 'listings.moderate', () => m.decideListingAppeal(any)],
    ['listModelChanges', 'quality.view', () => m.listModelChanges()],
    ['previewModelChange', 'quality.run', () => m.previewModelChange(MODEL_CHANGE)],
    ['addModelChange', 'quality.run', () => m.addModelChange(MODEL_CHANGE)],
    ['correctModelChange', 'quality.run', () => m.correctModelChange(DEMO, { sentence: 'x', reason: 'y' })],
    ['listRoleRequests', 'role_requests.answer', () => m.listRoleRequests('open', 1)],
    ['handleRoleRequest', 'role_requests.answer', () => m.handleRoleRequest(DEMO)],
    ['refuseRoleRequest', 'role_requests.answer', () => m.refuseRoleRequest(DEMO, 'Not a family we judge')],
    ['deletionRequestQueue', 'privacy.handle', () => m.deletionRequestQueue()],
    ['markDeletionRequest', 'privacy.handle', () => m.markDeletionRequest(any)],
    ['approveDeletionRequest', 'privacy.handle', () => m.approveDeletionRequest(DEMO)],
    ['closeDeletionRequest', 'privacy.handle', () => m.closeDeletionRequest(any)],
    ['rerunErasure', 'privacy.handle', () => m.rerunErasure(DEMO)],
    ['sendPrivacyRequest', 'privacy.handle', () => m.sendPrivacyRequest(DEMO)],
    ['closePrivacyRequest', 'privacy.handle', () => m.closePrivacyRequest({ requestId: DEMO, reason: 'x' })],
    ['parkedEvents', 'events.requeue', () => m.parkedEvents()],
    ['requeueParkedEvent', 'events.requeue', () => m.requeueParkedEvent(any)],
    ['healthReads', 'events.requeue', () => m.healthReads()],
    ['qualityReads', 'quality.view', () => m.qualityReads()],
    ['releaseReads', 'quality.view', () => m.releaseReads()],
    ['aiWorkspaces', 'quality.view', () => m.aiWorkspaces()],
    ['aiQualityReads', 'quality.view', () => m.aiQualityReads(any)],
    ['aiCostReads', 'quality.view', () => m.aiCostReads(any)],
    ['alertLines', 'quality.view', () => m.alertLines()],
    ['setAlertLines', 'quality.run', () => m.setAlertLines(any, 'A reason long enough')],
    ['catalogueDraftEval', 'quality.view', () => m.catalogueDraftEval()],
    ['catalogueEvalRuns', 'quality.view', () => m.catalogueEvalRuns()],
    ['requestCatalogueEval', 'quality.run', () => m.requestCatalogueEval(any)],
    ['catalogueEditorView', 'master_data.view', () => m.catalogueEditorView()],
    ['pendingSkillProposals', 'master_data.view', () => m.pendingSkillProposals()],
    ['skillProposalById', 'master_data.view', () => m.skillProposalById('p')],
    ['exportCatalogue', 'master_data.view', () => m.exportCatalogue(any)],
    ['catalogueUsage', 'master_data.view', () => m.catalogueUsage()],
    ['listCatalogueVersions', 'master_data.view', () => m.listCatalogueVersions(1)],
    ['getCatalogueVersion', 'master_data.view', () => m.getCatalogueVersion(1)],
    ['saveCataloguePack', 'master_data.publish', () => m.saveCataloguePack(any)],
    ['saveCatalogueCompetency', 'master_data.publish', () => m.saveCatalogueCompetency(any)],
    ['saveCatalogueJobType', 'master_data.publish', () => m.saveCatalogueJobType(any)],
    ['saveCatalogueFamily', 'master_data.publish', () => m.saveCatalogueFamily(any)],
    ['saveCatalogueRoleFamily', 'master_data.publish', () => m.saveCatalogueRoleFamily(any)],
    ['saveCatalogueSkill', 'master_data.publish', () => m.saveCatalogueSkill(any)],
    ['saveCataloguePlatformCompetency', 'master_data.publish', () => m.saveCataloguePlatformCompetency(any)],
    ['mergeCatalogueSkillProposal', 'master_data.publish', () => m.mergeCatalogueSkillProposal(any)],
    ['rejectSkillProposal', 'master_data.edit', () => m.rejectSkillProposal(any)],
    ['setCatalogueEntryState', 'master_data.publish', () => m.setCatalogueEntryState(any)],
    ['previewCatalogueImport', 'master_data.edit', () => m.previewCatalogueImport(any)],
    ['importCatalogue', 'master_data.publish', () => m.importCatalogue(any)],
    ['supportOpenCount', 'console.open', () => m.supportOpenCount()],
    ['operatorBellCount', 'console.open', () => m.operatorBellCount()],
    ['openOperatorBell', 'console.open', () => m.openOperatorBell()],
    ['setOperatorBellEmail', 'console.open', () => m.setOperatorBellEmail(true)],
    ['supportQueue', 'support.answer', () => m.supportQueue({ filter: 'all', page: 1 })],
    ['supportRequest', 'support.answer', () => m.supportRequest(DEMO)],
    ['takeSupportRequest', 'support.answer', () => m.takeSupportRequest(DEMO)],
    ['assignSupportRequest', 'support.answer', () => m.assignSupportRequest(DEMO, PIA)],
    ['supportWorkspaces', 'support.answer', () => m.supportWorkspaces()],
    ['createSupportRequestFor', 'support.answer', () => m.createSupportRequestFor(any)],
    ['replyToSupportRequest', 'support.answer', () => m.replyToSupportRequest(DEMO, any)],
    ['noteOnSupportRequest', 'support.answer', () => m.noteOnSupportRequest(DEMO, any)],
    ['solveSupportRequest', 'support.answer', () => m.solveSupportRequest(DEMO)],
    ['supportSavedAnswers', 'support.answer', () => m.supportSavedAnswers()],
    ['saveSupportAnswer', 'support.answer', () => m.saveSupportAnswer(any)],
    ['removeSupportAnswer', 'support.answer', () => m.removeSupportAnswer(DEMO)],
    ['supportAccessPanel', 'workspace.look_inside', () => m.supportAccessPanel(DEMO)],
    ['supportSetup', 'workspace.look_inside', () => m.supportSetup(DEMO, 'settings')],
    ['askSupportAccess', 'workspace.look_inside', () => m.askSupportAccess(DEMO, 'r')],
    ['askSupportAccessFromRequest', 'workspace.look_inside', () => m.askSupportAccessFromRequest(DEMO, 'r')],
    ['takeBackSupportAccess', 'workspace.look_inside', () => m.takeBackSupportAccess(DEMO)],
    ['supportProblem', 'support.answer', () => m.supportProblem(DEMO)],
    ['openSupportProblem', 'support.answer', () => m.openSupportProblem(any)],
    ['groupSupportRequest', 'support.answer', () => m.groupSupportRequest(DEMO, DEMO)],
    ['answerSupportProblem', 'support.answer', () => m.answerSupportProblem(DEMO, any)],
    ['fixSupportProblem', 'support.answer', () => m.fixSupportProblem(DEMO)],
    ['listPlatformAudit', 'audit.read', () => m.listPlatformAudit({})],
    // AIV-P2-222.
    ['businessBook', 'business.view', () => m.businessBook()],
    ['saveBusinessMonth', 'business.money', () => m.saveBusinessMonth(any)],
    ['setBusinessDecisionDay', 'business.money', () => m.setBusinessDecisionDay(any)],
    ['listFeatureMaster', 'plans.manage', () => m.listFeatureMaster()],
    ['addFeatureToMaster', 'plans.manage', () => m.addFeatureToMaster(any, 'r')],
    ['editFeatureInMaster', 'plans.manage', () => m.editFeatureInMaster('k', any, 'r')],
    ['listPlans', 'plans.manage', () => m.listPlans()],
    ['createDraftPlan', 'plans.manage', () => m.createDraftPlan(any)],
    ['changeDraftPlan', 'plans.manage', () => m.changeDraftPlan(any)],
    ['putPlanOnSale', 'plans.manage', () => m.putPlanOnSale('p', 'r')],
    ['changeDefaultPlan', 'plans.manage', () => m.changeDefaultPlan('p', true, 'r')],
    ['countWorkspacesPerFeature', 'plans.manage', () => m.countWorkspacesPerFeature()],
    ['billingConsole', 'plans.manage', () => m.billingConsole('plans.manage')],
    ['previewWorkspaceSubscription', 'subscription.change', () => m.previewWorkspaceSubscription(any)],
    ['startWorkspaceSubscription', 'subscription.change', () => m.startWorkspaceSubscription('k', any)],
    ['previewPlanChange', 'subscription.change', () => m.previewPlanChange(any)],
    ['previewSubscriptionEnd', 'subscription.change', () => m.previewSubscriptionEnd(any)],
    ['endWorkspaceSubscription', 'subscription.change', () => m.endWorkspaceSubscription(any)],
    ['changeWorkspacePlan', 'subscription.change', () => m.changeWorkspacePlan(any)],
    // AIV-P2-240.
    ['listDeletedPlans', 'plans.manage', () => m.listDeletedPlans()],
    ['previewPlanDeletion', 'plans.manage', () => m.previewPlanDeletion('p')],
    ['removePlan', 'plans.manage', () => m.removePlan('p', 'r')],
    ['restoreDeletedPlan', 'plans.manage', () => m.restoreDeletedPlan('p', 'r')],
    ['previewSubscriptionDeletion', 'subscription.change', () => m.previewSubscriptionDeletion(DEMO)],
    ['deleteWorkspaceSubscription', 'subscription.change', () => m.deleteWorkspaceSubscription(any)],
    ['restoreWorkspaceSubscription', 'subscription.change', () => m.restoreWorkspaceSubscription(any)],
    ['cancelWorkspaceSubscriptionEnd', 'subscription.change', () => m.cancelWorkspaceSubscriptionEnd(any)],
    ['listDeletedSubscriptions', 'subscription.change', () => m.listDeletedSubscriptions()],
    ['giveComplimentaryPlus', 'subscription.change', () => m.giveComplimentaryPlus(any)],
    // AIV-P5-046 to AIV-P5-051, AIV-P5-053, AIV-P5-069.
    ['billingToday', 'subscription.change', () => m.billingToday()],
    ['getBillingDetails', 'subscription.change', () => m.getBillingDetails(DEMO)],
    ['getFinanceSettings', 'subscription.change', () => m.getFinanceSettings()],
    ['getInvoice', 'subscription.change', () => m.getInvoice(any)],
    ['getInvoicePdf', 'subscription.change', () => m.getInvoicePdf(any)],
    ['invoiceCustomers', 'subscription.change', () => m.invoiceCustomers()],
    ['invoiceEmailsOn', 'subscription.change', () => m.invoiceEmailsOn()],
    ['issueCreditNote', 'subscription.change', () => m.issueCreditNote(any)],
    ['listCompanyInvoices', 'subscription.change', () => m.listCompanyInvoices({ id: DEMO, name: 'QA Blue Falcon' })],
    ['listInvoices', 'subscription.change', () => m.listInvoices()],
    ['markInvoicePaid', 'subscription.change', () => m.markInvoicePaid(any)],
    ['previewCreditNote', 'subscription.change', () => m.previewCreditNote(any)],
    ['remindInvoice', 'subscription.change', () => m.remindInvoice(any)],
    ['saveBillingDetails', 'subscription.change', () => m.saveBillingDetails(any)],
    ['saveFinanceSettings', 'subscription.change', () => m.saveFinanceSettings(any)],
    ['saveInvoice', 'subscription.change', () => m.saveInvoice(any)],
    ['sendInvoice', 'subscription.change', () => m.sendInvoice(any)],
    ['startInvoice', 'subscription.change', () => m.startInvoice(DEMO)],
    ['undoInvoiceSend', 'subscription.change', () => m.undoInvoiceSend(any)],
    // AIV-P5-074.
    ['countriesAndVat', 'plans.manage', () => m.countriesAndVat()],
    ['addVatCountry', 'plans.manage', () => m.addVatCountry(any)],
    ['addVatRate', 'plans.manage', () => m.addVatRate(any)],
    ['retireVatCountry', 'plans.manage', () => m.retireVatCountry(any)],
    ['workspaceSubscriptions', 'subscription.change', () => m.workspaceSubscriptions()],
    ['extendWorkspaceTrial', 'trial.extend', () => m.extendWorkspaceTrial(any)],
    // AIV-P2-205: each card's figures are for a role that may do what the card does, and for no other.
    ['companyPlaces', 'places.give', () => m.companyPlaces(DEMO)],
    ['previewMorePlaces', 'places.give', () => m.previewMorePlaces(DEMO, 12)],
    ['giveMorePlaces', 'places.give', () => m.giveMorePlaces(any)],
    ['companyOwnerCard', 'company.owner', () => m.companyOwnerCard(DEMO)],
    ['changeCompanyOwner', 'company.owner', () => m.changeCompanyOwner(any)],
    ['countOnTrial', 'workspaces.view', () => m.countOnTrial()],
    ['newWorkspaceNameTaken', 'workspaces.set_up', () => m.newWorkspaceNameTaken(any)],
    ['createWorkspaceForCustomer', 'workspaces.set_up', () => m.createWorkspaceForCustomer(any)],
    ['getFirstAdminInvitation', 'workspaces.set_up', () => m.getFirstAdminInvitation(DEMO)],
    ['resendFirstAdminInvitation', 'workspaces.set_up', () => m.resendFirstAdminInvitation(any)],
    ['changeFirstAdminAddress', 'workspaces.set_up', () => m.changeFirstAdminAddress(any)],
    // AIV-P2-200: each then checks the request's own action too (the tests of agreeRequest below).
    ['teamList', 'team.manage', () => m.teamList()],
    // AIV-P2-202, AIV-P2-203: each then asks for `team.owner` when the change makes or removes an Owner (tests below).
    ['inviteOperators', 'team.manage', () => m.inviteOperators(any)],
    ['resendOperatorInvitation', 'team.manage', () => m.resendOperatorInvitation('i')],
    ['takeBackOperatorInvitation', 'team.manage', () => m.takeBackOperatorInvitation('i')],
    ['teamPerson', 'team.manage', () => m.teamPerson('o')],
    ['changeOperatorRole', 'team.manage', () => m.changeOperatorRole('o', 'sales')],
    ['pauseOperator', 'team.manage', () => m.pauseOperator('o', true)],
    ['signOutOperator', 'team.manage', () => m.signOutOperator('o')],
    ['setOperatorLastDay', 'team.manage', () => m.setOperatorLastDay('o', null)],
    ['removeOperator', 'team.manage', () => m.removeOperator('o', null)],
    // AIV-P2-204: Sales may see a company's people; only Owner, Admin and Support send.
    ['companyPeople', 'company.people_view', () => m.companyPeople(DEMO)],
    ['sendSignInHelp', 'company.people', () => m.sendSignInHelp(DEMO, ALEX)],
    ['resendCompanyInvitation', 'company.people', () => m.resendCompanyInvitation(DEMO, 'i')],
    ['waitingRequests', 'console.open', () => m.waitingRequests()],
    ['agreeRequest', 'console.open', () => m.agreeRequest('r')],
    ['previewRequest', 'console.open', () => m.previewRequest('r')],
    ['refuseRequest', 'console.open', () => m.refuseRequest('r')],
    ['withdrawRequest', 'console.open', () => m.withdrawRequest('r')],
  ];

  beforeEach(() => {
    users[RANIA] = { id: RANIA, email: 'rania.k@example.com', displayName: 'Rania K', createdAt: new Date(0) };
    session.mockResolvedValue(RANIA);
  });

  it('the table names every read and write the console exports', () => {
    // The policy itself and what never reads console data.
    const POLICY = [
      'platformOperator',
      'isPlatformOperator',
      'isConsoleOperator',
      'consoleOperatorMay',
      'getAudit',
      'billingScreens',
      'notInPilot',
    ];
    expect([...new Set(ENTRIES.map(([name]) => name)), ...POLICY].toSorted()).toEqual(
      Object.keys(operatorModule).toSorted(),
    );
  });

  // SAFETY: mutation check: `invoiceConsole` made `platformOperator`, without the pilot check -> this test failed
  it('invoices are not there while the pilot runs: every read and write is not found, and none reaches billing', async () => {
    roles.set('rania.k@example.com', 'owner');
    const all = ENTRIES.slice(
      ENTRIES.findIndex(([name]) => name === 'billingToday'),
      ENTRIES.findIndex(([name]) => name === 'workspaceSubscriptions') + 1,
    );
    expect(all).toHaveLength(24);
    pilot.on = true;
    try {
      for (const [name, , call] of all) await expect(call(), name).rejects.toThrow('404');
    } finally {
      pilot.on = false;
    }
    expect(invoiceCall).not.toHaveBeenCalled();
  });

  // SAFETY: mutation check: `...input` put after `operatorId` in sendInvoice -> this test failed
  it('an invoice action carries the signed-in operator, and billing details need a workspace that exists', async () => {
    roles.set('rania.k@example.com', 'owner');
    const ref = { workspaceId: DEMO, id: 'i', requestKey: 'k', version: 'v' };
    await m.sendInvoice({ ...ref, operatorId: PIA } as never);
    expect(invoiceCall).toHaveBeenLastCalledWith('send', { ...ref, operatorId: RANIA });
    invoiceCall.mockClear();
    await expect(m.saveBillingDetails({ workspaceId: 'none', details: any, reason: 'r' })).rejects.toThrow('not found');
    expect(invoiceCall).not.toHaveBeenCalled();
  });

  // AIV-P2-246: what the Transactions page reads. Only the Owner may, and a refusal carries no amount.
  // SAFETY: mutation check: removed `await platformOperator(…)` from billingConsole -> this test failed
  it('gives a role without the billing permission no transaction and reads no invoice', async () => {
    invoiceCall.mockClear();
    for (const role of ['admin', 'sales', 'marketing', 'support', 'quality', 'view_only'] as const) {
      roles.set('rania.k@example.com', role);
      for (const read of [() => m.listInvoices(), () => m.invoiceCustomers(), () => m.billingToday()])
        await expect(read(), role).rejects.toThrow('403');
    }
    expect(invoiceCall).not.toHaveBeenCalled();
  });

  // AIV-P2-245. SAFETY: mutation check: listCompanyInvoices read `listInvoices` and kept every row -> this test failed
  it('reads one company’s invoices alone, under the name its page read', async () => {
    roles.set('rania.k@example.com', 'owner');
    invoiceCall.mockClear();
    // Two companies, so a read of every company's would show.
    const both = { total: 2, summaries: [summary, { ...summary, id: 'w-2' }] };
    try {
      listSummaries.mockResolvedValue(both);
      invoiceCall.mockImplementation(async (name, id) =>
        name === 'listOf' ? [{ id: `invoice of ${String(id)}` }] : [],
      );
      expect(await m.listCompanyInvoices({ id: DEMO, name: 'QA Blue Falcon' })).toEqual([
        { id: `invoice of ${DEMO}`, customer: 'QA Blue Falcon' },
      ]);
      expect(invoiceCall.mock.calls).toEqual([['listOf', DEMO]]);
    } finally {
      invoiceCall.mockImplementation(async () => []);
      listSummaries.mockResolvedValue({ total: 1, summaries: [summary] });
    }
  });

  it('a country is saved in AED under its own name, whatever the request says, by the signed-in operator', async () => {
    roles.set('rania.k@example.com', 'owner');
    const rule = { countryKey: 'sg', treatment: 'reverse_charge' as const, rateBp: null, effectiveFrom: '2027-02-01' };
    const asked = {
      expectedVersion: 1,
      reason: 'First customer there',
      rule: { ...rule, label: 'X', currency: 'USD' },
    };
    await m.addVatCountry({ ...asked, operatorId: PIA } as never);
    expect(invoiceCall).toHaveBeenLastCalledWith('vat.addCountry', {
      ...asked,
      operatorId: RANIA,
      rule: { ...rule, label: 'Singapore', currency: 'AED' },
    });
  });

  it('offers for billing only countries with a rate today, and the customer’s own', async () => {
    roles.set('rania.k@example.com', 'owner');
    invoiceCall.mockImplementation(async (name) => {
      if (name === 'detailsOf') return { countryKey: 'qa' };
      const lines = ['ae active', 'ae scheduled', 'om retired', 'qa retired', 'sg scheduled'];
      const countries = lines.map((line) => line.split(' ')).map(([countryKey, status]) => ({ countryKey, status }));
      return { countries };
    });
    expect((await m.getBillingDetails(DEMO))?.countries.map(({ key }) => key)).toEqual(['ae', 'qa']);
  });

  it('names who published each VAT version: null for the launch data, empty for an operator who is gone', async () => {
    roles.set('rania.k@example.com', 'owner');
    invoiceCall.mockResolvedValueOnce({
      version: 3,
      countries: [],
      rules: [
        { version: 1, publishedBy: 'system:seed' },
        { version: 2, publishedBy: RANIA },
        { version: 3, publishedBy: '0190d4a2-0000-7000-8000-00000000a0ff' },
      ],
    });
    const found = await m.countriesAndVat();
    expect(found.rules.map((r) => r.publisher)).toEqual([null, 'Rania K', '']);
    expect(found.operator).toBe('Rania K');
  });

  // SAFETY: mutation check: returned `month` whole for every role from businessBook -> this test failed
  it('gives profit, cash and costs to an Owner only, and no sale or cost to anyone in the pilot', async () => {
    supportConsole.openCounts.mockResolvedValue({});
    ai.usage.mockResolvedValue({ dailyBudget: 0, days: [] });
    roles.set('rania.k@example.com', 'owner');
    expect((await m.businessBook()).months[0]).toMatchObject({ bankMinor: 7, goals: { profitMinor: 9 } });
    roles.set('rania.k@example.com', 'marketing');
    const hidden = { costs: null, bankMinor: null, spend: null };
    expect((await m.businessBook()).months[0]).toMatchObject({
      ...hidden,
      goals: { salesMinor: 8, profitMinor: null },
    });
    roles.set('rania.k@example.com', 'owner');
    pilot.on = true;
    salesReads.companies.mockClear();
    try {
      expect((await m.businessBook()).months[0]).toMatchObject({ ...hidden, goals: null });
      expect(salesReads.companies).not.toHaveBeenCalled();
      await expect(m.saveBusinessMonth(any)).rejects.toThrow('NEXT_HTTP_ERROR_FALLBACK;404');
    } finally {
      pilot.on = false;
    }
  });

  // AIV-P2-241: the whole book, trials included, is counted on the Gulf day.
  it('counts the book on the Gulf day, not the UTC one', async () => {
    supportConsole.openCounts.mockResolvedValue({});
    ai.usage.mockResolvedValue({ dailyBudget: 0, days: [] });
    roles.set('rania.k@example.com', 'owner');
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-29T20:30:00Z') });
    try {
      expect(await m.businessBook()).toMatchObject({ today: '2026-12-30' });
    } finally {
      vi.useRealTimers();
    }
  });

  // AIV-P2-190 Scenario: Test to me.
  it('a test email goes to the operator who pressed and to no other address', async () => {
    roles.set('rania.k@example.com', 'owner');
    await m.sendTestMessage({
      roles: ['admin'],
      scope: 'all',
      problemId: null,
      workspaceIds: [],
      service: false,
      kind: 'good_to_know',
      title: 'A test',
      body: 'Synthetic.',
      button: 'Open',
      target: 'help',
      at: null,
    });
    expect(queueTestMessage.mock.calls.map(([, input]) => input.to)).toEqual(['rania.k@example.com']);
  });

  // SAFETY: mutation check: removed `await platformOperator('privacy.handle')` from deletionRequestQueue -> the
  // refused roles' cases failed (AIV-P1-404). Removing it from /ops/privacy's page fails the architecture test instead.
  // SAFETY: mutation check: approveDeletionRequest, closeDeletionRequest and rerunErasure asked for `console.open` only ->
  // the refused roles' cases failed (AIV-P5-086)
  // SAFETY: mutation check: removed `if (!operatorMay(operator.role, action)) forbidden()` from platformOperator -> every refused case failed
  it.each(OPERATOR_ROLES)(
    '%s is served what the map allows and gets 403 for the rest, before anything is read',
    async (role) => {
      roles.set('rania.k@example.com', role);
      for (const [name, action, call] of ENTRIES)
        expect([name, action, await refused(call)]).toEqual([name, action, !operatorMay(role, action)]);
    },
  );

  it('a role is read on every request: Support cannot edit a competency, and can once she is Quality', async () => {
    roles.set('rania.k@example.com', 'support');
    await expect(m.saveCatalogueCompetency(any)).rejects.toThrow('NEXT_HTTP_ERROR_FALLBACK;403');
    roles.set('rania.k@example.com', 'quality');
    expect(await refused(() => m.saveCatalogueCompetency(any))).toBe(false);
  });

  it('a paused, ended or removed operator (no role) gets 403 for the console home too', async () => {
    await expect(platformOperator('console.open')).rejects.toThrow('NEXT_HTTP_ERROR_FALLBACK;403');
  });

  it('the home reads only the figures the role may see', async () => {
    roles.set('rania.k@example.com', 'marketing');
    expect(await dashboardReads()).toEqual({ workspaces: undefined, ai: undefined, catalogue: undefined });
    expect(listStatuses).not.toHaveBeenCalled();
    expect(catalogue.getEditor).not.toHaveBeenCalled();
  });

  // SAFETY: mutation check: gave the UTC day as today -> this test failed (30 December)
  it('gives a workspace’s account actions the Gulf day as today, from 20:00 UTC', async () => {
    roles.set('rania.k@example.com', 'owner');
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-30T20:00:00Z') });
    try {
      expect(await getWorkspaceSubscription(DEMO)).toMatchObject({ today: '2026-12-31' });
    } finally {
      vi.useRealTimers();
    }
  });

  it('plans and prices of a workspace are not read for a role that may not change a subscription', async () => {
    roles.set('rania.k@example.com', 'sales');
    expect(await getWorkspaceSubscription(DEMO)).toBeNull();
    expect(planContract.list).not.toHaveBeenCalled();
  });
});

// AIV-P1-425: "Send again" on a parked event.
const press = () => operatorModule.requeueParkedEvent({ workspaceId: DEMO, schema: 'candidates', id: 'e1' });
describe('requeueParkedEvent', () => {
  const event = { schema: 'candidates', id: 'e1', reason: 'no queue for event type' };
  beforeEach(() => {
    session.mockResolvedValue(PIA);
    parked.listParked.mockResolvedValue([event]);
    recorded.record.mockClear();
    recorded.recordPlatform.mockClear();
  });

  it('records who sent it again, with the parked reason, in both logs, the workspace entry last', async () => {
    parked.requeueParked.mockResolvedValue(true);
    await press();
    const entry = { action: 'outbox.event_requeued', subject: { type: 'outbox_event', id: 'e1' }, note: event.reason };
    expect(recorded.recordPlatform).toHaveBeenCalledExactlyOnceWith(
      { actorId: PIA, ...entry, after: { workspaceId: DEMO } },
      `tx of ${DEMO}`,
    );
    expect(recorded.record).toHaveBeenCalledExactlyOnceWith(
      { tx: `tx of ${DEMO}`, workspaceId: DEMO, actor: { type: 'operator', id: PIA } },
      entry,
    );
    expect(recorded.recordPlatform.mock.invocationCallOrder[0]).toBeLessThan(
      recorded.record.mock.invocationCallOrder[0] ?? 0,
    );
  });

  it('records nothing when it is no longer parked', async () => {
    parked.requeueParked.mockResolvedValue(false);
    await press();
    expect(recorded.record).not.toHaveBeenCalled();
    expect(recorded.recordPlatform).not.toHaveBeenCalled();
  });
});

describe('isPlatformOperator', () => {
  // SAFETY: mutation check: made an empty list return true in isPlatformOperator -> these three cases failed
  it.each([
    ['unset', undefined],
    ['empty', ''],
    ['malformed', 'not-an-email,,'],
  ])('Scenario Outline: The console fails closed without a valid operator list (%s)', async (_case, list) => {
    config.list = list;
    expect(await isPlatformOperator(PIA)).toBe(false);
    expect(getUser).not.toHaveBeenCalled();
  });

  it("reads the identity user's stored email on every call, never a cached answer", async () => {
    expect(await isPlatformOperator(PIA)).toBe(true);
    expect(await isPlatformOperator(PIA)).toBe(true);
    expect(getUser).toHaveBeenCalledTimes(2);
  });
});

describe('AI token use and the daily budget (AIV-P2-038)', () => {
  const use = { dailyBudget: 2_000_000, overridden: false, days: [{ day: '2026-11-25', tokens: 1_500 }] };
  beforeEach(() => {
    session.mockResolvedValue(PIA);
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-11-25T09:00:00Z') });
    ai.usage.mockResolvedValue(use);
  });
  afterEach(() => vi.useRealTimers());

  it('the detail reads the 7 UTC days ending today, the list today only', async () => {
    expect(await getWorkspaceFacts(DEMO)).toMatchObject({ jobs: 2, ai: use });
    expect(ai.usage).toHaveBeenCalledWith(DEMO, '2026-11-25', 7);
    await listWorkspaceFacts({ query: '', offset: 0, limit: 50 });
    expect(ai.usage).toHaveBeenLastCalledWith(DEMO, '2026-11-25', 1);
  });

  it('Scenario: Usage not available: a store that cannot be read gives ai null, and the log holds no error text', async () => {
    ai.usage.mockRejectedValue(new Error('relation workspaces.ai_token_usage: Demo Hiring Co'));
    expect(await getWorkspaceFacts(DEMO)).toMatchObject({ name: 'Demo Hiring Co', jobs: 2, ai: null });
    expect(warn).toHaveBeenCalledOnce();
    expect(JSON.stringify(warn.mock.calls)).not.toContain('Demo Hiring Co');
  });

  it('Scenario: Setting an override: the operator is the session user, never the caller', async () => {
    await setWorkspaceAiBudget({ workspaceId: DEMO, dailyBudget: 500_000, reason: 'Pilot cap agreed with the team' });
    expect(ai.setDailyBudget).toHaveBeenCalledExactlyOnceWith({
      operatorId: PIA,
      workspaceId: DEMO,
      dailyBudget: 500_000,
      reason: 'Pilot cap agreed with the team',
    });
  });

  // SAFETY: mutation check: removed `await platformOperator(…)` from setWorkspaceAiBudget (its userId taken from a stub) -> this test failed (budget set)
  it('Scenario: Non-operators are refused: Alex gets 403 and the budget is unchanged', async () => {
    session.mockResolvedValue(ALEX);
    await expect(setWorkspaceAiBudget({ workspaceId: DEMO, dailyBudget: 500_000, reason: 'x' })).rejects.toThrow(
      'NEXT_HTTP_ERROR_FALLBACK;403',
    );
    expect(ai.setDailyBudget).not.toHaveBeenCalled();
  });
});

// AIV-P2-051: the console home's reads, each failing on its own, ids and numbers only.
describe('dashboardReads (AIV-P2-051)', () => {
  const use = { dailyBudget: 2_000_000, overridden: false, days: [{ day: '2026-11-25', tokens: 1_500 }] };
  const statuses = [{ id: DEMO, status: 'active', createdAt: new Date('2026-11-19T00:00:00Z') }];
  const EDITED = new Date('2026-11-25T07:00:00Z');
  const live = { version: 1 };
  beforeEach(() => {
    session.mockResolvedValue(PIA);
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-11-25T09:00:00Z') });
    listStatuses.mockResolvedValue(statuses);
    ai.usage.mockResolvedValue(use);
    catalogue.getEditor.mockResolvedValue({ published: { version: 1 }, draft: { revisedAt: EDITED } });
    catalogue.getDraftEval.mockResolvedValue({ status: 'not_run' });
  });
  afterEach(() => vi.useRealTimers());

  it("reads each workspace's status and today's UTC tokens, and the catalogue version", async () => {
    expect(await dashboardReads()).toEqual({
      workspaces: statuses,
      ai: [use],
      catalogue: live,
      privacy: { open: 0, overdue: 0 },
    });
    expect(ai.usage).toHaveBeenCalledExactlyOnceWith(DEMO, '2026-11-25', 1);
  });

  // SAFETY: mutation check: dropped the `.catch(failed('ai'))` on the AI read -> this test failed (rejected)
  it('Scenario: A read fails: the AI read failing leaves the other tiles, and the log holds no error text', async () => {
    ai.usage.mockRejectedValue(new Error('relation workspaces.ai_token_usage: Demo Hiring Co'));
    expect(await dashboardReads()).toEqual({
      workspaces: statuses,
      ai: null,
      catalogue: live,
      privacy: { open: 0, overdue: 0 },
    });
    expect(JSON.stringify(warn.mock.calls)).not.toContain('Demo Hiring Co');
  });

  it('the catalogue read failing leaves the workspace and AI tiles', async () => {
    catalogue.getEditor.mockRejectedValue(new Error('down'));
    expect(await dashboardReads()).toEqual({
      workspaces: statuses,
      ai: [use],
      catalogue: null,
      privacy: { open: 0, overdue: 0 },
    });
  });

  it('the live version, whatever the draft state', async () => {
    catalogue.getEditor.mockResolvedValue({ published: { version: 3 }, draft: null });
    catalogue.getDraftEval.mockResolvedValue(null);
    expect((await dashboardReads()).catalogue).toEqual({ version: 3 });
  });

  // SAFETY: mutation check: removed `await platformOperator(…)` from dashboardReads -> this test failed (statuses read)
  it('Scenario: Only operators see the dashboard: Riya gets 403 and nothing is read', async () => {
    session.mockResolvedValue(ALEX);
    await expect(dashboardReads()).rejects.toThrow('NEXT_HTTP_ERROR_FALLBACK;403');
    expect(listStatuses).not.toHaveBeenCalled();
  });
});

describe('listWorkspaceFacts: operators only (AIV-P1-359, AIV-P1-390)', () => {
  // SAFETY: mutation check: removed `await platformOperator(…)` from listWorkspaceFacts -> this test failed (names and creators read)
  it('a signed-in non-operator gets 403 and no workspace name or creator is read', async () => {
    session.mockResolvedValue(ALEX);
    listSummaries.mockClear();
    getUser.mockClear();
    await expect(listWorkspaceFacts({ query: '', offset: 0, limit: 50 })).rejects.toThrow(
      'NEXT_HTTP_ERROR_FALLBACK;403',
    );
    expect(listSummaries).not.toHaveBeenCalled();
    expect(getUser).not.toHaveBeenCalledWith(PIA);
  });
});

describe('listWorkspaceFacts sorted by AI (AIV-P2-051)', () => {
  beforeEach(() => session.mockResolvedValue(PIA));

  it("reads every match, then pages the rows by today's tokens, most first, unreadable usage last", async () => {
    const tokens: Record<string, number | null> = { a: 10, b: null, c: 900, d: 0 };
    listSummaries.mockResolvedValueOnce({ total: 4, summaries: Object.keys(tokens).map((id) => ({ ...summary, id })) });
    ai.usage.mockImplementation(async (id: string) => {
      const used = tokens[id];
      if (used === null || used === undefined) throw new Error('unreadable');
      return { dailyBudget: 1000, overridden: false, days: [{ day: '2026-11-25', tokens: used }] };
    });
    const { total, rows } = await listWorkspaceFacts({ query: '', offset: 1, limit: 2, status: 'active' }, 'ai');
    expect([total, rows.map((r) => r.id)]).toEqual([4, ['a', 'd']]);
    expect(listSummaries).toHaveBeenCalledWith({
      query: '',
      offset: 0,
      limit: Number.MAX_SAFE_INTEGER,
      status: 'active',
    });
  });
});

// AIV-P2-037: the status change and its history, as the signed-in operator only. Synthetic ids.
const GULF = '0190d4a2-0000-7000-8000-0000000000b2';

describe('applyStatusChange', () => {
  // SAFETY: mutation check: removed the `needsSecondPerson` branch from `guarded` (it applied at once) -> this test failed
  it('Scenario: No route around it: an Owner who suspends only asks; the workspace is not changed', async () => {
    session.mockResolvedValue(PIA);
    expect(await applyStatusChange(GULF, 'suspend', 'Pilot ended on 30 Nov 2026')).toBe('waiting');
    expect(approvals.ask).toHaveBeenCalledWith({
      actorId: PIA,
      action: 'workspaces.suspend',
      input: {
        kind: 'status',
        input: { workspaceId: GULF, change: 'suspend', reason: 'Pilot ended on 30 Nov 2026', reasonForMembers: true },
      },
    });
    expect(changeStatus).not.toHaveBeenCalled();
    expect(pausePublicListings).not.toHaveBeenCalled();
  });

  it('Scenario: Reactivating shows the public jobs again', async () => {
    session.mockResolvedValue(THEO);
    await applyStatusChange(GULF, 'reactivate', 'Pilot extended to 31 Dec 2026');
    expect(pausePublicListings).toHaveBeenCalledWith('tx', GULF, false);
  });

  // SAFETY: mutation check: removed `await platformOperator(…)` from applyStatusChange -> this test failed
  it('Scenario: Non-operators cannot suspend: 403 and nothing changes', async () => {
    session.mockResolvedValue(ALEX);
    await expect(applyStatusChange(GULF, 'suspend', 'Pilot ended on 30 Nov 2026')).rejects.toThrow('403');
    expect(changeStatus).not.toHaveBeenCalled();
  });
});

// AIV-P2-237: a change that already waits is not asked for twice, whatever the second ask's words.
const waitingFor = (kind: string, input: Record<string, unknown>) =>
  approvals.waiting.mockResolvedValue([{ id: 'r', action: 'workspaces.suspend', input: { kind, input } }]);
describe('asking again for what already waits', () => {
  // SAFETY: mutation check: removed the `waitingAsk` return from `guarded` -> this test failed
  it('a second ask with another reason stores nothing and answers as the first did', async () => {
    session.mockResolvedValue(PIA);
    waitingFor('status', { workspaceId: GULF, change: 'suspend', reason: 'Pilot ended on 30 Nov 2026' });
    expect(await applyStatusChange(GULF, 'suspend', 'Another reason altogether')).toBe('waiting');
    expect(approvals.ask).not.toHaveBeenCalled();
    expect(await operatorModule.statusChangeWaiting(GULF, 'suspend')).toBe(true);
    expect(await operatorModule.statusChangeWaiting(GULF, 'reactivate')).toBe(false);
    expect(await operatorModule.statusChangeWaiting(PIA, 'suspend')).toBe(false);
  });

  it('a removal that waits is not asked again with another person to take the work', async () => {
    session.mockResolvedValue(PIA);
    waitingFor('teamRemove', { operatorId: 'row-1', toUserId: null });
    teamConsole.person.mockResolvedValue({ role: 'owner' });
    expect(await operatorModule.removeOperator('row-1', NADIA)).toBe('waiting');
    expect(approvals.ask).not.toHaveBeenCalled();
  });
});

// AIV-P2-200 (ADR-029 point 8): the second person's agreement applies what was asked, as the person who asked.
describe('agreeRequest', () => {
  const TOM = '0190d4a2-0000-7000-8000-00000000a006';
  const suspension = {
    id: '0190d4a2-0000-7000-8000-0000000000e1',
    action: 'workspaces.suspend',
    input: { kind: 'status', input: { workspaceId: GULF, change: 'suspend', reason: 'Pilot ended on 30 Nov 2026' } },
    askedBy: PIA,
    askedAt: new Date('2026-12-26T09:00:00Z'),
    expiresAt: new Date('2026-12-27T09:00:00Z'),
  };
  beforeEach(() => {
    users[TOM] = { id: TOM, email: 'tom.b@example.com', displayName: 'Tom B', createdAt: new Date(0) };
    approvals.waiting.mockResolvedValue([suspension]);
  });

  it('Scenario: Ask, then agree: Theo agrees and the suspension is applied as Pia, the agreement first in its transaction', async () => {
    session.mockResolvedValue(THEO);
    await agreeRequest(suspension.id);
    // Asked for before the reason was said to be shown to members: it is applied, and never shown to them.
    expect(changeStatus).toHaveBeenCalledWith(
      {
        operatorId: PIA,
        workspaceId: GULF,
        change: 'suspend',
        reason: 'Pilot ended on 30 Nov 2026',
        reasonForMembers: false,
      },
      expect.any(Function),
    );
    expect(approvals.agree).toHaveBeenCalledWith('tx', {
      actorId: THEO,
      requestId: suspension.id,
      action: 'workspaces.suspend',
      input: suspension.input,
      alsoNeeds: [],
    });
    expect(pausePublicListings).toHaveBeenCalledWith('tx', GULF, true);
    expect(approvals.agree.mock.invocationCallOrder[0]).toBeLessThan(
      pausePublicListings.mock.invocationCallOrder[0] ?? 0,
    );
  });

  it('a request the agreement refuses changes nothing else: the listings are not touched', async () => {
    session.mockResolvedValue(THEO);
    approvals.agree.mockRejectedValueOnce(new ApprovalError('not_usable'));
    await expect(agreeRequest(suspension.id)).rejects.toThrow(ApprovalError);
    expect(pausePublicListings).not.toHaveBeenCalled();
  });

  // SAFETY: mutation check: removed `if (request.askedBy === decider.userId) forbidden()` from agreeRequest -> this test failed
  it('Scenario: Never the same person: Pia gets 403 for her own request and nothing changes', async () => {
    session.mockResolvedValue(PIA);
    await expect(agreeRequest(suspension.id)).rejects.toThrow('NEXT_HTTP_ERROR_FALLBACK;403');
    expect(changeStatus).not.toHaveBeenCalled();
  });

  // SAFETY: mutation check: removed `await platformOperator(request.action)` from agreeRequest -> this test failed
  it('Scenario: Only the right roles may agree: Tom B, Support, gets 403 for a suspension', async () => {
    roles.set('tom.b@example.com', 'support');
    session.mockResolvedValue(TOM);
    await expect(agreeRequest(suspension.id)).rejects.toThrow('NEXT_HTTP_ERROR_FALLBACK;403');
    expect(changeStatus).not.toHaveBeenCalled();
    expect(approvals.agree).not.toHaveBeenCalled();
  });

  // AIV-P2-227: who may is the contract's to say (the asker alone, on real PostgreSQL in ops-second-person.test.ts).
  it('"Take back" sends the signed-in person and the request to the contract, and applies nothing', async () => {
    session.mockResolvedValue(PIA);
    await withdrawRequest(suspension.id);
    expect(approvals.withdraw).toHaveBeenCalledWith({ actorId: PIA, requestId: suspension.id });
    expect(changeStatus).not.toHaveBeenCalled();
  });

  it('a request that is not waiting (unknown, decided or expired) is refused before anything is applied', async () => {
    session.mockResolvedValue(THEO);
    await expect(agreeRequest('0190d4a2-0000-7000-8000-0000000000e9')).rejects.toThrow(ApprovalError);
    expect(changeStatus).not.toHaveBeenCalled();
  });

  it('Scenario: No route around it: a master data save only asks, and is published as the asker once agreed', async () => {
    const input = { version: 3, revision: 0, adding: true, key: 'fintech', label: 'Fintech' };
    roles.set('tom.b@example.com', 'quality');
    session.mockResolvedValue(TOM);
    expect(await saveCataloguePack(input as never)).toBe('waiting');
    expect(approvals.ask).toHaveBeenCalledWith({
      actorId: TOM,
      action: 'master_data.publish',
      input: { kind: 'pack', input },
    });
    expect(saveDraftPack).not.toHaveBeenCalled();

    approvals.waiting.mockResolvedValue([
      { ...suspension, action: 'master_data.publish', input: { kind: 'pack', input }, askedBy: TOM },
    ]);
    session.mockResolvedValue(PIA);
    await agreeRequest(suspension.id);
    expect(saveDraftPack).toHaveBeenCalledWith(TOM, input, expect.any(Function));
    expect(approvals.agree).toHaveBeenCalledWith('tx', expect.objectContaining({ actorId: PIA }));
  });

  // SAFETY: mutation check: removed `await wouldChange(kind, operator.userId, input)` from guarded -> this test failed (the refused save was stored as a request)
  it('a save its rules refuse is refused to the form as before, and never becomes a request', async () => {
    const input = { version: 3, revision: 0, adding: true, key: 'fintech', label: 'Fintech' };
    roles.set('tom.b@example.com', 'quality');
    session.mockResolvedValue(TOM);
    dryRun.mockRejectedValueOnce(new CatalogueError('duplicate'));
    await expect(saveCataloguePack(input as never)).rejects.toMatchObject({ code: 'duplicate' });
    expect(dryRun).toHaveBeenCalledWith('saveDraftPack', TOM, input);
    expect(approvals.ask).not.toHaveBeenCalled();
    // With the reason that overrides the warning, the same save passes its dry run and waits.
    expect(await saveCataloguePack({ ...input, duplicateReason: 'A kit of its own' } as never)).toBe('waiting');
    expect(approvals.ask).toHaveBeenCalledOnce();
  });

  // AIV-P2-244. SAFETY: mutation check: made `guarded` apply for every role -> this test failed (the restore was applied)
  it('a restore only asks, as the entryState change; nothing is applied until a second person agrees', async () => {
    const input = { version: 3, revision: 0, entry: 'skill', skill: 'kubernetes', to: 'draft', reason: 'x'.repeat(10) };
    roles.set('tom.b@example.com', 'quality');
    session.mockResolvedValue(TOM);
    expect(await setCatalogueEntryState(input as never)).toBe('waiting');
    expect(approvals.ask).toHaveBeenCalledWith({
      actorId: TOM,
      action: 'master_data.publish',
      input: { kind: 'entryState', input },
    });
    expect(setEntryState).not.toHaveBeenCalled();
  });

  // AIV-P2-244: the roles without master_data.edit are those without master_data.publish.
  it.each(['admin', 'view_only', 'support'] as const)(
    'a %s cannot restore: 403, nothing asked and nothing applied',
    async (role) => {
      roles.set('tom.b@example.com', role);
      session.mockResolvedValue(TOM);
      const input = {
        version: 3,
        revision: 0,
        entry: 'skill',
        skill: 'kubernetes',
        to: 'draft',
        reason: 'x'.repeat(10),
      };
      await expect(setCatalogueEntryState(input as never)).rejects.toThrow('NEXT_HTTP_ERROR_FALLBACK;403');
      expect(approvals.ask).not.toHaveBeenCalled();
      expect(setEntryState).not.toHaveBeenCalled();
    },
  );

  it('the preview reads what a master data request would change, from its stored input, as the person who asked', async () => {
    const input = { version: 3, revision: 0, adding: true, key: 'fintech', label: 'Fintech' };
    const change = { group: 'packs', kind: 'added', id: 'fintech', name: 'Fintech', fields: [] };
    approvals.waiting.mockResolvedValue([
      { ...suspension, action: 'master_data.publish', input: { kind: 'pack', input }, askedBy: TOM },
    ]);
    session.mockResolvedValue(PIA);
    dryRun.mockResolvedValueOnce([change]);
    expect(await previewRequest(suspension.id)).toEqual({ changes: [change], refused: false });
    expect(dryRun).toHaveBeenCalledWith('saveDraftPack', TOM, input);
    // A save that would no longer go through says so; a suspension has no master data to show.
    dryRun.mockRejectedValueOnce(new CatalogueError('stale'));
    expect(await previewRequest(suspension.id)).toEqual({ changes: null, refused: true });
    // A read that failed is a failure, never "refuse it": the request may be perfectly good.
    dryRun.mockRejectedValueOnce(new Error('connection timeout'));
    await expect(previewRequest(suspension.id)).rejects.toThrow('connection timeout');
    approvals.waiting.mockResolvedValue([suspension]);
    expect(await previewRequest(suspension.id)).toEqual({ changes: null, refused: false });
    expect(saveDraftPack).not.toHaveBeenCalled();
  });

  // SAFETY: mutation check: removed `await platformOperator(request.action)` from previewRequest -> this test failed
  it('a role that may not do the action cannot read its preview: Support gets 403 for a master data request', async () => {
    approvals.waiting.mockResolvedValue([
      { ...suspension, action: 'master_data.publish', input: { kind: 'pack', input: {} }, askedBy: PIA },
    ]);
    roles.set('tom.b@example.com', 'support');
    session.mockResolvedValue(TOM);
    await expect(previewRequest(suspension.id)).rejects.toThrow('NEXT_HTTP_ERROR_FALLBACK;403');
    expect(dryRun).not.toHaveBeenCalled();
  });

  it('refusing sends the decider and the request to the contract, which checks both people', async () => {
    session.mockResolvedValue(THEO);
    await refuseRequest(suspension.id);
    expect(approvals.refuse).toHaveBeenCalledWith({ actorId: THEO, requestId: suspension.id, alsoNeeds: [] });
    expect(changeStatus).not.toHaveBeenCalled();
  });

  it("the home lists what the role may act on: the workspace by name, who asked, and whether it is the caller's own", async () => {
    approvals.waiting.mockResolvedValue([
      suspension,
      { ...suspension, id: 'r2', action: 'team.owner', input: { kind: 'none', input: {} }, askedBy: THEO },
    ]);
    session.mockResolvedValue(PIA);
    expect(await waitingRequests()).toEqual([
      {
        id: suspension.id,
        what: 'suspend',
        subject: 'Demo Hiring Co',
        reason: 'Pilot ended on 30 Nov 2026',
        askedByName: 'Pia Platform',
        askedAt: suspension.askedAt,
        expiresAt: suspension.expiresAt,
        mine: true,
      },
      expect.objectContaining({ id: 'r2', what: 'unknown', askedByName: 'Theo Platform', mine: false }),
    ]);
    // An Admin may not make an Owner, so never sees that request; Support may do neither.
    roles.set('tom.b@example.com', 'admin');
    session.mockResolvedValue(TOM);
    expect((await waitingRequests())?.map((r) => r.id)).toEqual([suspension.id]);
    roles.set('tom.b@example.com', 'support');
    expect(await waitingRequests()).toEqual([]);
  });

  it('a failed read is null, so only that list shows the error', async () => {
    approvals.waiting.mockRejectedValue(new Error('down'));
    session.mockResolvedValue(PIA);
    expect(await waitingRequests()).toBeNull();
  });
});

const news620 = (over: object = {}) => ({
  roles: ['admin', 'recruiter'],
  scope: 'all',
  problemId: null,
  workspaceIds: [],
  service: false,
  kind: 'good_to_know',
  title: 'Planned maintenance on Friday',
  body: 'Credalent is read-only on Friday evening.',
  button: 'Read more',
  target: 'help',
  at: null,
  ...over,
});
const newsRequest = (m: object, id: string | null = null, askedBy = PIA) => ({
  id: '0190d4a2-0000-7000-8000-0000000000e7',
  action: 'news.send_many',
  input: { kind: 'message', input: { id, message: m } },
  askedBy,
  askedAt: new Date('2026-12-26T09:00:00Z'),
  expiresAt: new Date('2026-12-27T09:00:00Z'),
});
const saveNews = (m: object, id: string | null = null) =>
  id === null ? operatorModule.createMessage(m as never) : operatorModule.changeMessage(id, m as never);

// AIV-P2-226 (ADR-029 point 6): a message to more than 500 people only asks; a second person with the message's own
// rights agrees. The agreement itself and the send are on real PostgreSQL in ops-second-person.test.ts.
describe('a message to more than 500 people', () => {
  const TOM = '0190d4a2-0000-7000-8000-00000000a006';
  const PLANNED = '0190d4a2-0000-7000-8000-0000000019b1';
  const RANIA_SUPPORT = '0190d4a2-0000-7000-8000-00000000a005';

  beforeEach(() => {
    users[TOM] = { id: TOM, email: 'tom.b@example.com', displayName: 'Tom B', createdAt: new Date(0) };
    roles.set('tom.b@example.com', 'marketing');
    session.mockResolvedValue(PIA);
  });

  it('Scenario Outline: The limit is counted on the server: 500 people goes at once, with no second person', async () => {
    news.expected.mockResolvedValue(500);
    expect(await saveNews(news620())).toBeUndefined();
    expect(news.create).toHaveBeenCalledWith(PIA, news620(), undefined);
    expect(approvals.ask).not.toHaveBeenCalled();
  });

  // SAFETY: mutation check: applied every count in sendMessage (`if (true)`) -> this test failed (created, nothing asked)
  it('Scenario Outline: 501 people only asks: nothing is stored or sent, also for a planned message that is changed', async () => {
    news.expected.mockResolvedValue(501);
    expect(await saveNews(news620())).toBe('waiting');
    expect(approvals.ask).toHaveBeenLastCalledWith({
      actorId: PIA,
      action: 'news.send_many',
      input: { kind: 'message', input: { id: null, message: news620() } },
    });
    expect(await saveNews(news620(), PLANNED)).toBe('waiting');
    expect(news.expected).toHaveBeenLastCalledWith(news620(), PLANNED);
    expect(approvals.ask).toHaveBeenLastCalledWith(
      expect.objectContaining({ input: { kind: 'message', input: { id: PLANNED, message: news620() } } }),
    );
    expect(news.create).not.toHaveBeenCalled();
    expect(news.change).not.toHaveBeenCalled();
  });

  it('Marketing asks too; Support (Tom B) gets 403 for the save, and an "act now" message is 403 for Marketing', async () => {
    news.expected.mockResolvedValue(620);
    session.mockResolvedValue(TOM);
    expect(await saveNews(news620())).toBe('waiting');
    await expect(saveNews(news620({ kind: 'act_now' }))).rejects.toThrow('NEXT_HTTP_ERROR_FALLBACK;403');
    roles.set('tom.b@example.com', 'support');
    await expect(saveNews(news620())).rejects.toThrow('NEXT_HTTP_ERROR_FALLBACK;403');
    expect(approvals.ask).toHaveBeenCalledOnce();
    expect(news.create).not.toHaveBeenCalled();
  });

  it('what the module would refuse (a past time, nobody to tell, a message that has gone) never becomes a request', async () => {
    news.expected.mockRejectedValue(new BroadcastError('past_time'));
    await expect(saveNews(news620())).rejects.toMatchObject({ code: 'past_time' });
    expect(approvals.ask).not.toHaveBeenCalled();
    expect(news.create).not.toHaveBeenCalled();
  });

  it('Scenario: Ask, then agree: Theo agreeing sends it as Pia, with the agreement run in the send', async () => {
    approvals.waiting.mockResolvedValue([newsRequest(news620())]);
    session.mockResolvedValue(THEO);
    await agreeRequest(newsRequest(news620()).id);
    expect(news.create).toHaveBeenCalledWith(PIA, news620(), expect.any(Function));
    expect(approvals.agree).toHaveBeenCalledWith('tx', {
      actorId: THEO,
      requestId: newsRequest(news620()).id,
      action: 'news.send_many',
      input: newsRequest(news620()).input,
      alsoNeeds: [],
    });
    // A change goes to the planned message it names.
    approvals.waiting.mockResolvedValue([newsRequest(news620(), PLANNED)]);
    await agreeRequest(newsRequest(news620()).id);
    expect(news.change).toHaveBeenCalledWith(PIA, PLANNED, news620(), expect.any(Function));
  });

  it("Pia gets 403 for her own request, and Support for anyone's: nothing is sent", async () => {
    approvals.waiting.mockResolvedValue([newsRequest(news620())]);
    await expect(agreeRequest(newsRequest(news620()).id)).rejects.toThrow('NEXT_HTTP_ERROR_FALLBACK;403');
    roles.set('tom.b@example.com', 'support');
    session.mockResolvedValue(TOM);
    await expect(agreeRequest(newsRequest(news620()).id)).rejects.toThrow('NEXT_HTTP_ERROR_FALLBACK;403');
    expect(news.create).not.toHaveBeenCalled();
  });

  // The refusal itself is the approvals contract's, on real PostgreSQL (ops-second-person.test.ts): here, that the
  // console hands it the rights the stored message needs, for agreeing and for refusing.
  // SAFETY: mutation check: passed `alsoNeeds: []` from agreeRequest and refuseRequest -> all three cases failed
  it.each([
    ['an "Act now" message', { kind: 'act_now' }, ['news.act_now']],
    ['a message to workspaces chosen from a list', { scope: 'chosen', workspaceIds: [GULF] }, ['workspaces.view']],
    [
      'an "Act now" message to chosen workspaces',
      { kind: 'act_now', scope: 'chosen' },
      ['news.act_now', 'workspaces.view'],
    ],
  ])('Scenario Outline: agreeing to or refusing %s asks its own rights of both people', async (_what, over, rights) => {
    approvals.waiting.mockResolvedValue([newsRequest(news620(over))]);
    session.mockResolvedValue(THEO);
    await agreeRequest(newsRequest(news620()).id);
    expect(approvals.agree).toHaveBeenCalledWith('tx', expect.objectContaining({ actorId: THEO, alsoNeeds: rights }));
    await refuseRequest(newsRequest(news620()).id);
    expect(approvals.refuse).toHaveBeenCalledWith({
      actorId: THEO,
      requestId: newsRequest(news620()).id,
      alsoNeeds: rights,
    });
  });

  it("the contract's refusal of a role without those rights reaches the caller, and nothing is sent after it", async () => {
    approvals.waiting.mockResolvedValue([newsRequest(news620({ kind: 'act_now' }))]);
    approvals.agree.mockRejectedValueOnce(new ApprovalError('role_refused'));
    session.mockResolvedValue(TOM);
    await expect(agreeRequest(newsRequest(news620()).id)).rejects.toMatchObject({ code: 'role_refused' });
  });

  it('refusing a request that is no longer waiting is left to the contract, with no further rights', async () => {
    approvals.waiting.mockResolvedValue([]);
    session.mockResolvedValue(THEO);
    await refuseRequest('0190d4a2-0000-7000-8000-0000000000e9');
    expect(approvals.refuse).toHaveBeenCalledWith(expect.objectContaining({ alsoNeeds: [] }));
  });

  // SAFETY: mutation check: returned `workspaces: []`, `problem: null` and `replaces: null` from previewRequest -> the three audience tests below failed
  it('Scenario: The second person reads all of it first: chosen workspaces are shown by name, with the count read now and every word', async () => {
    const OTHER = '0190d4a2-0000-7000-8000-0000000000b9';
    const m = news620({ scope: 'chosen', workspaceIds: [GULF, DEMO], at: { day: '2026-12-28', time: '09:00' } });
    approvals.waiting.mockResolvedValue([newsRequest(m)]);
    news.expected.mockResolvedValue(620);
    listSummaries.mockResolvedValue({
      total: 3,
      summaries: [
        { ...summary, id: OTHER, name: 'Not Chosen Co' },
        { ...summary, id: GULF, name: 'Gulf Talent Partners' },
        { ...summary, id: DEMO, name: 'Demo Hiring Co' },
      ],
    });
    session.mockResolvedValue(THEO);
    const { problemId: _, workspaceIds: __, ...words } = m as Record<string, unknown>;
    expect(await previewRequest(newsRequest(m).id)).toEqual({
      changes: null,
      refused: false,
      message: {
        ...words,
        count: 620,
        workspaces: [
          { id: DEMO, name: 'Demo Hiring Co' },
          { id: GULF, name: 'Gulf Talent Partners' },
        ],
        problem: null,
        replaces: null,
      },
    });
    // What can no longer be sent reads as refused, so Agree stays off.
    news.expected.mockRejectedValue(new BroadcastError('past_time'));
    expect(await previewRequest(newsRequest(m).id)).toEqual({ changes: null, refused: true });
    // Marketing may not name workspaces, so may not read or agree to this one.
    session.mockResolvedValue(TOM);
    await expect(previewRequest(newsRequest(m).id)).rejects.toThrow('NEXT_HTTP_ERROR_FALLBACK;403');
  });

  it('a message to the workspaces a known problem hit names the problem, read now; no workspace list is read for it', async () => {
    const PROBLEM = '0190d4a2-0000-7000-8000-0000000019c1';
    const m = news620({ scope: 'problem', problemId: PROBLEM });
    approvals.waiting.mockResolvedValue([newsRequest(m)]);
    news.expected.mockResolvedValue(620);
    // Read by its id: the list of open problems would lose one that was fixed while the request waited.
    supportConsole.listProblems.mockResolvedValue([]);
    supportConsole.getProblem.mockResolvedValue({ problem: { id: PROBLEM, title: 'CV uploads fail', status: 'open' } });
    listSummaries.mockClear();
    session.mockResolvedValue(TOM);
    expect((await previewRequest(newsRequest(m).id)).message).toMatchObject({
      scope: 'problem',
      problem: { title: 'CV uploads fail', fixed: false },
      workspaces: [],
    });
    expect(supportConsole.getProblem).toHaveBeenCalledWith(PROBLEM);
    expect(listSummaries).not.toHaveBeenCalled();
    // SAFETY: mutation check: read the title from listProblems() again -> this test failed (no problem named)
    // Fixed, with everyone told: no longer in the list of open problems, still named, and said to be fixed.
    supportConsole.getProblem.mockResolvedValue({
      problem: { id: PROBLEM, title: 'CV uploads fail', status: 'fixed' },
    });
    expect((await previewRequest(newsRequest(m).id)).message?.problem).toEqual({
      title: 'CV uploads fail',
      fixed: true,
    });
    // A problem that no longer exists names nothing, and the page then keeps Agree off; any other failure is not that.
    supportConsole.getProblem.mockRejectedValue(new SupportError('not_found'));
    expect((await previewRequest(newsRequest(m).id)).message?.problem).toBeNull();
    supportConsole.getProblem.mockRejectedValue(new Error('down'));
    await expect(previewRequest(newsRequest(m).id)).rejects.toThrow('down');
  });

  it('a change shows the planned message it replaces, as it is stored now: its title and its time', async () => {
    const m = news620({ title: 'Maintenance moves to Saturday' });
    approvals.waiting.mockResolvedValue([newsRequest(m, PLANNED)]);
    news.expected.mockResolvedValue(620);
    const sendAt = new Date('2026-12-28T05:00:00Z');
    news.get.mockResolvedValue({ title: 'Planned maintenance on Friday', body: 'Old words.', sendAt, heldAt: null });
    session.mockResolvedValue(THEO);
    const shown = await previewRequest(newsRequest(m).id);
    expect(news.get).toHaveBeenCalledWith(PLANNED);
    expect(shown.message).toMatchObject({
      title: 'Maintenance moves to Saturday',
      replaces: { title: 'Planned maintenance on Friday', sendAt, held: false },
    });
    news.get.mockResolvedValue({ title: 'Planned maintenance on Friday', sendAt, heldAt: new Date() });
    expect((await previewRequest(newsRequest(m).id)).message?.replaces?.held).toBe(true);
  });

  it('the home lists a message by its title; Marketing sees no "act now" request of someone else\'s, and does see its own', async () => {
    approvals.waiting.mockResolvedValue([newsRequest(news620({ kind: 'act_now' }))]);
    session.mockResolvedValue(THEO);
    expect(await waitingRequests()).toEqual([
      expect.objectContaining({ what: 'message', subject: 'Planned maintenance on Friday', reason: null, mine: false }),
    ]);
    session.mockResolvedValue(TOM);
    expect(await waitingRequests()).toEqual([]);
    approvals.waiting.mockResolvedValue([newsRequest(news620(), PLANNED, TOM)]);
    expect(await waitingRequests()).toEqual([expect.objectContaining({ what: 'messageChange', mine: true })]);
  });

  // AIV-P2-227. SAFETY: mutation check: required `operatorMay(role, r.action)` of the asker too -> this test failed
  it('a person who asked still sees their own request after moving to a role that may not do it, to take it back', async () => {
    approvals.waiting.mockResolvedValue([newsRequest(news620({ kind: 'act_now' }), null, TOM)]);
    roles.set('tom.b@example.com', 'support');
    session.mockResolvedValue(TOM);
    expect(await waitingRequests()).toEqual([expect.objectContaining({ what: 'message', mine: true })]);
    // Someone else in that role sees nothing of it.
    users[RANIA_SUPPORT] = {
      id: RANIA_SUPPORT,
      email: 'rania.k@example.com',
      displayName: 'Rania K',
      createdAt: new Date(0),
    };
    roles.set('rania.k@example.com', 'support');
    session.mockResolvedValue(RANIA_SUPPORT);
    expect(await waitingRequests()).toEqual([]);
  });
});

// AIV-P2-201: the team list joins the team's rows with identity's names and last-active times.
const member = (over: object) => ({ paused: false, lastDay: null, mfaAt: null, configured: false, ...over });
describe('teamList', () => {
  const members = [
    member({ id: 'row-pia', email: 'pia.platform@example.com', userId: PIA, role: 'owner', configured: true }),
    member({
      id: 'theo.platform@example.com',
      email: 'theo.platform@example.com',
      userId: null,
      role: 'owner',
      configured: true,
    }),
    member({ id: 'row-nadia', email: 'nadia@example.com', userId: NADIA, role: 'support', paused: true }),
  ];

  it('Scenario: The team list: each person with name, role and last active; her own row is marked', async () => {
    teamMembers.mockResolvedValue(members);
    const seen = new Date('2026-12-26T06:00:00Z');
    lastActive.mockResolvedValue(new Map([[PIA, seen]]));
    session.mockResolvedValue(PIA);
    expect((await teamList()).rows).toEqual([
      {
        key: 'row-pia',
        name: 'Pia Platform',
        email: 'pia.platform@example.com',
        role: 'owner',
        paused: false,
        mfaAt: null,
        lastActiveAt: seen,
        you: true,
        openId: 'row-pia',
      },
      // Not signed in yet: no identity user, so no name and no last-active time; and no page, since the only key of a
      // configured Owner with no row is their email, which no address may carry.
      expect.objectContaining({
        key: 'theo.platform@example.com',
        name: null,
        lastActiveAt: null,
        you: false,
        openId: null,
      }),
      expect.objectContaining({ key: 'row-nadia', name: 'Nadia Freelance', role: 'support', paused: true }),
    ]);
    expect(lastActive).toHaveBeenCalledWith([PIA, NADIA]);
  });

  // SAFETY: mutation check: teamList asked for 'console.open' in place of 'team.manage' -> this test and the role table above failed
  it('Scenario: Other roles are refused: Support gets 403 and the team is never read', async () => {
    users[NADIA] = { ...users[NADIA], email: 'nadia@example.com' } as User;
    roles.set('nadia@example.com', 'support');
    session.mockResolvedValue(NADIA);
    await expect(teamList()).rejects.toThrow('NEXT_HTTP_ERROR_FALLBACK;403');
    expect(teamMembers).not.toHaveBeenCalled();
    expect(getUser).not.toHaveBeenCalledWith(PIA);
  });
});

// AIV-P2-202, AIV-P2-203: the console's changes to the operator team. The team module is replaced: who may act on whom
// is tests/integration/src/ops-team.test.ts; here, which permission each change asks for, what is queued with it, and
// what a second person's agreement applies.
const asks = (kind: string, input: object) => ({ id: kind, input: { kind, input } });

describe('the operator team: invitations, roles and removals', () => {
  const LINA = '0190d4a2-0000-7000-8000-00000000a007';
  const ROW = '0190d4a2-0000-7000-8000-0000000000d1';
  const pia = { name: 'Pia Platform', shortName: 'Pia', email: 'pia.platform@example.com', workspace: 'Credalent' };
  const sales = { emails: ['adam@example.com'], role: 'sales' as const, lastDay: '2027-01-31' };
  const owner = { emails: ['sami@example.com'], role: 'owner' as const, lastDay: null };
  const invitation = {
    id: 'inv-1',
    email: 'adam@example.com',
    role: 'sales',
    lastDay: '2027-01-31',
    expiresAt: new Date('2027-01-02T09:00:00Z'),
  };
  const person = (over: object = {}) => ({
    id: ROW,
    email: 'nadia@example.com',
    userId: NADIA,
    role: 'support',
    paused: false,
    lastDay: null,
    mfaAt: null,
    configured: false,
    joinedAt: new Date('2026-11-03T08:00:00Z'),
    ...over,
  });

  beforeEach(() => {
    users[LINA] = { id: LINA, email: 'lina.h@example.com', displayName: 'Lina H', createdAt: new Date(0) };
    roles.set('lina.h@example.com', 'admin');
    notifications.on = true;
    session.mockResolvedValue(PIA);
    teamConsole.invite.mockResolvedValue([{ invitation, token: 'secret-token' }]);
    teamConsole.person.mockResolvedValue(person());
    approvals.waiting.mockResolvedValue([]);
  });

  // AIV-P2-237: the page is told what already waits about this person, and about nobody else.
  it('a person’s page knows the roles and the removal that wait for them', async () => {
    const other = '0190d4a2-0000-7000-8000-0000000000d2';
    supportConsole.openCounts.mockResolvedValue({});
    listPlatformEntries.mockResolvedValue({ entries: [], nextCursor: null });
    approvals.waiting.mockResolvedValue([
      asks('teamRole', { operatorId: ROW, role: 'owner' }),
      asks('teamRole', { operatorId: other, role: 'admin' }),
      asks('teamRemove', { operatorId: other, toUserId: null }),
      asks('places', { operatorId: ROW }),
    ]);
    expect((await operatorModule.teamPerson(ROW))?.waiting).toEqual({ roles: ['owner'], remove: false });
    expect(approvals.waiting).toHaveBeenCalledTimes(1);
    approvals.waiting.mockResolvedValue([asks('teamRemove', { operatorId: ROW, toUserId: null })]);
    expect((await operatorModule.teamPerson(ROW))?.waiting).toEqual({ roles: [], remove: true });
  });

  it('Scenario: Invite two people: the invitation is applied as the caller, with its email queued in its transaction', async () => {
    expect(await operatorModule.inviteOperators(sales)).toEqual([
      // Sending is on: the link goes by email and is never given to the page.
      { email: 'adam@example.com', link: null, sent: true },
    ]);
    const [input, options] = teamConsole.invite.mock.calls[0] as [unknown, { withLink: Function; agreed?: unknown }];
    expect(input).toEqual({ actorId: PIA, ...sales });
    expect(options.agreed).toBeUndefined();
    await options.withLink('tx', invitation, 'secret-token');
    expect(queueOperatorEmail).toHaveBeenCalledWith(expect.anything(), 'tx', {
      template: 'operator-invitation',
      to: 'adam@example.com',
      causedBy: 'inv-1',
      sender: pia,
      data: {
        role: 'sales',
        lastDay: new Date('2027-01-31T12:00:00.000Z'),
        expiresAt: invitation.expiresAt,
        link: 'https://app.credalent.example/invite/team?token=secret-token',
      },
    });
    expect(approvals.ask).not.toHaveBeenCalled();
  });

  it('where sending is off, nothing is queued and each new link is given once to copy; an address already invited gets none', async () => {
    notifications.on = false;
    teamConsole.invite.mockResolvedValue([
      { invitation, token: 'secret-token' },
      { invitation: { ...invitation, email: 'priya@example.com' }, token: null },
    ]);
    expect(await operatorModule.inviteOperators(sales)).toEqual([
      { email: 'adam@example.com', link: 'https://app.credalent.example/invite/team?token=secret-token', sent: true },
      { email: 'priya@example.com', link: null, sent: false },
    ]);
    expect(teamConsole.invite.mock.calls[0]?.[1]).not.toHaveProperty('withLink');
    expect(queueOperatorEmail).not.toHaveBeenCalled();
  });

  // SAFETY: mutation check: inviteOperators asked for 'team.manage' whatever the role -> this test failed (the invitation was applied)
  it('Scenario: Who may invite whom: Lina H, an Admin, gets 403 for an Owner invitation and nothing is asked or sent', async () => {
    session.mockResolvedValue(LINA);
    await expect(operatorModule.inviteOperators(owner)).rejects.toThrow('NEXT_HTTP_ERROR_FALLBACK;403');
    expect(teamConsole.invite).not.toHaveBeenCalled();
    expect(approvals.ask).not.toHaveBeenCalled();
    // Every other role she invites alone.
    expect(await refused(() => operatorModule.inviteOperators(sales))).toBe(false);
  });

  it('Scenario: A new Owner needs a second person: Pia only asks; the invitation is checked, not made, and nothing is sent', async () => {
    expect(await operatorModule.inviteOperators(owner)).toBe('waiting');
    // Run and rolled back first, so an invitation its rules refuse never waits.
    expect(teamConsole.invite.mock.calls).toEqual([[{ actorId: PIA, ...owner }, { check: true }]]);
    expect(approvals.ask).toHaveBeenCalledWith({
      actorId: PIA,
      action: 'team.owner',
      input: { kind: 'teamInvite', input: owner },
    });
    expect(queueOperatorEmail).not.toHaveBeenCalled();
  });

  it('an Owner invitation its rules refuse (already on the team) is refused to the form and never waits', async () => {
    teamConsole.invite.mockRejectedValue(new Error('already on the team'));
    await expect(operatorModule.inviteOperators(owner)).rejects.toThrow('already on the team');
    expect(approvals.ask).not.toHaveBeenCalled();
  });

  it('when Theo agrees, the invitation is sent as Pia, with the agreement run in its transaction', async () => {
    const request = {
      id: 'r-owner',
      action: 'team.owner',
      input: { kind: 'teamInvite', input: owner },
      askedBy: PIA,
      askedAt: new Date('2026-12-26T09:00:00Z'),
      expiresAt: new Date('2026-12-27T09:00:00Z'),
    };
    approvals.waiting.mockResolvedValue([request]);
    session.mockResolvedValue(THEO);
    await agreeRequest('r-owner');
    const [input, options] = teamConsole.invite.mock.calls[0] as [unknown, { agreed: Function; withLink: Function }];
    expect(input).toEqual({ actorId: PIA, ...owner });
    await options.agreed('tx');
    expect(approvals.agree).toHaveBeenCalledWith('tx', {
      actorId: THEO,
      requestId: 'r-owner',
      action: 'team.owner',
      input: request.input,
      alsoNeeds: [],
    });
    // The email is from the person who asked.
    await options.withLink('tx', invitation, 't');
    expect(queueOperatorEmail.mock.calls[0]?.[2]).toMatchObject({ sender: pia });
    // The home names who would be invited, to the roles that may make an Owner only.
    expect(await waitingRequests()).toEqual([
      expect.objectContaining({ what: 'teamInvite', subject: 'sami@example.com', askedByName: 'Pia Platform' }),
    ]);
    session.mockResolvedValue(LINA);
    expect(await waitingRequests()).toEqual([]);
    await expect(agreeRequest('r-owner')).rejects.toThrow('NEXT_HTTP_ERROR_FALLBACK;403');
  });

  it('"Send again" makes a new link as the caller and emails it; where sending is off the link is given once', async () => {
    expect(await operatorModule.resendOperatorInvitation('inv-1')).toEqual({ ok: true, link: null });
    const [input, withLink] = teamConsole.resendInvitation.mock.calls[0] as [unknown, Function];
    expect(input).toEqual({ actorId: PIA, invitationId: 'inv-1' });
    await withLink('tx', invitation, 'new-token');
    expect(queueOperatorEmail.mock.calls[0]?.[2]).toMatchObject({ template: 'operator-invitation', causedBy: 'inv-1' });
    notifications.on = false;
    expect(await operatorModule.resendOperatorInvitation('inv-1')).toEqual({
      ok: true,
      link: 'https://app.credalent.example/invite/team?token=new-token',
    });
    await operatorModule.takeBackOperatorInvitation('inv-1');
    expect(teamConsole.takeBackInvitation).toHaveBeenCalledWith({ actorId: PIA, invitationId: 'inv-1' });
  });

  it('Scenario: Change a role: applied alone, with "your role changed" queued in the same transaction', async () => {
    await operatorModule.changeOperatorRole(ROW, 'quality');
    const [input, options] = teamConsole.changeRole.mock.calls[0] as [unknown, { told: Function }];
    expect(input).toEqual({ actorId: PIA, operatorId: ROW, role: 'quality' });
    await options.told('tx', person());
    expect(queueOperatorEmail).toHaveBeenCalledWith(expect.anything(), 'tx', {
      template: 'operator-role-changed',
      to: 'nadia@example.com',
      causedBy: ROW,
      sender: pia,
      data: { from: 'support', to: 'quality', link: 'https://app.credalent.example/ops' },
    });
    // Where sending is off the change goes through and the person is simply not emailed.
    notifications.on = false;
    teamConsole.changeRole.mockClear();
    await operatorModule.changeOperatorRole(ROW, 'sales');
    expect(teamConsole.changeRole.mock.calls[0]?.[1]).not.toHaveProperty('told');
  });

  // SAFETY: mutation check: changeOperatorRole and removeOperator asked for 'team.manage' whatever the roles -> this test failed
  it('Scenario Outline: Refused on the server: an Admin gets 403 for making, demoting or removing an Owner', async () => {
    session.mockResolvedValue(LINA);
    await expect(operatorModule.changeOperatorRole(ROW, 'owner')).rejects.toThrow('NEXT_HTTP_ERROR_FALLBACK;403');
    teamConsole.person.mockResolvedValue(person({ role: 'owner' }));
    await expect(operatorModule.changeOperatorRole(ROW, 'admin')).rejects.toThrow('NEXT_HTTP_ERROR_FALLBACK;403');
    await expect(operatorModule.removeOperator(ROW, null)).rejects.toThrow('NEXT_HTTP_ERROR_FALLBACK;403');
    expect(teamConsole.changeRole).not.toHaveBeenCalled();
    expect(teamConsole.remove).not.toHaveBeenCalled();
    expect(approvals.ask).not.toHaveBeenCalled();
  });

  it('Scenario: Removing an Owner needs two people: Pia only asks, after the removal is checked; a refusal never waits', async () => {
    teamConsole.person.mockResolvedValue(person({ role: 'owner' }));
    expect(await operatorModule.removeOperator(ROW, null)).toBe('waiting');
    expect(teamConsole.remove.mock.calls).toEqual([
      [{ actorId: PIA, operatorId: ROW, toUserId: null }, { check: true }],
    ]);
    expect(approvals.ask).toHaveBeenCalledWith({
      actorId: PIA,
      action: 'team.owner',
      input: { kind: 'teamRemove', input: { operatorId: ROW, toUserId: null } },
    });
    // With only two Owners the check refuses, and nothing is asked.
    approvals.ask.mockClear();
    teamConsole.remove.mockRejectedValueOnce(new Error('There must always be two owners.'));
    await expect(operatorModule.removeOperator(ROW, null)).rejects.toThrow('There must always be two owners.');
    expect(approvals.ask).not.toHaveBeenCalled();
    // Making an Owner asks too, and the home names the person by name.
    teamConsole.person.mockResolvedValue(person());
    expect(await operatorModule.changeOperatorRole(ROW, 'owner')).toBe('waiting');
    approvals.waiting.mockResolvedValue([
      {
        id: 'r-role',
        action: 'team.owner',
        input: { kind: 'teamRole', input: { operatorId: ROW, role: 'owner' } },
        askedBy: PIA,
        askedAt: new Date(0),
        expiresAt: new Date(1),
      },
    ]);
    expect(await waitingRequests()).toEqual([
      expect.objectContaining({ what: 'teamRole', subject: 'Nadia Freelance', to: 'owner' }),
    ]);
  });

  it('Scenario: Hand over, then remove: applied alone for a non-Owner, with the support hand-over wired into its transaction', async () => {
    await operatorModule.removeOperator(ROW, THEO);
    expect(teamConsole.remove).toHaveBeenCalledWith({ actorId: PIA, operatorId: ROW, toUserId: THEO }, {});
    const moving = { actorId: PIA, fromUserId: NADIA, toUserId: THEO };
    supportConsole.handOver.mockResolvedValue(2);
    expect(await teamPorts.handOver?.('tx', moving)).toBe(2);
    expect(supportConsole.handOver).toHaveBeenCalledWith('tx', moving);
  });

  it('a person who is no longer on the team is refused before anything is asked or applied', async () => {
    teamConsole.person.mockResolvedValue(null);
    await expect(operatorModule.changeOperatorRole(ROW, 'quality')).rejects.toThrow(
      'This person is no longer on the team.',
    );
    await expect(operatorModule.removeOperator(ROW, null)).rejects.toThrow('This person is no longer on the team.');
    expect(teamConsole.changeRole).not.toHaveBeenCalled();
    expect(teamConsole.remove).not.toHaveBeenCalled();
  });

  it('Scenario: Pause and sign out: both as the caller; signing out ends the person’s sessions through identity', async () => {
    await operatorModule.pauseOperator(ROW, true);
    expect(teamConsole.setPaused).toHaveBeenCalledWith({ actorId: PIA, operatorId: ROW, paused: true });
    await operatorModule.signOutOperator(ROW);
    const [input, revoke] = teamConsole.signOut.mock.calls[0] as [unknown, (userId: string) => Promise<void>];
    expect(input).toEqual({ actorId: PIA, operatorId: ROW });
    await revoke(NADIA);
    expect(revokeSessions).toHaveBeenCalledWith(NADIA);
    await operatorModule.setOperatorLastDay(ROW, '2027-01-31');
    expect(teamConsole.setLastDay).toHaveBeenCalledWith({ actorId: PIA, operatorId: ROW, lastDay: '2027-01-31' });
  });

  it('the team list shows the invitations nobody accepted yet, after the team, with who sent each', async () => {
    teamMembers.mockResolvedValue([]);
    teamConsole.invitations.mockResolvedValue([
      {
        id: 'inv-1',
        email: 'adam@example.com',
        role: 'sales',
        invitedBy: PIA,
        createdAt: new Date('2026-12-25T10:00:00Z'),
        lastDay: null,
        // The module's answer: in its 7 days, its inviter still able to invite, its last day ahead. Here it is not.
        usable: false,
      },
    ]);
    const list = await teamList();
    expect(list.emails).toBe(true);
    expect(list.rows).toEqual([
      {
        key: 'inv-1',
        name: null,
        email: 'adam@example.com',
        role: 'sales',
        paused: false,
        mfaAt: null,
        lastActiveAt: null,
        you: false,
        openId: null,
        invited: {
          by: 'Pia Platform',
          at: new Date('2026-12-25T10:00:00Z'),
          expired: true,
          may: { sendAgain: true, takeBack: true },
        },
      },
    ]);
    // What a row offers follows the team rules: an Owner invitation that ran out is not sent again by anyone, and an
    // Admin is offered nothing on an Owner invitation, open or not.
    const pending = (role: string, usable: boolean, lastDay: string | null = null) => [
      { id: 'inv-2', email: 'sami@example.com', role, invitedBy: PIA, createdAt: new Date(0), lastDay, usable },
    ];
    teamConsole.invitations.mockResolvedValue(pending('owner', false));
    expect((await teamList()).rows[0]?.invited).toMatchObject({
      expired: true,
      may: { sendAgain: false, takeBack: true },
    });
    // An invitation whose last day has passed is invited again with a new day, not sent again.
    teamConsole.invitations.mockResolvedValue(pending('sales', false, '2000-01-01'));
    expect((await teamList()).rows[0]?.invited?.may).toEqual({ sendAgain: false, takeBack: true });
    teamConsole.invitations.mockResolvedValue(pending('owner', true));
    expect((await teamList()).rows[0]?.invited?.may).toEqual({ sendAgain: true, takeBack: true });
    session.mockResolvedValue(LINA);
    expect((await teamList()).rows[0]?.invited?.may).toEqual({ sendAgain: false, takeBack: false });
    teamConsole.invitations.mockResolvedValue([]);
  });

  it('a person’s page: who they are, what the caller may do, the requests they hold, who could take them, and "Lately"', async () => {
    supportConsole.heldBy.mockResolvedValue([
      { requestId: 'q1', number: 'CR-2041' },
      { requestId: 'q2', number: 'CR-2043' },
    ]);
    supportConsole.openCounts.mockResolvedValue({});
    roles.set('nadia@example.com', 'support');
    const at = new Date('2026-12-26T05:12:00Z');
    listPlatformEntries.mockResolvedValue({
      entries: [{ id: 'e1', action: 'support.team_replied', occurredAt: at, after: { workspaceId: DEMO }, note: 'n' }],
      nextCursor: null,
    });
    const page = await operatorModule.teamPerson(ROW);
    expect(page).toMatchObject({
      id: ROW,
      name: 'Nadia Freelance',
      email: 'nadia@example.com',
      role: 'support',
      you: false,
      signedIn: true,
      held: ['CR-2041', 'CR-2043'],
      // What and when only: no value and no reason of an entry reaches the page.
      lately: [{ id: 'e1', action: 'support.team_replied', at }],
      userId: NADIA,
      emails: true,
    });
    expect(listPlatformEntries).toHaveBeenCalledWith({ actorId: NADIA, pageSize: 5 });
    expect(page?.waiting).toEqual({ roles: [], remove: false });
    // Whoever answers support now, never the person themselves.
    expect(page?.receivers.map((r) => r.name).toSorted()).toEqual(['Lina H', 'Pia Platform', 'Theo Platform']);
    expect(page?.may).toMatchObject({ pause: true, signOut: true, remove: 'yes' });
    expect(page?.may.roles.owner).toBe('second_person');
    // Someone with a last day is not offered Owner until it is cleared.
    teamConsole.person.mockResolvedValue(person({ lastDay: '2027-01-31' }));
    expect((await operatorModule.teamPerson(ROW))?.may).toMatchObject({ lastDay: true, roles: { owner: 'no' } });
    teamConsole.person.mockResolvedValue(person());
    // An Admin is offered no Owner; someone who never signed in has nothing held and no log to read.
    session.mockResolvedValue(LINA);
    expect((await operatorModule.teamPerson(ROW))?.may.roles.owner).toBe('no');
    listPlatformEntries.mockClear();
    teamConsole.person.mockResolvedValue(person({ userId: null }));
    expect(await operatorModule.teamPerson(ROW)).toMatchObject({ signedIn: false, held: [], lately: [], name: null });
    expect(listPlatformEntries).not.toHaveBeenCalled();
    teamConsole.person.mockResolvedValue(null);
    expect(await operatorModule.teamPerson(ROW)).toBeNull();
  });
});

// AIV-P5-062 (#1372): who may decide an appeal, and the two emails with the only way in to one.
describe('moderation appeals', () => {
  const at = new Date('2026-11-21T09:00:00.000Z');
  const ids = { workspaceId: NADIAS, jobId: 'j1' };
  const waiting = {
    jobId: 'j1',
    decisionId: 'd1',
    title: 'Accountant',
    decidedBy: PIA,
    appealedBy: NADIA,
    appealedAt: at,
  };
  beforeEach(() => {
    listSummaries.mockResolvedValue({ total: 1, summaries: [{ ...summary, id: NADIAS }] });
    bellRead.listings.mockResolvedValue([{ workspaceId: NADIAS, postedAt: at }]);
    appealsContract.listAppeals.mockResolvedValue([waiting]);
    session.mockResolvedValue(PIA);
  });
  // The mocks are shared by the file and only cleared between tests: put their defaults back.
  afterEach(() => {
    listSummaries.mockResolvedValue({ total: 1, summaries: [summary] });
    bellRead.listings.mockResolvedValue([]);
    appealsContract.listAppeals.mockResolvedValue([]);
  });
  const decide = () =>
    decideListingAppeal({ ...ids, decisionId: 'd1', shown: [], outcome: 'accepted', reason: 'Age limit removed' });

  // SAFETY: mutation check: onlyModerator always true -> this test failed (Pia could decide the appeal of her own decision)
  it('Pia leaves the appeal of her own decision to Theo, and decides it herself only when nobody else may moderate', async () => {
    expect(await moderationAppeals()).toMatchObject([{ decisionId: 'd1', leaveToAnother: true }]);
    await decide();
    expect(appealsContract.decideAppeal.mock.lastCall?.[0]).toMatchObject({ operatorId: PIA, onlyOperator: false });

    session.mockResolvedValue(THEO);
    expect(await moderationAppeals()).toMatchObject([{ leaveToAnother: false }]);

    session.mockResolvedValue(PIA);
    config.list = 'pia.platform@example.com';
    roles.set('rania.k@example.com', 'view_only');
    expect(await moderationAppeals()).toMatchObject([{ leaveToAnother: false }]);
    await decide();
    expect(appealsContract.decideAppeal.mock.lastCall?.[0]).toMatchObject({ operatorId: PIA, onlyOperator: true });
  });

  it('the outcome goes to whoever appealed, in the decision’s transaction', async () => {
    await decide();
    expect(queueEmail).toHaveBeenCalledExactlyOnceWith(
      { tx: 'tx', workspaceId: NADIAS },
      expect.objectContaining({
        template: 'listing-moderated',
        to: 'nadia@example.com',
        data: { decision: 'appeal_accepted', jobTitle: 'Accountant', reason: 'Age limit removed', published: true },
      }),
    );
  });

  it('the decision email links to the page that takes the appeal of that decision', async () => {
    listFlagged.mockResolvedValueOnce([{ jobId: 'j1', title: 'Accountant', ownerUserId: NADIA, postedAt: at }]);
    await decideListing({ ...ids, shown: [], decision: 'removed', message: 'Please fix it.', reason: 'A photo.' });
    expect(queueEmail).toHaveBeenCalledExactlyOnceWith(
      { tx: 'tx', workspaceId: NADIAS },
      expect.objectContaining({
        to: 'nadia@example.com',
        data: expect.objectContaining({ link: 'https://app.credalent.example/app/jobs/j1/appeal/d1' }),
      }),
    );
  });
});

// AIV-P2-039: the creator hears the decision by email, from the operator, in the decision's transaction.
const NADIAS = '0190d4a2-0000-7000-8000-0000000000c1';
describe('applyStatusChange: the creator is emailed the decision', () => {
  beforeEach(() => {
    notifications.on = true;
    listPending.mockResolvedValue([
      { summary: { ...summary, id: NADIAS, name: 'Nadia Freelance' }, creatorUserId: NADIA },
    ]);
  });
  const pia = {
    name: 'Pia Platform',
    shortName: 'Pia',
    email: 'pia.platform@example.com',
    workspace: 'Nadia Freelance',
  };

  it('Scenario: The operator approves: Nadia gets "workspace-approved" linking to the app, in the same transaction', async () => {
    session.mockResolvedValue(PIA);
    await applyStatusChange(NADIAS, 'approve', '');
    expect(queueEmail).toHaveBeenCalledWith(
      { tx: 'tx', workspaceId: NADIAS },
      {
        template: 'workspace-approved',
        to: 'nadia@example.com',
        causedBy: NADIAS,
        sender: pia,
        data: { link: 'https://app.credalent.example/app' },
      },
    );
    expect(pausePublicListings).not.toHaveBeenCalled();
  });

  it('Scenario: The operator rejects with a reason: the email carries the reason', async () => {
    session.mockResolvedValue(PIA);
    await applyStatusChange(NADIAS, 'reject', "Outside the pilot's agreed teams");
    expect(queueEmail).toHaveBeenCalledWith(
      { tx: 'tx', workspaceId: NADIAS },
      expect.objectContaining({ template: 'workspace-rejected', data: { reason: "Outside the pilot's agreed teams" } }),
    );
  });

  it('where sending is off (the pilot), the decision goes through and nothing is queued', async () => {
    notifications.on = false;
    session.mockResolvedValue(PIA);
    await applyStatusChange(NADIAS, 'approve', '');
    expect(changeStatus).toHaveBeenCalledWith(expect.objectContaining({ change: 'approve' }), undefined);
    expect(queueEmail).not.toHaveBeenCalled();
  });

  it('a workspace no longer waiting gets no email step: the change runs without one, and refuses it', async () => {
    listPending.mockResolvedValue([]);
    session.mockResolvedValue(PIA);
    await applyStatusChange(NADIAS, 'approve', '');
    expect(changeStatus).toHaveBeenCalledWith(expect.objectContaining({ change: 'approve' }), undefined);
    expect(queueEmail).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
  });

  it.each([
    ['has no creator', { creatorUserId: null }],
    ["creator's identity is gone", { creatorUserId: '0190d4a2-0000-7000-8000-00000000dead' }],
  ])(
    'a waiting workspace whose %s: the decision goes through, no email, a warning with its id only',
    async (_, row) => {
      listPending.mockResolvedValue([{ summary: { ...summary, id: NADIAS, name: 'Nadia Freelance' }, ...row }]);
      session.mockResolvedValue(PIA);
      await applyStatusChange(NADIAS, 'approve', '');
      expect(changeStatus).toHaveBeenCalledWith(expect.objectContaining({ change: 'approve' }), undefined);
      expect(queueEmail).not.toHaveBeenCalled();
      expect(warn).toHaveBeenCalledWith(
        { area: 'ops', 'workspace.id': NADIAS },
        'decision email not queued: no creator',
      );
    },
  );

  it('Scenario: Non-operators cannot decide: 403, no change and no email', async () => {
    session.mockResolvedValue(NADIA);
    await expect(applyStatusChange(NADIAS, 'approve', '')).rejects.toThrow('403');
    expect(changeStatus).not.toHaveBeenCalled();
    expect(queueEmail).not.toHaveBeenCalled();
  });
});

describe('listOperatorActions', () => {
  it("lists the operators' status changes from the workspace's own log, with the reason", async () => {
    session.mockResolvedValue(PIA);
    const at = new Date('2026-11-19T09:00:00Z');
    listOperatorEntries.mockResolvedValue([
      { action: 'workspace.suspended', actor: { type: 'operator', id: PIA }, occurredAt: at, note: 'Pilot ended' },
    ]);
    expect(await listOperatorActions(GULF)).toEqual([
      { action: 'workspace.suspended', occurredAt: at, reason: 'Pilot ended' },
    ]);
    expect(listOperatorEntries).toHaveBeenCalledWith(GULF);
  });

  it("gives a console-created workspace no reason: its note only repeats the action's name", async () => {
    session.mockResolvedValue(PIA);
    const at = new Date('2026-11-19T09:00:00Z');
    listOperatorEntries.mockResolvedValue([
      { action: 'workspace.created_by_operator', occurredAt: at, note: 'Created from the console' },
    ]);
    expect(await listOperatorActions(GULF)).toEqual([
      { action: 'workspace.created_by_operator', occurredAt: at, reason: null },
    ]);
  });

  it('refuses a non-operator before reading anything', async () => {
    session.mockResolvedValue(ALEX);
    await expect(listOperatorActions(GULF)).rejects.toThrow('403');
    expect(listOperatorEntries).not.toHaveBeenCalled();
  });
});

// AIV-P2-054: the platform audit log page's read.
const NAMELESS = '0190d4a2-0000-7000-8000-00000000a004';
const entry = (id: string, actorId: string) => ({
  id,
  occurredAt: new Date('2026-11-20T09:30:00Z'),
  actorId,
  action: 'workspace.suspended',
  subject: { type: 'workspace', id: GULF },
  note: 'Pilot ended on 30 Nov 2026',
  before: { status: 'active' },
  after: { status: 'suspended' },
});

const RANIA_ID = '0190d4a2-0000-7000-8000-00000000a005';

describe('listPlatformAudit (AIV-P2-054)', () => {
  it('names each operator by display name only, never an email, and lists the operators in the log for the filter', async () => {
    session.mockResolvedValue(THEO);
    const filtered = { entries: [entry('0190d4a2-0000-7000-8000-0000000000e1', PIA)], nextCursor: null };
    listPlatformEntries.mockImplementation(async (query: { actorId?: string }) =>
      query.actorId ? filtered : { entries: [entry('e2', THEO), entry('e3', NAMELESS)], nextCursor: null },
    );
    getUser.mockImplementation(async (id: string) =>
      id === NAMELESS
        ? { id, email: 'nameless@example.com', displayName: null, createdAt: new Date('2026-11-19T00:00:00Z') }
        : (users[id] ?? null),
    );
    const result = await listPlatformAudit({ actorId: PIA });
    expect(listPlatformEntries).toHaveBeenCalledWith({ actorId: PIA });
    expect(result.rows).toEqual([{ ...filtered.entries[0], operatorName: 'Pia Platform' }]);
    expect(result.nextCursor).toBeNull();
    // Sorted by name; the operator with no display name is not offered (an id is not a name), and no email anywhere.
    expect(result.operators).toEqual([
      { id: PIA, name: 'Pia Platform' },
      { id: THEO, name: 'Theo Platform' },
    ]);
    expect(JSON.stringify(result)).not.toContain('@example.com');
  });

  // SAFETY: mutation check: `query.actorId` added to the names for every role -> this test failed
  // SAFETY: mutation check: took owner.change_stopped out of customerStep -> this test failed (the owner was named)
  // SAFETY: mutation check: took moderation.appealed out of customerStep -> this test failed (the member was named)
  // SAFETY: mutation check: took privacy.completed out of customerStep -> this test failed (the admin was named)
  it('keeps a customer admin’s or owner’s name from a role that may not see a company’s people, filtered by their id too', async () => {
    users[RANIA_ID] = { id: RANIA_ID, email: 'rania.k@example.com', displayName: 'Rania K', createdAt: new Date(0) };
    roles.set('rania.k@example.com', 'view_only');
    session.mockResolvedValue(RANIA_ID);
    const approved = { ...entry('e1', ALEX), action: 'support_access.approved' };
    // The company's owner stopped a change of owner (AIV-P2-205): the entry's actor is that owner.
    const stopped = { ...entry('e2', ALEX), action: 'owner.change_stopped' };
    // A member appealed a decision on their job listing (AIV-P5-062).
    const appealed = { ...entry('e3', ALEX), action: 'moderation.appealed' };
    // A workspace admin finished a candidate's correction request (AIV-P5-061).
    const corrected = { ...entry('e4', ALEX), action: 'privacy.completed' };
    for (const step of [approved, stopped, appealed, corrected]) {
      listPlatformEntries.mockResolvedValue({ entries: [step], nextCursor: null });
      for (const query of [{}, { actorId: ALEX }]) {
        const result = await listPlatformAudit(query);
        expect(result.rows[0]?.operatorName).toBeNull();
        expect(result.operators).toEqual([]);
      }
    }
    listPlatformEntries.mockResolvedValue({ entries: [], nextCursor: null });
    expect((await listPlatformAudit({ actorId: ALEX })).operators).toEqual([]);
    session.mockResolvedValue(PIA);
    listPlatformEntries.mockResolvedValue({ entries: [approved], nextCursor: null });
    expect((await listPlatformAudit({})).rows[0]?.operatorName).toBe('Alex Recruiter');
  });

  it('scans at most 10 pages of the log for the operator filter', async () => {
    session.mockResolvedValue(THEO);
    listPlatformEntries.mockResolvedValue({ entries: [entry('e1', PIA)], nextCursor: 'more' });
    await listPlatformAudit({});
    // One read for the page, ten for the filter's operators.
    expect(listPlatformEntries).toHaveBeenCalledTimes(11);
  });

  // SAFETY: mutation check: removed the pilot withholding from listPlatformAudit -> this test failed (the price was sent)
  it('sends no reason or value of a billing entry while the pilot runs, and everything otherwise', async () => {
    session.mockResolvedValue(PIA);
    const priced = {
      ...entry('e1', PIA),
      action: 'plan.put_on_sale',
      note: 'Finance approved AED 29',
      after: { planPriceMinor: 2900, planCurrency: 'AED' },
    };
    const started = {
      ...entry('e3', PIA),
      action: 'subscription.created',
      // AIV-P5-041: the add-ons, the agreed changes and the operator's reason go with the total.
      note: 'Pilot agreement',
      after: {
        subscriptionTotalMinor: 152_250,
        subscriptionCurrency: 'AED',
        subscriptionAddons: 'interviews.live',
        subscriptionOverrides: 'packs.client=on to 2027-03-01',
      },
    };
    const rate = { ...entry('e4', PIA), action: 'vat.rate_added', after: { vatRateBp: 500, vatCurrency: 'AED' } };
    // AIV-P5-057: a change of plan carries the new total.
    const changed = {
      ...entry('e5', PIA),
      action: 'workspace.plan_changed',
      after: { subscriptionTotalMinor: 414_750, subscriptionCurrency: 'AED' },
    };
    const month = { ...entry('e6', PIA), action: 'business.month_saved', note: 'AED 90,000 of costs' };
    // AIV-P2-222: the decision day is set in the pilot and holds no price.
    const decision = {
      ...entry('e7', PIA),
      action: 'business.decision_day_set',
      note: 'Agreed with the board',
      after: { decisionOn: '2027-01-15' },
    };
    listPlatformEntries.mockResolvedValue({
      entries: [priced, entry('e2', PIA), decision, started, rate, changed, month],
      nextCursor: null,
    });
    pilot.on = true;
    const [billing, other, day, ...rest] = (await listPlatformAudit({})).rows;
    expect(day).toMatchObject({ note: decision.note, after: decision.after });
    expect(rest).toHaveLength(4);
    for (const row of rest) expect(row).toMatchObject({ note: null, before: null, after: null, withheld: true });
    expect(billing).toMatchObject({
      action: 'plan.put_on_sale',
      note: null,
      before: null,
      after: null,
      withheld: true,
    });
    expect(other).toMatchObject({ after: { status: 'suspended' } });
    expect(other?.withheld).toBeUndefined();
    pilot.on = false;
    expect((await listPlatformAudit({})).rows[0]).toMatchObject({ note: priced.note, after: priced.after });
  });

  // AIV-P2-245: a company's Activity tab also lists invoices and subscriptions, so their amounts must stay back.
  // SAFETY: mutation check: took `invoice` out of BILLING_ENTRY -> this test failed (the total was sent)
  it('gives a role without plans and prices no price in any billing entry, with the pilot off', async () => {
    users[RANIA_ID] = { id: RANIA_ID, email: 'rania.k@example.com', displayName: 'Rania K', createdAt: new Date(0) };
    roles.set('rania.k@example.com', 'admin');
    session.mockResolvedValue(RANIA_ID);
    const actions = [
      'invoice.sent',
      'invoice.credited',
      'finance.settings_changed',
      'billing_details.changed',
      'subscription.created',
      'workspace.plan_changed',
      'workspace.trial_extended',
    ];
    listPlatformEntries.mockResolvedValue({
      entries: actions.map((action) => ({
        ...entry(action, PIA),
        action,
        note: 'AED 9,999 agreed',
        after: { invoiceTotalMinor: 999_900 },
      })),
      nextCursor: null,
    });
    const { rows } = await listPlatformAudit({});
    expect(rows).toHaveLength(actions.length);
    for (const row of rows) expect(row).toMatchObject({ note: null, before: null, after: null, withheld: true });
    expect(JSON.stringify(rows)).not.toMatch(/999/);
  });

  // SAFETY: mutation check: removed `await platformOperator(…)` from listPlatformAudit -> this test failed (resolved)
  it('refuses a non-operator before reading anything', async () => {
    session.mockResolvedValue(ALEX);
    await expect(listPlatformAudit({})).rejects.toThrow('403');
    expect(listPlatformEntries).not.toHaveBeenCalled();
  });
});

describe('the signed-in operator for the shell (AIV-P2-052)', () => {
  it('returns their own name and email from the same identity read as the check', async () => {
    config.list = 'theo.platform@example.com';
    session.mockResolvedValue(THEO);
    await expect(platformOperator('console.open')).resolves.toEqual({
      userId: THEO,
      name: 'Theo Platform',
      email: 'theo.platform@example.com',
      role: 'owner',
    });
    expect(getUser).toHaveBeenCalledOnce();
  });

  it('with no display name, the email is the name', async () => {
    config.list = 'pia.platform@example.com';
    session.mockResolvedValue(PIA);
    getUser.mockResolvedValueOnce({ ...(users[PIA] as User), displayName: null });
    await expect(platformOperator('console.open')).resolves.toMatchObject({ name: 'pia.platform@example.com' });
  });
});

const versionRow = (version: number, publishedBy: string) => ({
  version,
  publishedAt: new Date('2026-11-21T09:00:00Z'),
  publishedBy,
  reason: 'Add insurance pack for the pilot client',
  counts: null,
  evalStatus: null,
});

describe('the catalogue version history (AIV-P2-050)', () => {
  it('names each publisher by display name, the seed as none, and an unknown id as none', async () => {
    session.mockResolvedValue(THEO);
    const UNKNOWN = '0190d4a2-0000-7000-8000-00000000a0ff';
    catalogue.listVersions.mockResolvedValue({
      total: 3,
      rows: [versionRow(3, UNKNOWN), versionRow(2, PIA), versionRow(1, 'system:seed')],
    });
    const result = await listCatalogueVersions(1);
    expect(catalogue.listVersions).toHaveBeenCalledWith(1);
    expect(result.rows.map((r) => r.publisherName)).toEqual([null, 'Pia Platform', null]);
    // The seed is never looked up as a user.
    expect(getUser).not.toHaveBeenCalledWith('system:seed');
  });

  it('AIV-P2-135: names who asked for each eval run; a system actor is never looked up as a user', async () => {
    session.mockResolvedValue(THEO);
    catalogue.listEvalRuns.mockResolvedValue([{ requestedBy: PIA }, { requestedBy: 'system:seed' }]);
    expect((await catalogueEvalRuns()).map((r) => r.requesterName)).toEqual(['Pia Platform', null]);
    expect(getUser).not.toHaveBeenCalledWith('system:seed');
  });

  it('a missing version is null', async () => {
    session.mockResolvedValue(THEO);
    catalogue.getVersion.mockResolvedValue(null);
    expect(await getCatalogueVersion(99)).toBeNull();
  });

  // SAFETY: mutation check: removed `await platformOperator(…)` from listCatalogueVersions, getCatalogueVersion and catalogueEvalRuns -> this test failed (resolved)
  it('Scenario: Only operators can read the history: Riya gets 403 before anything is read', async () => {
    session.mockResolvedValue(ALEX);
    await expect(listCatalogueVersions(1)).rejects.toThrow('403');
    await expect(getCatalogueVersion(2)).rejects.toThrow('403');
    await expect(catalogueEvalRuns()).rejects.toThrow('403');
    expect(catalogue.listEvalRuns).not.toHaveBeenCalled();
    expect(catalogue.listVersions).not.toHaveBeenCalled();
    expect(catalogue.getVersion).not.toHaveBeenCalled();
  });
});

describe('the feature master (AIV-P5-039)', () => {
  const feature: Feature = { key: 'a.b', label: 'A', group: 'core', type: 'limit', routes: ['/x'] };
  const fields: FeatureFields = { label: 'A', group: 'core', type: 'limit', routes: ['/x'] };

  it('lets an operator read and change it, with their own id as the actor', async () => {
    session.mockResolvedValue(PIA);
    await listFeatureMaster();
    await addFeatureToMaster(feature, 'New paid feature');
    await editFeatureInMaster('a.b', fields, 'One name per thing');
    expect(master.list).toHaveBeenCalledOnce();
    expect(master.addFeature).toHaveBeenCalledWith({ operatorId: PIA, reason: 'New paid feature', feature });
    expect(master.editFeature).toHaveBeenCalledWith({
      operatorId: PIA,
      reason: 'One name per thing',
      key: 'a.b',
      fields,
    });
  });

  // SAFETY: mutation check: removed `await platformOperator(…)` from billingConsole -> this test failed (resolved)
  it('Scenario: Only operators reach the feature master: a workspace admin gets 403 before anything is read or written', async () => {
    session.mockResolvedValue(ALEX);
    await expect(listFeatureMaster()).rejects.toThrow('403');
    await expect(addFeatureToMaster(feature, 'New paid feature')).rejects.toThrow('403');
    await expect(editFeatureInMaster('a.b', fields, 'One name per thing')).rejects.toThrow('403');
    expect(master.list).not.toHaveBeenCalled();
    expect(master.addFeature).not.toHaveBeenCalled();
    expect(master.editFeature).not.toHaveBeenCalled();
  });

  // SAFETY: mutation check: removed `await billingConsole()` from countWorkspacesPerFeature -> this test failed (resolved)
  it('counts workspaces per feature for an operator only, and not while the pilot runs', async () => {
    session.mockResolvedValue(ALEX);
    await expect(countWorkspacesPerFeature()).rejects.toThrow('403');
    session.mockResolvedValue(PIA);
    pilot.on = true;
    await expect(countWorkspacesPerFeature()).rejects.toThrow('404');
    expect(subscriptionContract.workspacesPerFeature).not.toHaveBeenCalled();
    pilot.on = false;
    expect(await countWorkspacesPerFeature()).toEqual({ 'packs.client': 2 });
  });

  // SAFETY: mutation check: removed the pilotMode check from billingConsole -> this test failed (resolved)
  it('Scenario: The pilot shows no feature master: not found, and nothing is read or written', async () => {
    session.mockResolvedValue(PIA);
    pilot.on = true;
    await expect(listFeatureMaster()).rejects.toThrow('404');
    await expect(addFeatureToMaster(feature, 'New paid feature')).rejects.toThrow('404');
    await expect(editFeatureInMaster('a.b', fields, 'One name per thing')).rejects.toThrow('404');
    expect(master.list).not.toHaveBeenCalled();
    expect(master.addFeature).not.toHaveBeenCalled();
    expect(master.editFeature).not.toHaveBeenCalled();
  });
});

describe('plans (AIV-P5-027)', () => {
  const fields = { audience: 'candidate', name: 'Plus for graduates' } as PlanFields;

  const change = { planId: 'plan-1', expectedUpdatedAt: '2026-12-01T10:00:00.000Z', fields, reason: 'Finance asked' };

  it('lets an operator read, draft, edit and put on sale, with their own id as the actor', async () => {
    session.mockResolvedValue(PIA);
    await listPlans();
    expect(await createDraftPlan(fields)).toBe('plan-1');
    await putPlanOnSale('plan-1', 'Finance approved AED 29');
    await changeDraftPlan(change);
    expect(planContract.editDraftPlan).toHaveBeenCalledWith({ operatorId: PIA, ...change });
    expect(planContract.createPlan).toHaveBeenCalledWith({ operatorId: PIA, fields });
    expect(planContract.putOnSale).toHaveBeenCalledWith({
      operatorId: PIA,
      planId: 'plan-1',
      reason: 'Finance approved AED 29',
    });
  });

  it('Scenario: Only operators: a workspace admin gets 403 before anything is read or written', async () => {
    session.mockResolvedValue(ALEX);
    await expect(listPlans()).rejects.toThrow('403');
    await expect(changeDraftPlan(change)).rejects.toThrow('403');
    expect(planContract.editDraftPlan).not.toHaveBeenCalled();
    await expect(createDraftPlan(fields)).rejects.toThrow('403');
    await expect(putPlanOnSale('plan-1', 'Finance approved AED 29')).rejects.toThrow('403');
    expect(planContract.list).not.toHaveBeenCalled();
    expect(planContract.createPlan).not.toHaveBeenCalled();
    expect(planContract.putOnSale).not.toHaveBeenCalled();
  });

  it('Scenario: The pilot shows no plans: not found, and nothing is read or written', async () => {
    session.mockResolvedValue(PIA);
    pilot.on = true;
    await expect(listDeletedPlans()).rejects.toThrow('404');
    await expect(previewPlanDeletion('plan-1')).rejects.toThrow('404');
    await expect(removePlan('plan-1', 'Made by mistake')).rejects.toThrow('404');
    await expect(restoreDeletedPlan('plan-1', 'Made by mistake')).rejects.toThrow('404');
    await expect(listPlans()).rejects.toThrow('404');
    await expect(changeDraftPlan(change)).rejects.toThrow('404');
    expect(planContract.editDraftPlan).not.toHaveBeenCalled();
    await expect(createDraftPlan(fields)).rejects.toThrow('404');
    await expect(putPlanOnSale('plan-1', 'Finance approved AED 29')).rejects.toThrow('404');
    expect(planContract.list).not.toHaveBeenCalled();
    expect(planContract.createPlan).not.toHaveBeenCalled();
    expect(planContract.putOnSale).not.toHaveBeenCalled();
  });
});

describe('subscriptions (AIV-P5-028)', () => {
  const choice = { workspaceId: 'w-1', planId: 'p-1', members: 10 } as unknown as WorkspaceSubscriptionFields;
  const gift = { accountId: 'a-1', endsOn: '2027-02-28', reason: 'University partnership' } as ComplimentaryFields;
  const KEY = '0190d4a2-0000-7000-8000-0000000000c1';

  it('lets an operator preview, start and give Plus, with their own id as the actor and no amount', async () => {
    session.mockResolvedValue(PIA);
    expect(await previewWorkspaceSubscription(choice)).toMatchObject({ total: { amountMinor: 152_250 } });
    expect(await startWorkspaceSubscription(KEY, choice)).toEqual({ id: 'sub-1' });
    await giveComplimentaryPlus(gift);
    expect(subscriptionContract.createWorkspaceSubscription).toHaveBeenCalledWith({
      operatorId: PIA,
      requestKey: KEY,
      fields: choice,
    });
    expect(subscriptionContract.grantComplimentaryPlus).toHaveBeenCalledWith({ operatorId: PIA, fields: gift });
  });

  it('tells a workspace that exists from one that does not by the directory summary alone, and an account by its identity user', async () => {
    session.mockResolvedValue(PIA);
    await previewWorkspaceSubscription(choice);
    expect(await existence.ports?.workspaceExists('w-1')).toBe(true);
    getUser.mockResolvedValueOnce(null);
    expect(await existence.ports?.accountExists('a-1')).toBe(false);
    getUser.mockResolvedValueOnce(users[PIA] ?? null);
    expect(await existence.ports?.accountExists('a-1')).toBe(true);
  });

  it('counts seats in use as the members limit does, inside that workspace (AIV-P5-057)', async () => {
    session.mockResolvedValue(PIA);
    await previewWorkspaceSubscription(choice);
    expect(await existence.ports?.seatsInUse('w-1')).toBe(5);
    expect(seatsUsed).toHaveBeenCalledWith({ tx: 'tx of w-1', workspaceId: 'w-1' });
  });

  // SAFETY: mutation check: removed `await billingConsole()` from startWorkspaceSubscription -> this test failed (resolved)
  it('Scenario: Only operators: a workspace admin gets 403 before anything is computed or written', async () => {
    session.mockResolvedValue(ALEX);
    await expect(previewWorkspaceSubscription(choice)).rejects.toThrow('403');
    await expect(startWorkspaceSubscription(KEY, choice)).rejects.toThrow('403');
    await expect(giveComplimentaryPlus(gift)).rejects.toThrow('403');
    expect(subscriptionContract.previewWorkspaceSubscription).not.toHaveBeenCalled();
    expect(subscriptionContract.createWorkspaceSubscription).not.toHaveBeenCalled();
    expect(subscriptionContract.grantComplimentaryPlus).not.toHaveBeenCalled();
  });

  // AIV-P2-245. SAFETY: mutation check: listDeletedSubscriptions kept every row -> this test failed
  it('lists only that company’s deleted subscriptions on its tab', async () => {
    session.mockResolvedValue(PIA);
    const gone = (workspaceId: string) => ({
      id: `sub of ${workspaceId}`,
      workspaceId,
      planName: 'Team',
      deletedAt: '2026-12-20T08:00:00Z',
      deletedBy: PIA,
      reason: 'Made by mistake',
    });
    subscriptionContract.deletedSubscriptions.mockResolvedValue([gone(DEMO), gone('w-2')]);
    expect((await listDeletedSubscriptions(DEMO)).map((row) => row.workspaceId)).toEqual([DEMO]);
    expect(await listDeletedSubscriptions()).toHaveLength(2);
    subscriptionContract.deletedSubscriptions.mockResolvedValue([]);
  });

  it('Scenario: The pilot shows no subscriptions: not found, and nothing is computed or written', async () => {
    session.mockResolvedValue(PIA);
    pilot.on = true;
    const removal = { workspaceId: 'w-1', subscriptionId: 'sub-1', reason: 'Made by mistake' };
    await expect(listDeletedSubscriptions()).rejects.toThrow('404');
    await expect(previewSubscriptionDeletion('w-1')).rejects.toThrow('404');
    await expect(deleteWorkspaceSubscription(removal)).rejects.toThrow('404');
    await expect(restoreWorkspaceSubscription(removal)).rejects.toThrow('404');
    await expect(cancelWorkspaceSubscriptionEnd({ ...removal, endsOn: '2027-01-01' })).rejects.toThrow('404');
    await expect(previewWorkspaceSubscription(choice)).rejects.toThrow('404');
    await expect(startWorkspaceSubscription(KEY, choice)).rejects.toThrow('404');
    await expect(giveComplimentaryPlus(gift)).rejects.toThrow('404');
    expect(subscriptionContract.createWorkspaceSubscription).not.toHaveBeenCalled();
    expect(subscriptionContract.grantComplimentaryPlus).not.toHaveBeenCalled();
  });
});

// AIV-P5-057: the account actions of a workspace.
describe('the plan and trial operations', () => {
  const change = { workspaceId: DEMO, planId: DEMO, members: 5, when: 'now' } as const;
  const operations = [
    () => getWorkspaceSubscription(DEMO),
    () => previewPlanChange(change),
    () =>
      changeWorkspacePlan({
        requestKey: DEMO,
        basedOn: 0,
        effectiveOn: '2026-12-10',
        reason: 'Agreed on a call',
        fields: change,
      }),
    () =>
      extendWorkspaceTrial({ workspaceId: DEMO, days: 7, expectedEndsOn: '2026-12-10', reason: 'Agreed on a call' }),
  ];

  // SAFETY: mutation check: removed `await platformOperator(…)` from getWorkspaceSubscription and made billingConsole
  // skip it -> this test failed (resolved)
  it('Scenario: Non-operators are refused: a signed-in admin gets 403 from each', async () => {
    session.mockResolvedValue(ALEX);
    for (const operation of operations) await expect(operation()).rejects.toThrow('NEXT_HTTP_ERROR_FALLBACK;403');
  });

  it('are not there while the pilot runs: no plan is read, no plan changes and no trial is extended', async () => {
    session.mockResolvedValue(PIA);
    pilot.on = true;
    const [read, ...writes] = operations;
    expect(await read?.()).toBeNull();
    for (const operation of writes) await expect(operation()).rejects.toThrow('NEXT_HTTP_ERROR_FALLBACK;404');
    pilot.on = false;
  });
});

// AIV-P2-187: the console's support reads and writes check the policy themselves and name people here.
describe('support', () => {
  const REQUEST = '0190d4a2-0000-7000-8000-00000000c001';
  beforeEach(() => {
    session.mockResolvedValue(PIA);
    getUser.mockImplementation(async (id: string) => users[id] ?? null);
    supportConsole.listRequests.mockResolvedValue({
      requests: [
        {
          id: REQUEST,
          workspaceId: DEMO,
          number: 'CR-1001',
          askerUserId: NADIA,
          title: 'Cannot open any job',
          subject: 'broken',
          stuck: 'stuck',
          status: 'received',
          waiting: false,
          minutesLeft: 12,
          assigneeUserId: null,
        },
      ],
      counts: { all: 1, new: 1, mine: 0, waiting: 0 },
      total: 1,
      page: 1,
      pageSize: 10,
    });
    supportConsole.openCounts.mockResolvedValue({ [PIA]: 2 });
    supportConsole.todayFigures.mockResolvedValue({});
    supportConsole.listProblems.mockResolvedValue([]);
  });

  // SAFETY: mutation check: removed `await platformOperator(…)` from supportQueue, assignSupportRequest,
  // createSupportRequestFor, supportOpenCount, supportRequest, supportWorkspaces and supportSavedAnswers in turn -> this test failed each time
  // SAFETY: mutation check: removed `await platformOperator(…)` from supportProblem, openSupportProblem,
  // groupSupportRequest, answerSupportProblem and fixSupportProblem in turn -> this test failed each time
  it('a non-operator gets 403 and the contract is not called', async () => {
    session.mockResolvedValue(ALEX);
    for (const act of [
      () => supportQueue({ filter: 'all', page: 1 }),
      () => assignSupportRequest(REQUEST, THEO),
      () =>
        createSupportRequestFor({
          requestKey: REQUEST,
          workspaceId: DEMO,
          memberEmail: 'nadia@example.com',
          subject: 'broken',
          stuck: 'slow',
          title: 'Synthetic',
          text: 'Synthetic.',
        }),
      () => supportOpenCount(),
      () => supportRequest(REQUEST),
      () => supportWorkspaces(),
      () => supportSavedAnswers(),
      () => supportProblem(REQUEST),
      () => openSupportProblem({ id: REQUEST, title: 'Synthetic', text: 'Synthetic.', subject: 'broken' }),
      () => groupSupportRequest(REQUEST, REQUEST),
      () => answerSupportProblem(REQUEST, { text: 'Synthetic.', requestIds: [REQUEST] }),
      () => fixSupportProblem(REQUEST),
    ])
      await expect(act()).rejects.toThrow('403');
    for (const fn of Object.values(supportConsole)) expect(fn).not.toHaveBeenCalled();
  });

  // The module records who looked, so the read carries the operator and happens once.
  it('reads one request once, as the operator who opened it', async () => {
    supportConsole.getRequestAsTeam.mockRejectedValue(new SupportError('not_found'));
    await expect(supportRequest(REQUEST)).resolves.toBeNull();
    expect(supportConsole.getRequestAsTeam).toHaveBeenCalledExactlyOnceWith(PIA, REQUEST);
  });

  it('lists the team least busy first with their load, and names the asker without any email', async () => {
    const queue = await supportQueue({ filter: 'all', page: 1 });
    expect(queue.team).toEqual([
      { id: THEO, name: 'Theo Platform', open: 0 },
      { id: PIA, name: 'Pia Platform', open: 2 },
    ]);
    expect(queue.rows).toMatchObject([{ asker: 'Nadia Freelance', company: 'Demo Hiring Co', assigneeName: null }]);
    expect(JSON.stringify(queue)).not.toContain('@');
  });

  it('looks nobody up for a candidate’s question and shows only how their account id ends', async () => {
    const { requests, ...rest } = await supportConsole.listRequests();
    const question = { ...requests[0], workspaceId: null, askerUserId: null, candidate: { ending: '551' } };
    supportConsole.listRequests.mockResolvedValue({ ...rest, requests: [question] });
    getUser.mockClear();
    expect((await supportQueue({ filter: 'all', page: 1 })).rows).toMatchObject([
      { asker: null, company: null, candidate: '551' },
    ]);
    // Only the signed-in operator themselves.
    expect(new Set(getUser.mock.calls.map(([id]) => id))).toEqual(new Set([PIA]));
  });

  // SAFETY: mutation check: removed the "@" check from memberName -> this test failed
  it('shows no name for a member whose name is their email', async () => {
    getUser.mockImplementation(async (id: string) => ({ ...(users[id] as User), displayName: 'nadia@example.com' }));
    expect((await supportQueue({ filter: 'all', page: 1 })).rows).toMatchObject([{ asker: null }]);
  });

  it('names a colleague whose name is their email by the start of it', async () => {
    const theo = users[THEO] as User;
    users[THEO] = { ...theo, displayName: theo.email };
    const { team } = await supportQueue({ filter: 'all', page: 1 });
    users[THEO] = theo;
    expect(team[0]).toEqual({ id: THEO, name: 'theo.platform', open: 0 });
  });

  // SAFETY: mutation check: removed the team check in assignSupportRequest -> this test failed
  it('passes a request only to someone on the platform team', async () => {
    await expect(assignSupportRequest(REQUEST, ALEX)).resolves.toBe(false);
    expect(supportConsole.assignRequest).not.toHaveBeenCalled();
    await expect(assignSupportRequest(REQUEST, THEO)).resolves.toBe(true);
    expect(supportConsole.assignRequest).toHaveBeenCalledWith(PIA, REQUEST, THEO);
  });

  // AIV-P2-198: the team is the operator team in the database, not only the configured owners.
  // SAFETY: mutation check: asked emailsWhoMay('console.open') in platformTeam -> this test failed
  it('passes a request to a Support operator, and not to one whose role does not answer support', async () => {
    const RANIA = '0190d4a2-0000-7000-8000-00000000a005';
    users[RANIA] = { id: RANIA, email: 'rania.k@example.com', displayName: 'Rania K', createdAt: new Date(0) };
    roles.set('rania.k@example.com', 'sales');
    await expect(assignSupportRequest(REQUEST, RANIA)).resolves.toBe(false);
    expect(supportConsole.assignRequest).not.toHaveBeenCalled();
    roles.set('rania.k@example.com', 'support');
    await expect(assignSupportRequest(REQUEST, RANIA)).resolves.toBe(true);
  });

  // SAFETY: mutation check: removed the support.answer check from supportOpenCount -> this test failed
  it('the menu count is not read for a role that does not answer support', async () => {
    roles.set('alex@example.com', 'sales');
    session.mockResolvedValue(ALEX);
    await expect(supportOpenCount()).resolves.toBeNull();
    expect(supportConsole.counts).not.toHaveBeenCalled();
  });

  it('writes for the member who has the email, and for nobody else', async () => {
    const request = {
      requestKey: REQUEST,
      workspaceId: DEMO,
      subject: 'broken' as const,
      stuck: 'slow' as const,
      title: 'Synthetic',
      text: 'Synthetic.',
    };
    await createSupportRequestFor({ ...request, memberEmail: 'nadia@example.com' });
    expect(supportConsole.createForCustomer).toHaveBeenCalledWith(PIA, { ...request, memberUserId: NADIA });
    await expect(createSupportRequestFor({ ...request, memberEmail: 'nobody@example.com' })).rejects.toThrow(
      'not_a_member',
    );
  });
});

describe('supportSetup (AIV-P5-083)', () => {
  beforeEach(() => {
    session.mockResolvedValue(PIA);
    getUser.mockImplementation(async (id: string) => users[id] ?? null);
  });

  // Only what is opened is read: a section never pulls another's rows in with it.
  it.each([
    ['settings', ['supportSettingsAsSystem', 'supportRoundsAsSystem']],
    ['members', ['supportMembersAsSystem', 'supportJobsAsSystem', 'supportClientsAsSystem']],
    ['invitations', ['supportInvitationsAsSystem']],
    ['jobs', ['supportJobsAsSystem', 'supportClientsAsSystem']],
    ['guides', ['supportGuidesAsSystem', 'supportJobsAsSystem']],
    ['integrations', ['supportSettingsAsSystem', 'supportTeamsAsSystem', 'supportApiKeysAsSystem']],
    ['emails', ['supportDeliveriesAsSystem']],
    ['errors', ['supportErrorContextAsSystem', 'supportJobsAsSystem']],
  ] as const)(
    '%s reads only its own, on the grant’s transaction, as the signed-in operator',
    async (section, named) => {
      const result = await operatorModule.supportSetup(DEMO, section);
      expect(result.table.section).toBe(section);
      expect(supportAccess.readUnderGrant.mock.calls[0]?.[0]).toEqual({ operatorId: PIA, workspaceId: DEMO, section });
      const called = Object.entries(reads).filter(([, read]) => read.mock.calls.length > 0);
      expect(called.map(([name]) => name).toSorted()).toEqual(named.toSorted());
      for (const [, read] of called) expect(read.mock.calls[0]?.slice(0, 2)).toEqual(['grant tx', DEMO]);
    },
  );
});

// AIV-P2-230: what the server answers, through the bell's real rules. Synthetic companies.
const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000);
const bellWorkspace = (id: string, name: string, status: string, trialEndsOn: string | null = null) => ({
  id,
  name,
  status,
  createdAt: ago(90),
  trialEndsOn,
});
const bellSupport = (requestId: string, workspaceId: string | null) => ({
  requestId,
  workspaceId,
  fresh: true,
  assigneeUserId: null,
  createdAt: ago(600),
  dueAt: ago(60),
  firstAnsweredAt: null,
  nearDueAt: ago(120),
});
const logged = (action: string, type: string, id: string) => ({
  action,
  occurredAt: ago(1440),
  actorId: THEO,
  subject: { type, id },
  before: null,
  after: null,
});

describe('The operator bell', () => {
  const OASIS = '0190d4a2-0000-7000-8000-00000000b001';
  const GULF_TALENT = '0190d4a2-0000-7000-8000-00000000b002';
  const soon = new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10);

  beforeEach(() => {
    bellRead.workspaces.mockResolvedValue([
      bellWorkspace(OASIS, 'Oasis Talent', 'pending_approval'),
      bellWorkspace(GULF_TALENT, 'Gulf Talent Partners', 'active', soon),
    ]);
    approvals.waiting.mockResolvedValue([
      { id: 'q1', action: 'workspaces.suspend', askedBy: THEO, askedAt: ago(30), reason: 'words nobody may see' },
    ]);
    bellRead.support.mockResolvedValue([bellSupport('r1', GULF_TALENT), bellSupport('r2', null)]);
    supportConsole.labelOf.mockImplementation(async (id) =>
      id === 'r1' ? { number: 'CR-1048', candidateEnding: null } : { number: 'CR-1049', candidateEnding: '551' },
    );
    catalogue.listEvalRuns.mockResolvedValue([]);
    const log = [
      logged('catalogue.published', 'catalogue_version', 'v9'),
      logged('subscription.ended', 'workspace', GULF_TALENT),
    ];
    bellRead.entries.mockImplementation(async (actions) => log.filter((e) => actions.includes(e.action)));
  });

  it('counts what needs an Owner, and only lists what is good to know', async () => {
    session.mockResolvedValue(PIA);
    const bell = await openOperatorBell();
    expect(
      bell.needs.map(({ kind, company, number, candidateEnding }) => [kind, company, number, candidateEnding]),
    ).toEqual(
      expect.arrayContaining([
        ['approval', 'Oasis Talent', undefined, undefined],
        ['support', 'Gulf Talent Partners', 'CR-1048', null],
        ['support', null, 'CR-1049', '551'],
      ]),
    );
    expect([bell.waiting, bell.needs.length]).toEqual([4, 4]);
    expect(bell.news.map((n) => n.what).toSorted()).toEqual(['published', 'subscription_ended', 'trial_ending']);
    expect(await operatorBellCount()).toEqual({ waiting: 4, approvals: 1, partial: false });
    expect(JSON.stringify(bell)).not.toMatch(/nobody may see|@example\.com|Theo/);
  });

  // SAFETY: mutation check: gave openOperatorBell the role 'owner' whatever the session's -> this test failed
  it('answers a Support operator with support alone: no other kind is in the response, and none is read', async () => {
    config.list = 'theo.platform@example.com';
    roles.set('pia.platform@example.com', 'support');
    session.mockResolvedValue(PIA);
    const bell = await openOperatorBell();
    expect(bell.needs.map((n) => n.kind)).toEqual(['support', 'support']);
    expect(bell.news).toEqual([]);
    expect(JSON.stringify(bell)).not.toMatch(/Oasis|published|subscription|trial/);
    expect(approvals.waiting).not.toHaveBeenCalled();
    expect(bellRead.listings).not.toHaveBeenCalled();
    expect(await operatorBellCount()).toEqual({ waiting: 2, approvals: null, partial: false });
  });

  // SAFETY: mutation check: removed `needs.failed.includes('approval')` from toApprove -> this test failed (0, not null)
  it('gives the menu no number of approvals, never a zero, when the workspaces cannot be read', async () => {
    session.mockResolvedValue(PIA);
    bellRead.workspaces.mockRejectedValue(new Error('down'));
    expect(await operatorBellCount()).toMatchObject({ approvals: null, partial: true });
    expect((await openOperatorBell()).approvals).toBeNull();
  });

  it('names a source it could not read, logs which and never why, and does not count this as a visit', async () => {
    session.mockResolvedValue(PIA);
    bellRead.support.mockRejectedValue(new Error('select for nadia@example.com'));
    const bell = await openOperatorBell();
    expect(bell.failed).toEqual(['support']);
    expect(bell.needs.map((n) => n.kind)).toEqual(expect.arrayContaining(['approval', 'second_ok']));
    expect(bellRead.open).toHaveBeenCalledWith(PIA, null);
    expect(await operatorBellCount()).toEqual({ waiting: 2, approvals: 1, partial: true });
    expect(warn.mock.calls[0]).toEqual([
      { 'credalent.ops.bell_source': 'support', 'error.type': 'Error' },
      'operator bell read failed',
    ]);
  });

  it('notes the visit as of when the reading began, so what arrives during it is still new', async () => {
    session.mockResolvedValue(PIA);
    let readAt = new Date(0);
    bellRead.support.mockImplementation(async () => {
      readAt = new Date();
      await new Promise((done) => setTimeout(done, 5));
      return [];
    });
    await openOperatorBell();
    const noted = bellRead.open.mock.calls[0]?.[1];
    expect(noted).toBeInstanceOf(Date);
    expect(noted?.getTime()).toBeLessThanOrEqual(readAt.getTime());
  });

  it('says nothing of subscriptions or trials in the pilot', async () => {
    pilot.on = true;
    session.mockResolvedValue(PIA);
    expect((await openOperatorBell()).news.map((n) => n.what)).toEqual(['published']);
  });
});

// AIV-P2-204: a company's people. The workspaces module is replaced: what it reads under the tenant policy, the hourly
// limit and the audit entries are tests/integration/src/company-people.test.ts; here, which permission each entry asks
// for, that the opening is recorded before a person is read, and what the two emails carry.
/** The last email queued, as the people tests read it. */
const emailed = () => (queueEmail.mock.calls.at(-1)?.[1] ?? {}) as { sender: object; data: { scope: unknown } };

describe("a company's people (AIV-P2-204)", () => {
  const RANIA = '0190d4a2-0000-7000-8000-00000000a005';
  const INVITATION = '0190d4a2-0000-7000-8000-00000000b001';
  const sentAt = new Date('2026-12-25T06:00:00Z');
  const people = {
    members: [
      { userId: ALEX, role: 'admin', paused: false, usesPlace: true },
      { userId: NADIA, role: 'hiring_owner', paused: true, usesPlace: false },
    ],
    invitations: [
      { id: INVITATION, email: 'sofia@example.com', role: 'interviewer', invitedBy: ALEX, sentAt, expired: true },
    ],
  };

  beforeEach(() => {
    calls.length = 0;
    recorded.recordPlatform.mockClear();
    users[RANIA] = { id: RANIA, email: 'rania.k@example.com', displayName: 'Rania K', createdAt: new Date(0) };
    roles.set('rania.k@example.com', 'support');
    session.mockResolvedValue(RANIA);
    companyPeopleConsole.listPeople.mockImplementation(async () => {
      calls.push('listPeople');
      return people;
    });
  });

  // SAFETY: mutation check: moved `recordPlatform` after `listPeople` in companyPeople -> this test failed
  it('Scenario: The people of one company: the opening is recorded, by ids only, before anyone is read', async () => {
    const seen = new Date('2026-12-26T06:00:00Z');
    lastActive.mockResolvedValue(new Map([[ALEX, seen]]));
    const found = await operatorModule.companyPeople(DEMO);
    expect(calls).toEqual(['recordPlatform', 'listPeople']);
    expect(recorded.recordPlatform.mock.calls).toEqual([
      [{ actorId: RANIA, action: 'ops.workspace_people_viewed', subject: { type: 'workspace', id: DEMO } }],
    ]);
    expect(found?.workspace).toEqual({ id: DEMO, name: 'Demo Hiring Co' });
    expect(found?.rows).toEqual([
      {
        key: ALEX,
        name: 'Alex Recruiter',
        email: 'alex@example.com',
        role: 'admin',
        lastActiveAt: seen,
        place: 'used',
        paused: false,
      },
      // A hiring owner uses no place, by the workspaces module's own rule; a paused person is still listed.
      {
        key: NADIA,
        name: 'Nadia Freelance',
        email: 'nadia@example.com',
        role: 'hiring_owner',
        lastActiveAt: null,
        place: 'free',
        paused: true,
      },
      {
        key: INVITATION,
        name: null,
        email: 'sofia@example.com',
        role: 'interviewer',
        lastActiveAt: null,
        place: 'not_yet',
        paused: false,
        invited: { by: 'Alex Recruiter', at: sentAt, expired: true },
      },
    ]);
    expect(found?.help).toBe('on');
    expect(lastActive).toHaveBeenCalledWith([ALEX, NADIA]);
  });

  // SAFETY: mutation check: companyPeople asked for 'console.open' in place of 'company.people_view' -> this test and the role table above failed
  it('Scenario: Refused: a Quality operator gets 403, and nothing is recorded or read', async () => {
    roles.set('rania.k@example.com', 'quality');
    await expect(operatorModule.companyPeople(DEMO)).rejects.toThrow('NEXT_HTTP_ERROR_FALLBACK;403');
    expect(calls).toEqual([]);
    expect(getUser).not.toHaveBeenCalledWith(ALEX);
  });

  it('Sales sees the list and is offered no send; where no email is sent, nobody is', async () => {
    roles.set('rania.k@example.com', 'sales');
    expect((await operatorModule.companyPeople(DEMO))?.help).toBeNull();
    roles.set('rania.k@example.com', 'support');
    notifications.on = false;
    expect((await operatorModule.companyPeople(DEMO))?.help).toBe('off');
  });

  // SAFETY: mutation check: sendSignInHelp and resendCompanyInvitation asked for 'company.people_view' -> this test and the role table above failed
  it('Scenario: Refused: a Sales operator sending help gets 403 and nothing is sent', async () => {
    roles.set('rania.k@example.com', 'sales');
    await expect(operatorModule.sendSignInHelp(DEMO, ALEX)).rejects.toThrow('NEXT_HTTP_ERROR_FALLBACK;403');
    await expect(operatorModule.resendCompanyInvitation(DEMO, INVITATION)).rejects.toThrow(
      'NEXT_HTTP_ERROR_FALLBACK;403',
    );
    expect(companyPeopleConsole.helpToSignIn).not.toHaveBeenCalled();
    expect(companyPeopleConsole.resendInvitation).not.toHaveBeenCalled();
    expect(queueSignInHelp).not.toHaveBeenCalled();
    expect(queueEmail).not.toHaveBeenCalled();
  });

  it('Scenario: Help someone sign in: one email to the member, with the sign-in page and no token', async () => {
    expect(await operatorModule.sendSignInHelp(DEMO, ALEX)).toBe('sent');
    expect(companyPeopleConsole.helpToSignIn.mock.calls[0]?.[0]).toEqual({
      operatorId: RANIA,
      workspaceId: DEMO,
      userId: ALEX,
    });
    expect(queueSignInHelp).toHaveBeenCalledTimes(1);
    expect(queueSignInHelp.mock.calls[0]?.[2]).toMatchObject({
      workspaceId: DEMO,
      userId: ALEX,
      to: 'alex@example.com',
      sender: { name: 'Rania K', email: 'rania.k@example.com', workspace: 'Credalent' },
      data: { link: 'https://app.credalent.example/sign-in' },
    });
    queueSignInHelp.mockResolvedValueOnce(false);
    expect(await operatorModule.sendSignInHelp(DEMO, ALEX)).toBe('limited');
  });

  const token = `${DEMO}.c3ludGhldGlj`;
  /** The module's "Send again", sending for `invitation` with the inviter still active or not. */
  const sending = (invitation: object, inviterActive: boolean) =>
    companyPeopleConsole.resendInvitation.mockImplementationOnce(async (_input, send) => {
      await send('tx' as never, invitation as never, token as never, inviterActive as never);
      return 'sent';
    });
  const invitation = {
    ...people.invitations[0],
    jobIds: ['j1'],
    clientIds: [],
    groupId: null,
    expiresAt: new Date(sentAt),
    words: 'Welcome, Sofia.',
  };

  // SAFETY: mutation check: returned the token from resendCompanyInvitation -> this test failed
  it('Scenario: Send an invitation again: the new link goes to the invited address, and Rania is shown none', async () => {
    sending(invitation, true);
    const result = await operatorModule.resendCompanyInvitation(DEMO, INVITATION);
    expect(result).toBe('sent');
    expect(JSON.stringify(result)).not.toContain('c3ludGhldGlj');
    expect(queueEmail.mock.calls).toEqual([
      [
        { tx: 'tx', workspaceId: DEMO },
        {
          template: 'member-invitation',
          to: 'sofia@example.com',
          causedBy: INVITATION,
          sender: { name: 'Alex Recruiter', shortName: 'Alex', email: 'alex@example.com', workspace: 'Demo Hiring Co' },
          data: {
            role: 'interviewer',
            scope: 'the jobs you are given',
            expiresAt: sentAt,
            link: `https://app.credalent.example/invite?token=${encodeURIComponent(token)}`,
            words: 'Welcome, Sofia.',
          },
        },
      ],
    ]);
  });

  // SAFETY: mutation check: read the inviter whatever `inviterActive` said -> this test failed (signed by, replying to and quoting someone who left)
  it('an inviter who left signs nothing: the email is from the workspace, with no reply address and without their words', async () => {
    sending(invitation, false);
    await operatorModule.resendCompanyInvitation(DEMO, INVITATION);
    expect(emailed().sender).toEqual({
      name: 'Demo Hiring Co',
      shortName: 'Demo',
      email: null,
      workspace: 'Demo Hiring Co',
    });
    expect(emailed().data).not.toHaveProperty('words');
    expect(getUser).not.toHaveBeenCalledWith(ALEX, expect.anything());
  });

  it('a recruiter invited into a group reads "the group you are given": an operator reads no group', async () => {
    sending({ ...invitation, role: 'recruiter', jobIds: [], groupId: 'g1' }, true);
    await operatorModule.resendCompanyInvitation(DEMO, INVITATION);
    expect(emailed().data.scope).toBe('the group you are given');
    sending({ ...invitation, role: 'recruiter', jobIds: [] }, true);
    await operatorModule.resendCompanyInvitation(DEMO, INVITATION);
    expect(emailed().data.scope).toBeNull();
  });

  // SAFETY: mutation check: passed `async () => false` as the claim in resendCompanyInvitation -> this test failed
  it('the place an ended invitation needs is claimed from the company’s own limit, in its transaction', async () => {
    let full: boolean[] = [];
    companyPeopleConsole.resendInvitation.mockImplementation(async (_input, _send, placesFull) => {
      full = [await placesFull('tx' as never)];
      return full[0] ? 'places_full' : 'sent';
    });
    try {
      expect(await operatorModule.resendCompanyInvitation(DEMO, INVITATION)).toBe('sent');
      expect(membersLock).toHaveBeenCalledWith({ tx: 'tx', workspaceId: DEMO });
      membersLock.mockResolvedValueOnce({ error: 'quota_reached', feature: 'core.members' });
      expect(await operatorModule.resendCompanyInvitation(DEMO, INVITATION)).toBe('places_full');
      expect(full).toEqual([true]);
    } finally {
      companyPeopleConsole.resendInvitation.mockImplementation(async () => 'sent');
    }
  });

  it('a workspace that is not active: the page offers no send and says why, and both sends pass the refusal on', async () => {
    const status = summary.status;
    summary.status = 'suspended';
    try {
      expect((await operatorModule.companyPeople(DEMO))?.help).toBe('not_active');
    } finally {
      summary.status = status;
    }
    companyPeopleConsole.helpToSignIn.mockResolvedValueOnce('not_active');
    expect(await operatorModule.sendSignInHelp(DEMO, ALEX)).toBe('not_active');
    companyPeopleConsole.resendInvitation.mockResolvedValueOnce('not_active');
    expect(await operatorModule.resendCompanyInvitation(DEMO, INVITATION)).toBe('not_active');
  });

  it('where no email is sent, both answer "off" and nothing is changed', async () => {
    notifications.on = false;
    expect(await operatorModule.sendSignInHelp(DEMO, ALEX)).toBe('off');
    expect(await operatorModule.resendCompanyInvitation(DEMO, INVITATION)).toBe('off');
    expect(companyPeopleConsole.helpToSignIn).not.toHaveBeenCalled();
    expect(companyPeopleConsole.resendInvitation).not.toHaveBeenCalled();
  });
});

const shownTrials = async () =>
  (await listWorkspaceFacts({ offset: 0, limit: 10 } as never)).rows.map((row) => row.trial);

const trialOf = (id: string, status: string, trialEndsOn: string) => ({
  ...summary,
  id,
  status,
  trialEndsOn,
  trialSeats: 3,
  placeMembers: 2,
});
describe('Feature: Create a workspace from the console and start its trial (AIV-P5-056)', () => {
  const request = {
    requestKey: '0190d4a2-0000-7000-8000-00000000c001',
    name: 'Trial Agency (example)',
    type: 'agency' as const,
    adminEmail: 'omar.agency@example.com',
  };

  // SAFETY: mutation check: sent the invitation to the operator's own address -> this test failed
  // SAFETY: mutation check: built the link from the request key, not the token -> this test failed
  it('emails the first admin the link to the invitation just made, in the new workspace', async () => {
    session.mockResolvedValue(PIA);
    const invitation = {
      id: 'invitation-1',
      email: request.adminEmail,
      role: 'admin',
      expiresAt: new Date('2026-12-08T09:00:00Z'),
    };
    createForCustomer.mockImplementationOnce(async (_input, alongside) => {
      await (alongside as Sent)({ tx: 'tx', invitation, token: 'the-token' });
      return { token: 'the-token' };
    });
    // Sent by email: the console is given no link.
    await expect(createWorkspaceForCustomer(request)).resolves.toEqual({ link: null, emailed: true });
    expect(createForCustomer).toHaveBeenCalledWith({ operatorId: PIA, ...request }, expect.any(Function));
    expect(queueEmail).toHaveBeenCalledExactlyOnceWith(
      { tx: 'tx', workspaceId: request.requestKey },
      {
        template: 'member-invitation',
        to: request.adminEmail,
        causedBy: 'invitation-1',
        sender: expect.objectContaining({ workspace: request.name }),
        data: {
          role: 'admin',
          scope: null,
          expiresAt: invitation.expiresAt,
          link: 'https://app.credalent.example/invite?token=the-token',
        },
      },
    );
  });

  type FirstSend = (tx: string, invitation: object, token: string) => Promise<void>;
  const moved = { workspaceId: DEMO, invitationId: 'invitation-1', email: 'omar.agency@example.com' };
  const sends = (result: string) =>
    companyPeopleConsole.changeFirstAdmin.mockImplementationOnce(async (_input, send) => {
      await (send as FirstSend)(
        'tx',
        { id: 'invitation-2', email: moved.email, role: 'admin', expiresAt: new Date(0) },
        'the-token',
      );
      return result;
    });

  // SAFETY: mutation check: `sendFirstAdmin` asked for 'workspaces.view', and getFirstAdminInvitation likewise -> the role table above failed
  // SAFETY: mutation check: the replaced invitation not passed on, so nothing cancelled -> the emailed case failed
  // SAFETY: mutation check: returned the link whatever the result -> the rolled-back case failed
  // SAFETY: mutation check: returned the link where email is on -> the emailed case failed
  it.each([
    ['emailed, and the console is given no link', true, 'sent', { ok: true, link: null }],
    [
      'where sending is off, given once and not emailed',
      false,
      'sent',
      { ok: true, link: 'https://app.credalent.example/invite?token=the-token' },
    ],
    ['rolled back because someone joined: no link', false, 'joined', { ok: false, error: 'joined' }],
  ])('AIV-P5-084: a first admin’s new link is %s', async (_, on, result, expected) => {
    session.mockResolvedValue(PIA);
    queueEmail.mockClear();
    cancelQueued.mockClear();
    notifications.on = on;
    sends(result);
    try {
      await expect(operatorModule.changeFirstAdminAddress(moved)).resolves.toEqual(expected);
    } finally {
      notifications.on = true;
    }
    expect(companyPeopleConsole.changeFirstAdmin).toHaveBeenLastCalledWith(
      { ...moved, operatorId: PIA, channel: on ? 'email' : 'link' },
      expect.any(Function),
    );
    expect(queueEmail.mock.calls.map(([, email]) => (email as { to: string }).to)).toEqual(on ? [moved.email] : []);
    // What still waits for the replaced invitation is taken back first, in the change's transaction.
    expect(cancelQueued.mock.calls).toEqual(
      on ? [[{ tx: 'tx', workspaceId: DEMO }, moved.invitationId, 'member-invitation']] : [],
    );
    if (on) expect(cancelQueued.mock.invocationCallOrder[0]).toBeLessThan(queueEmail.mock.invocationCallOrder[0] ?? 0);
  });

  const running = trialOf(DEMO, 'active', '2099-01-01');
  const ended = trialOf('ended', 'active', '2000-01-01');
  const suspended = trialOf('suspended', 'suspended', '2099-01-01');

  // SAFETY: mutation check: counted and showed trials in the pilot too -> this test failed
  it('counts and shows only a running trial of an active workspace, and nothing in the pilot', async () => {
    session.mockResolvedValue(PIA);
    ai.usage.mockResolvedValue({ days: [] });
    const all = [running, ended, suspended];
    bellRead.workspaces.mockResolvedValue(all);
    listSummaries.mockResolvedValue({ total: 3, summaries: all });
    await expect(countOnTrial()).resolves.toBe(1);
    expect(await shownTrials()).toEqual([{ daysLeft: expect.any(Number), seats: 3, used: 2 }, null, null]);

    pilot.on = true;
    await expect(countOnTrial()).resolves.toBeNull();
    expect(await shownTrials()).toEqual([null, null, null]);
  });
});

// AIV-P2-205 (ADR-029 points 6, 8 and 10): more places for a company and a change of its owner, from the console. The
// database side is tests/integration/src/company-places.test.ts and company-owner-change.test.ts. Synthetic cast: Lina H
// is an operator Admin; Ayesha Perera owns "Demo Hiring Co" here and Yara Rahman is one of its admins.
const waitingRequest = (action: string, kind: string, input: object, askedBy: string) => ({
  id: '0190d4a2-0000-7000-8000-0000000000e5',
  action,
  input: { kind, input },
  askedBy,
  askedAt: new Date('2026-12-28T09:00:00Z'),
  expiresAt: new Date('2026-12-29T09:00:00Z'),
});

describe("a company's places and its owner (AIV-P2-205)", () => {
  const m = operatorModule;
  const LINA = '0190d4a2-0000-7000-8000-00000000a007';
  const AYESHA = '0190d4a2-0000-7000-8000-00000000b001';
  const YARA = '0190d4a2-0000-7000-8000-00000000b002';
  const KEY = '0190d4a2-0000-7000-8000-0000000000f1';
  const places = {
    workspaceId: DEMO,
    members: 12,
    requestKey: KEY,
    basedOn: 0,
    reason: 'Two recruiters join in January',
  };
  const owner = { workspaceId: DEMO, toUserId: YARA, reason: 'The owner left in November; nobody can hand over.' };
  const facts = { status: 'active', ownerUserId: AYESHA, adminIds: [YARA], waiting: null, undoOpen: false };
  const waiting = waitingRequest;

  beforeEach(() => {
    for (const [id, email, displayName] of [
      [LINA, 'lina.h@example.com', 'Lina H'],
      [AYESHA, 'ayesha.perera@example.com', 'Ayesha Perera'],
      [YARA, 'yara.rahman@example.com', 'Yara Rahman'],
    ] as const)
      users[id] = { id, email, displayName, createdAt: new Date(0) };
    roles.set('lina.h@example.com', 'admin');
    notifications.on = true;
    ownerFacts.mockResolvedValue(facts);
    seatsUsed.mockResolvedValue(4);
    approvals.waiting.mockResolvedValue([]);
    subscriptionContract.checkPlaces.mockReset();
  });

  describe('Scenario: An operator Owner adds places', () => {
    it('Pia gives 12 places alone, once per key, and Ayesha is told in the same transaction', async () => {
      session.mockResolvedValue(PIA);
      expect(await m.giveMorePlaces(places)).toBeUndefined();
      expect(subscriptionContract.givePlaces).toHaveBeenCalledExactlyOnceWith(
        { ...places, operatorId: PIA },
        expect.any(Function),
      );
      expect(approvals.ask).not.toHaveBeenCalled();
      // Counts and a link to her team page: no price, and nobody's name in the data.
      expect(queueEmail).toHaveBeenCalledExactlyOnceWith(
        { tx: 'tx', workspaceId: DEMO },
        {
          template: 'places-given',
          to: 'ayesha.perera@example.com',
          causedBy: KEY,
          sender: expect.objectContaining({ name: 'Pia Platform', workspace: 'Demo Hiring Co' }),
          data: { from: 10, to: 12, link: 'https://app.credalent.example/app/settings/members/roles' },
        },
      );
    });

    it('the card reads "4 of 10 used", and the preview gives the new amounts to a role that sees prices only', async () => {
      session.mockResolvedValue(PIA);
      expect(await m.companyPlaces(DEMO)).toEqual({ used: 4, places: 10, alone: true, tells: true, waiting: null });
      expect(await m.previewMorePlaces(DEMO, 12)).toEqual({
        used: 4,
        from: 10,
        to: 12,
        basedOn: 0,
        amounts: {
          currentNext: { amountMinor: 145_000, currency: 'AED' },
          next: { amountMinor: 169_000, currency: 'AED' },
          renewsOn: '2027-01-01',
        },
      });
      session.mockResolvedValue(LINA);
      expect(await m.companyPlaces(DEMO)).toEqual({ used: 4, places: 10, alone: false, tells: true, waiting: null });
      // Where no email leaves, or the workspace has no owner yet, the card does not say the owner is told.
      notifications.on = false;
      expect(await m.companyPlaces(DEMO)).toMatchObject({ tells: false });
      notifications.on = true;
      ownerFacts.mockResolvedValueOnce({ ...facts, ownerUserId: null });
      expect(await m.companyPlaces(DEMO)).toMatchObject({ tells: false });
      expect(await m.previewMorePlaces(DEMO, 12)).toMatchObject({ from: 10, to: 12, amounts: null });
    });

    // SAFETY: mutation check: removed `if (pilotMode()) notFound()` from givePlacesAs -> this test failed (a request
    // asked before the pilot began was agreed, and the places given, while it ran)
    it('"Not available for this workspace": no subscription, one that ends or changes, and the pilot', async () => {
      session.mockResolvedValue(PIA);
      for (const subscription of [null, { members: 10, endsOn: '2027-01-01' }, { members: 10, pending: {} }]) {
        subscriptionContract.subscriptionOf.mockResolvedValueOnce(subscription);
        expect(await m.companyPlaces(DEMO)).toBeNull();
      }
      pilot.on = true;
      expect(await m.companyPlaces(DEMO)).toBeNull();
      await expect(m.giveMorePlaces(places)).rejects.toThrow('NEXT_HTTP_ERROR_FALLBACK;404');
      await expect(m.previewMorePlaces(DEMO, 12)).rejects.toThrow('NEXT_HTTP_ERROR_FALLBACK;404');
      // Nor by agreeing to a request an Admin asked before the pilot began.
      const request = waiting('places.give', 'places', places, LINA);
      approvals.waiting.mockResolvedValue([request]);
      await expect(agreeRequest(request.id)).rejects.toThrow('NEXT_HTTP_ERROR_FALLBACK;404');
      expect(approvals.agree).not.toHaveBeenCalled();
      expect(subscriptionContract.givePlaces).not.toHaveBeenCalled();
      expect(approvals.ask).not.toHaveBeenCalled();
    });

    it('where no email leaves, the places are still given and nobody is written to', async () => {
      notifications.on = false;
      session.mockResolvedValue(PIA);
      await m.giveMorePlaces(places);
      expect(subscriptionContract.givePlaces).toHaveBeenCalledExactlyOnceWith(
        { ...places, operatorId: PIA },
        undefined,
      );
      expect(queueEmail).not.toHaveBeenCalled();
    });
  });

  describe('Scenario: An Admin needs a second person', () => {
    // SAFETY: mutation check: made `guarded` apply for every role (`if (!needsSecondPerson(...))` always true) -> this
    // test failed (Lina's 12 places were given at once)
    it('Lina saves 12 places: she only asks, and nothing is given until an operator Owner agrees', async () => {
      session.mockResolvedValue(LINA);
      expect(await m.giveMorePlaces(places)).toBe('waiting');
      expect(approvals.ask).toHaveBeenCalledExactlyOnceWith({
        actorId: LINA,
        action: 'places.give',
        input: { kind: 'places', input: places },
      });
      expect(subscriptionContract.givePlaces).not.toHaveBeenCalled();
      expect(queueEmail).not.toHaveBeenCalled();

      const request = waiting('places.give', 'places', places, LINA);
      approvals.waiting.mockResolvedValue([request]);
      session.mockResolvedValue(PIA);
      await agreeRequest(request.id);
      // As Lina, who asked; the agreement is marked used in the change's transaction, before the owner's email.
      expect(subscriptionContract.givePlaces).toHaveBeenCalledExactlyOnceWith(
        { ...places, operatorId: LINA },
        expect.any(Function),
      );
      expect(approvals.agree).toHaveBeenCalledWith('tx', {
        actorId: PIA,
        requestId: request.id,
        action: 'places.give',
        input: request.input,
        alsoNeeds: [],
      });
      expect(approvals.agree.mock.invocationCallOrder[0]).toBeLessThan(queueEmail.mock.invocationCallOrder[0] ?? 0);
    });

    // SAFETY: mutation check: removed `await subscriptionConsole().checkPlaces(input)` from COMPANY_CHECKS.places ->
    // this test failed (a request whose reason holds an email address was stored for a second person)
    it('a change the subscription would refuse is refused to her form and never waits: a reason with an address too', async () => {
      session.mockResolvedValue(LINA);
      for (const refusal of ['reason_has_contact', 'vat_missing', 'changed', 'places_not_more'] as const) {
        subscriptionContract.checkPlaces.mockRejectedValueOnce(new SubscriptionError(refusal));
        await expect(m.giveMorePlaces(places)).rejects.toMatchObject({ code: refusal });
      }
      // The check is given what the change would be given, without the key: the reason, the places, the preview's base.
      const { requestKey: _key, ...checked } = places;
      expect(subscriptionContract.checkPlaces).toHaveBeenLastCalledWith(checked);
      expect(approvals.ask).not.toHaveBeenCalled();
    });

    // SAFETY: mutation check: removed the `companyRequest` check from `guarded` -> this test failed (a second request
    // for the same company was stored, under a new key)
    it('while her request waits, saving again asks nobody again, and the card shows the request in place of the form', async () => {
      session.mockResolvedValue(LINA);
      approvals.waiting.mockResolvedValue([waiting('places.give', 'places', places, LINA)]);
      expect(await m.giveMorePlaces({ ...places, requestKey: '0190d4a2-0000-7000-8000-0000000000f2' })).toBe('waiting');
      expect(await m.giveMorePlaces({ ...places, members: 14 })).toBe('waiting');
      expect(approvals.ask).not.toHaveBeenCalled();
      expect(subscriptionContract.checkPlaces).not.toHaveBeenCalled();
      expect(await m.companyPlaces(DEMO)).toMatchObject({ alone: false, waiting: 12 });
      // Another company's request is not this one's.
      approvals.waiting.mockResolvedValue([waiting('places.give', 'places', { ...places, workspaceId: GULF }, LINA)]);
      expect(await m.companyPlaces(DEMO)).toMatchObject({ waiting: null });
      expect(await m.giveMorePlaces(places)).toBe('waiting');
      expect(approvals.ask).toHaveBeenCalledOnce();
    });

    // AIV-P2-227: a places or owner request is taken back by its asker like any other, and can then be asked again.
    it('Lina takes her request back; once it no longer waits, saving asks a second person again', async () => {
      session.mockResolvedValue(LINA);
      const request = waiting('places.give', 'places', places, LINA);
      approvals.waiting.mockResolvedValue([request]);
      await m.withdrawRequest(request.id);
      expect(approvals.withdraw).toHaveBeenCalledExactlyOnceWith({ actorId: LINA, requestId: request.id });
      approvals.waiting.mockResolvedValue([]);
      expect(await m.companyPlaces(DEMO)).toMatchObject({ waiting: null });
      expect(await m.giveMorePlaces(places)).toBe('waiting');
      expect(approvals.ask).toHaveBeenCalledOnce();
    });

    it('the second person reads the places before and after, read now; a stale request says it would not go through', async () => {
      const request = waiting('places.give', 'places', places, LINA);
      approvals.waiting.mockResolvedValue([request]);
      session.mockResolvedValue(PIA);
      expect(await previewRequest(request.id)).toMatchObject({
        refused: false,
        places: { used: 4, from: 10, to: 12, amounts: { next: { amountMinor: 169_000 } } },
      });
      subscriptionContract.previewPlaces.mockResolvedValueOnce({
        ...(await subscriptionContract.previewPlaces(DEMO, 12)),
        basedOn: 1,
      });
      expect(await previewRequest(request.id)).toEqual({ changes: null, refused: true });
      subscriptionContract.previewPlaces.mockRejectedValueOnce(new SubscriptionError('change_pending'));
      expect(await previewRequest(request.id)).toEqual({ changes: null, refused: true });
      // In the pilot no places are given: the request reads as one that would no longer go through, not as a missing page.
      pilot.on = true;
      expect(await previewRequest(request.id)).toEqual({ changes: null, refused: true });
    });
  });

  describe('Scenario: Change the owner', () => {
    const request = waiting('company.owner', 'companyOwner', owner, PIA);

    // SAFETY: mutation check: made `guarded` apply for every role (`if (!needsSecondPerson(...))` always true) -> this
    // test failed (403 where 'waiting' was expected: replaceOwnerAs refuses to run with no agreement, and the module
    // refuses one person twice, company-owner-change.test.ts)
    it('an operator Owner only ever asks: nothing is stored and nobody is written to', async () => {
      session.mockResolvedValue(PIA);
      expect(await m.changeCompanyOwner(owner)).toBe('waiting');
      expect(approvals.ask).toHaveBeenCalledExactlyOnceWith({
        actorId: PIA,
        action: 'company.owner',
        input: { kind: 'companyOwner', input: owner },
      });
      expect(replaceOwner).not.toHaveBeenCalled();
      expect(queueEmail).not.toHaveBeenCalled();
    });

    it('Theo agrees: the change is stored as asked by Pia and agreed by Theo, and Ayesha gets the date she can stop it by', async () => {
      approvals.waiting.mockResolvedValue([request]);
      session.mockResolvedValue(THEO);
      await agreeRequest(request.id);
      expect(replaceOwner).toHaveBeenCalledExactlyOnceWith(
        { ...owner, askedBy: PIA, agreedBy: THEO, ownerCanBeTold: true },
        expect.any(Function),
      );
      expect(approvals.agree).toHaveBeenCalledWith('tx', {
        actorId: THEO,
        requestId: request.id,
        action: 'company.owner',
        input: request.input,
        alsoNeeds: [],
      });
      expect(queueEmail).toHaveBeenCalledExactlyOnceWith(
        { tx: 'tx', workspaceId: DEMO },
        {
          template: 'owner-change',
          to: 'ayesha.perera@example.com',
          causedBy: DEMO,
          sender: expect.objectContaining({ name: 'Pia Platform', workspace: 'Demo Hiring Co' }),
          data: {
            person: 'Yara Rahman',
            applyAt: new Date('2026-12-31T09:00:00Z'),
            link: 'https://app.credalent.example/app/settings/members/roles',
          },
        },
      );
      expect(approvals.agree.mock.invocationCallOrder[0]).toBeLessThan(queueEmail.mock.invocationCallOrder[0] ?? 0);
    });

    it('a chosen admin with no name is named to the owner by a masked address, never the whole one', async () => {
      users[YARA] = { id: YARA, email: 'yara.rahman@example.com', displayName: null, createdAt: new Date(0) };
      approvals.waiting.mockResolvedValue([request]);
      session.mockResolvedValue(THEO);
      await agreeRequest(request.id);
      expect(queueEmail.mock.calls[0]?.[1]).toMatchObject({ data: { person: 'y***@example.com' } });
    });

    it('Pia cannot agree to her own request, and Lina H, an Admin, can neither ask nor agree', async () => {
      approvals.waiting.mockResolvedValue([request]);
      session.mockResolvedValue(PIA);
      await expect(agreeRequest(request.id)).rejects.toThrow('NEXT_HTTP_ERROR_FALLBACK;403');
      session.mockResolvedValue(LINA);
      await expect(agreeRequest(request.id)).rejects.toThrow('NEXT_HTTP_ERROR_FALLBACK;403');
      await expect(m.changeCompanyOwner(owner)).rejects.toThrow('NEXT_HTTP_ERROR_FALLBACK;403');
      // Nor is she given the card's names.
      await expect(m.companyOwnerCard(DEMO)).rejects.toThrow('NEXT_HTTP_ERROR_FALLBACK;403');
      expect(ownerFacts).not.toHaveBeenCalled();
      expect(replaceOwner).not.toHaveBeenCalled();
      expect(approvals.ask).not.toHaveBeenCalled();
    });

    // SAFETY: mutation check: removed the `fromUserId !== owner.id` refusal from ownerChangeEmail -> this test failed
    // (the change was stored and the email went to Ayesha, who was no longer the owner it would replace)
    it('an owner who changed between the read and the lock gets no email and the change is not stored', async () => {
      approvals.waiting.mockResolvedValue([request]);
      session.mockResolvedValue(THEO);
      replaceOwner.mockImplementationOnce(async (_input, alongside) =>
        alongside?.('tx', { fromUserId: YARA, toUserId: YARA, applyAt: new Date('2026-12-31T09:00:00Z') }),
      );
      await expect(agreeRequest(request.id)).rejects.toMatchObject({ code: 'status_conflict' });
      expect(queueEmail).not.toHaveBeenCalled();
    });

    it('the second person reads who the owner is, when they were last active and who would replace them', async () => {
      approvals.waiting.mockResolvedValue([request]);
      session.mockResolvedValue(THEO);
      lastActive.mockResolvedValueOnce(new Map([[AYESHA, new Date('2026-10-02T08:00:00Z')]]));
      expect(await previewRequest(request.id)).toEqual({
        changes: null,
        refused: false,
        owner: {
          current: { name: 'Ayesha Perera', lastActiveAt: new Date('2026-10-02T08:00:00Z') },
          next: 'Yara Rahman',
          waitDays: 3,
        },
      });
      // Yara stopped being an admin since it was asked: agreeing would no longer go through.
      ownerFacts.mockResolvedValueOnce({ ...facts, adminIds: [] });
      expect(await previewRequest(request.id)).toEqual({ changes: null, refused: true });
    });

    it('the card names the owner and the admins who could replace them, and a change that waits', async () => {
      session.mockResolvedValue(PIA);
      expect(await m.companyOwnerCard(DEMO)).toEqual({
        admins: [{ id: YARA, name: 'Yara Rahman' }],
        waiting: null,
        unavailable: null,
        waitDays: 3,
        asked: false,
        askedFor: null,
      });
      // A request that waits for a second person is shown on the card, with who it is for, also after the page is
      // opened again.
      approvals.waiting.mockResolvedValueOnce([request]);
      expect(await m.companyOwnerCard(DEMO)).toMatchObject({ asked: true, askedFor: 'Yara Rahman' });
      const applyAt = new Date('2026-12-31T09:00:00Z');
      ownerFacts.mockResolvedValue({ ...facts, waiting: { toUserId: YARA, applyAt } });
      expect(await m.companyOwnerCard(DEMO)).toMatchObject({
        waiting: { to: 'Yara Rahman', applyAt },
        unavailable: 'owner_change_waiting',
      });
    });
  });

  describe('Scenario Outline: Refused', () => {
    // SAFETY: mutation check: removed the `ownerChangeRefusal` check from COMPANY_CHECKS.companyOwner -> this test
    // failed (a change to a recruiter was stored as a request for a second person)
    it('a chosen person who is not an active admin, a short reason, a suspended or unknown workspace: never a request', async () => {
      session.mockResolvedValue(PIA);
      const refusedWith = (code: string, input = owner) =>
        expect(m.changeCompanyOwner(input)).rejects.toMatchObject({ code });
      await refusedWith('not_admin', { ...owner, toUserId: AYESHA });
      await refusedWith('reason_required', { ...owner, reason: 'left' });
      ownerFacts.mockResolvedValueOnce({ ...facts, status: 'suspended' });
      await refusedWith('status_conflict');
      ownerFacts.mockResolvedValueOnce({ ...facts, ownerUserId: null });
      await refusedWith('no_owner');
      ownerFacts.mockResolvedValueOnce(null);
      await refusedWith('not_found');
      expect(approvals.ask).not.toHaveBeenCalled();
    });
  });

  describe('Scenario: No email, no change of owner', () => {
    // SAFETY: mutation check: passed `true` for `canTell` in COMPANY_CHECKS.companyOwner -> this test failed (the change
    // was asked for where the owner could not be told)
    it('with outbound email off "Change owner" is unavailable, says why, and is refused on the server', async () => {
      notifications.on = false;
      session.mockResolvedValue(PIA);
      expect(await m.companyOwnerCard(DEMO)).toMatchObject({ unavailable: 'owner_not_told' });
      await expect(m.changeCompanyOwner(owner)).rejects.toMatchObject({ code: 'owner_not_told' });
      expect(approvals.ask).not.toHaveBeenCalled();
      // Asked while email was on, agreed after it was turned off: the module is told the owner cannot be told.
      approvals.waiting.mockResolvedValue([waiting('company.owner', 'companyOwner', owner, PIA)]);
      session.mockResolvedValue(THEO);
      await agreeRequest('0190d4a2-0000-7000-8000-0000000000e5');
      expect(replaceOwner).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ ownerCanBeTold: false }),
        expect.any(Function),
      );
      expect(queueEmail).not.toHaveBeenCalled();
    });
  });
});

const supportFound = (n: number) => ({
  id: `0190d4a2-0000-7000-8000-00000000c00${n}`,
  number: `CR-100${n}`,
  title: 'Upload stops',
  status: 'working',
  workspaceId: 'w-gulf',
  candidate: null,
});
const asRole = (role: OperatorRole) => roles.set('rania.k@example.com', role);

const byWorkspace = (parts: Record<string, unknown[]>) =>
  deletions.listDeletionRequests.mockImplementation(async (...args: unknown[]) => parts[String(args[0])] ?? []);
const called = (fn: { mock: { calls: unknown[][] } }) => fn.mock.calls.map(([input]) => input);

describe('Feature: Start a request’s erasure in each of its workspaces (AIV-P5-086, AIV-P5-085)', () => {
  const RANIA = '0190d4a2-0000-7000-8000-00000000a005';
  const GROUP = '0190d4a2-0000-7000-8000-0000000000aa';
  const part = (requestId: string, more = {}) => ({
    requestId,
    accountRequestId: GROUP,
    requestedAt: new Date(0),
    status: 'open',
    closedAs: null,
    handledBy: null,
    completedAt: null,
    approved: false,
    stuck: false,
    ...more,
  });
  beforeEach(() => {
    users[RANIA] = { id: RANIA, email: 'rania.k@example.com', displayName: 'Rania K', createdAt: new Date(0) };
    session.mockResolvedValue(RANIA);
    asRole('admin');
    const gulf = { ...summary, id: 'w-gulf', name: 'Gulf Talent Partners' };
    listSummaries.mockImplementation(async () => ({ total: 2, summaries: [summary, gulf] }));
    byWorkspace({ [DEMO]: [part('r1'), part('other', { accountRequestId: null })], 'w-gulf': [part('r2')] });
  });
  afterEach(() => {
    listSummaries.mockImplementation(async () => ({ total: 1, summaries: [summary] }));
    deletions.listDeletionRequests.mockImplementation(async () => []);
    deletions.approveDeletionRequest.mockReset().mockResolvedValue('approved');
    deletions.rerunErasure.mockReset().mockResolvedValue('started');
  });

  it('approves every part of the row and no other request, as the operator signed in', async () => {
    expect(await operatorModule.approveDeletionRequest(GROUP)).toBe('started');
    expect(called(deletions.approveDeletionRequest)).toEqual([
      { operatorId: RANIA, workspaceId: DEMO, requestId: 'r1' },
      { operatorId: RANIA, workspaceId: 'w-gulf', requestId: 'r2' },
    ]);
  });

  it('Scenario: Partly failed: one workspace fails, the other starts, and it says so', async () => {
    deletions.approveDeletionRequest.mockRejectedValueOnce(new Error('down'));
    expect(await operatorModule.approveDeletionRequest(GROUP)).toBe('partly');
    expect(deletions.approveDeletionRequest).toHaveBeenCalledTimes(2);
  });

  it('nothing started is a failure, and a closed or unknown request has nothing to start', async () => {
    deletions.approveDeletionRequest.mockRejectedValue(new Error('down'));
    await expect(operatorModule.approveDeletionRequest('other')).rejects.toThrow('erasure not started');
    deletions.approveDeletionRequest.mockReset().mockResolvedValue('closed');
    expect(await operatorModule.approveDeletionRequest('other')).toBe('gone');
    expect(await operatorModule.approveDeletionRequest('nope')).toBe('gone');
  });

  it('runs only the stuck parts again', async () => {
    byWorkspace({ [DEMO]: [part('r1', { approved: true })], 'w-gulf': [part('r2', { approved: true, stuck: true })] });
    expect(await operatorModule.rerunErasure(GROUP)).toBe('started');
    expect(called(deletions.rerunErasure)).toEqual([{ operatorId: RANIA, workspaceId: 'w-gulf', requestId: 'r2' }]);
    deletions.rerunErasure.mockResolvedValue('running');
    expect(await operatorModule.rerunErasure(GROUP)).toBe('gone');
  });
});

describe('Feature: Search from the console top bar (AIV-P5-063)', () => {
  const RANIA = '0190d4a2-0000-7000-8000-00000000a005';
  const gulf = { ...summary, id: 'w-gulf', name: 'Gulf Talent Partners', type: 'agency' };
  const person = '0190d4a2-0000-7000-8000-000000000777';
  const asked = (end: string, status = 'open', day = 0, account: string | null = null) => ({
    requestId: `0190d4a2-0000-7000-8000-000000000${end}`,
    accountRequestId: account && `0190d4a2-0000-7000-8000-000000000${account}`,
    personId: person,
    requestedAt: new Date(day * 86_400_000),
    status,
    handledBy: null,
    completedAt: null,
    approved: false,
  });
  const all = [summary, gulf];
  beforeEach(() => {
    users[RANIA] = { id: RANIA, email: 'rania.k@example.com', displayName: 'Rania K', createdAt: new Date(0) };
    session.mockResolvedValue(RANIA);
    listSummaries.mockImplementation(async (search) => {
      const { query } = search as { query: string };
      const found = all.filter((w) => w.name.toLowerCase().includes(query.toLowerCase()));
      return { total: found.length, summaries: found };
    });
    deletions.listDeletionRequests.mockImplementation(async (...args: unknown[]) =>
      args[0] === DEMO ? [asked('204'), asked('9ab', 'open', 1)] : [],
    );
    listFlagged.mockImplementation(async (workspaceId) =>
      workspaceId === 'w-gulf' ? [{ jobId: 'j1', title: 'Accountant', postedAt: new Date(0), flags: [] }] : [],
    );
  });
  afterEach(() => {
    listSummaries.mockImplementation(async () => ({ total: 1, summaries: [summary] }));
    deletions.listDeletionRequests.mockImplementation(async () => []);
    listFlagged.mockImplementation(async () => []);
  });

  it('finds a workspace by name, with its flagged listing for a role that moderates', async () => {
    asRole('admin');
    expect(await operatorModule.consoleSearch('gulf')).toEqual({
      workspaces: [{ id: 'w-gulf', name: 'Gulf Talent Partners', type: 'agency' }],
      requests: [{ kind: 'listing', id: 'j1', workspaceName: 'Gulf Talent Partners', title: 'Accountant' }],
      support: [],
      more: false,
    });
  });

  // SAFETY: mutation check: matched and showed personId's end again -> this test failed
  it('finds a deletion request by the end the queue shows, one of two, and never by the person id', async () => {
    asRole('admin');
    for (const end of ['204', '9ab']) {
      expect((await operatorModule.consoleSearch(`…${end}`)).requests).toEqual([
        { kind: 'privacy', id: asked(end).requestId, workspaceName: 'Demo Hiring Co', ending: end },
      ]);
    }
    expect(await operatorModule.consoleSearch('777')).toEqual({
      workspaces: [],
      requests: [],
      support: [],
      more: false,
    });
    expect(JSON.stringify(await operatorModule.consoleSearch('204'))).not.toContain(person);
  });

  // SAFETY: mutation check: read the named workspaces' requests only -> this test failed
  it('finds one row for an account deletion, by the end the queue shows or any of its workspaces', async () => {
    asRole('admin');
    deletions.listDeletionRequests.mockImplementation(async (...args: unknown[]) => [
      asked(args[0] === DEMO ? '111' : '222', 'open', 0, 'acc'),
    ]);
    const row = { kind: 'privacy', id: asked('acc').requestId, workspaceName: null, ending: 'acc' };
    for (const term of ['demo', 'acc']) expect((await operatorModule.consoleSearch(term)).requests).toEqual([row]);
    expect((await operatorModule.consoleSearch('111')).requests).toEqual([]);
  });

  it('puts waiting requests first, keeps a flagged listing a place, and says there are more', async () => {
    asRole('admin');
    const done = ['d01', 'd02', 'd03', 'd04', 'd05'].map((end) => asked(end, 'done'));
    deletions.listDeletionRequests.mockImplementation(async () => [...done, asked('a01', 'open', 9)]);
    listFlagged.mockImplementation(async () => [{ jobId: 'j1', title: 'Accountant', postedAt: new Date(0) }]);
    listSummaries.mockImplementation(async () => ({ total: 1, summaries: [gulf] }));
    const first = await operatorModule.consoleSearch('gulf');
    expect(first.requests.map((r) => (r.kind === 'privacy' ? r.ending : r.kind))).toEqual([
      'a01',
      'listing',
      'd01',
      'd02',
      'd03',
    ]);
    expect(first.more).toBe(true);

    const open = ['a01', 'a02', 'a03', 'a04', 'a05', 'a06'].map((end) => asked(end));
    deletions.listDeletionRequests.mockImplementation(async () => open);
    expect((await operatorModule.consoleSearch('gulf')).requests.map((r) => r.kind)).toEqual([
      'privacy',
      'privacy',
      'privacy',
      'privacy',
      'listing',
    ]);
  });

  it('reads the workspaces once a search, and nothing for one character', async () => {
    asRole('owner');
    listSummaries.mockClear();
    await operatorModule.consoleSearch('204');
    expect(listSummaries).toHaveBeenCalledOnce();
    listSummaries.mockClear();
    expect(await operatorModule.consoleSearch('g')).toEqual({ workspaces: [], requests: [], support: [], more: false });
    expect(listSummaries).not.toHaveBeenCalled();
  });

  // SAFETY: mutation check: removed the operatorMay guard on each source -> this test failed
  it.each(['sales', 'support', 'quality', 'view_only'] as const)(
    '%s is shown workspaces only: no privacy request or listing is read',
    async (role) => {
      asRole(role);
      expect((await operatorModule.consoleSearch('gulf')).requests).toEqual([]);
      expect((await operatorModule.consoleSearch('204')).requests).toEqual([]);
      expect(deletions.listDeletionRequests).not.toHaveBeenCalled();
      expect(listFlagged).not.toHaveBeenCalled();
    },
  );

  it('a role that opens none of the pages reads nothing', async () => {
    asRole('marketing');
    expect(await operatorModule.consoleSearch('gulf')).toEqual({
      workspaces: [],
      requests: [],
      support: [],
      more: false,
    });
    expect(listSummaries).not.toHaveBeenCalled();
  });

  it.each(['owner', 'admin', 'support'] as const)('%s finds support requests, five at most', async (role) => {
    asRole(role);
    supportConsole.search.mockResolvedValueOnce([1, 2, 3, 4, 5, 6].map(supportFound));
    const results = await operatorModule.consoleSearch('upload');
    expect(supportConsole.search).toHaveBeenLastCalledWith('upload', 6);
    expect(results.support).toHaveLength(5);
    expect(results.support[0]).toEqual({
      id: supportFound(1).id,
      number: 'CR-1001',
      title: 'Upload stops',
      status: 'working',
      workspaceName: 'Gulf Talent Partners',
      candidate: null,
    });
    expect(results.more).toBe(true);
  });

  // SAFETY: mutation check: removed the operatorMay(role, 'support.answer') guard on the search -> this test failed
  it.each(['sales', 'quality', 'view_only', 'marketing'] as const)(
    '%s gets no support result, and no request is read',
    async (role) => {
      asRole(role);
      supportConsole.search.mockClear();
      supportConsole.search.mockResolvedValue([supportFound(1)]);
      expect((await operatorModule.consoleSearch('CR-1001')).support).toEqual([]);
      expect(supportConsole.search).not.toHaveBeenCalled();
      supportConsole.search.mockResolvedValue([]);
    },
  );

  // SAFETY: mutation check: removed operatorMay(role, 'workspaces.view') in listMessages -> this test failed
  it('names up to three workspaces of a chosen list, and only for a role that may see workspaces', async () => {
    const list = vi.fn(async () => ({
      rows: [{ id: 'b1', scope: 'chosen', workspaceIds: ['a', 'b', 'c', 'd', 'e'] }],
      total: 1,
      held: false,
      stopped: false,
    }));
    Object.assign(news, { list, week: vi.fn(async () => ({})) });
    asRole('admin');
    const { rows } = await operatorModule.listMessages({ filter: 'all', page: 1 });
    expect(rows[0]?.companies).toEqual({ names: Array(3).fill(summary.name), more: 2 });
    asRole('marketing');
    expect((await operatorModule.listMessages({ filter: 'all', page: 1 })).rows[0]).not.toHaveProperty('companies');
  });

  // AIV-P2-245. SAFETY: mutation check: read the week's figures, and left the ids in their stored order, for a company
  // -> this test failed
  it('gives a company’s tab no week figures, and names that company first', async () => {
    const list = vi.fn(async () => ({
      rows: [{ id: 'b1', scope: 'chosen', workspaceIds: ['a', 'b', 'c', 'd', 'e'] }],
      total: 1,
      held: false,
      stopped: false,
    }));
    const week = vi.fn(async () => ({}));
    const before = { ...news };
    try {
      Object.assign(news, { list, week });
      listSummaries.mockClear();
      asRole('admin');
      getSummary.mockImplementation(async (id: string) => ({ ...summary, id, name: `Company ${id}` }));
      const found = await operatorModule.listMessages({ filter: 'all', page: 1, workspaceId: 'e' });
      expect(list).toHaveBeenCalledWith({ filter: 'all', page: 1, workspaceId: 'e' });
      expect(week).not.toHaveBeenCalled();
      expect(found.week).toBeNull();
      expect(found.rows[0]?.companies).toEqual({ names: ['Company e', 'Company a', 'Company b'], more: 2 });
    } finally {
      getSummary.mockImplementation(async () => summary);
      Object.assign(news, before);
    }
  });

  it('looks an email address or a phone number up nowhere', async () => {
    asRole('owner');
    for (const term of ['candidate.one@example.com', '+971 50 000 0000'])
      expect(await operatorModule.consoleSearch(term)).toEqual({
        workspaces: [],
        requests: [],
        support: [],
        more: false,
      });
    expect(listSummaries).not.toHaveBeenCalled();
    expect(deletions.listDeletionRequests).not.toHaveBeenCalled();
  });

  it('gives at most five of a kind', async () => {
    asRole('owner');
    const many = Array.from({ length: 7 }, (_, n) => ({ ...summary, id: `w${n}`, name: `Gulf ${n}` }));
    listSummaries.mockImplementation(async () => ({ total: many.length, summaries: many }));
    listFlagged.mockImplementation(async (id) => [{ jobId: id, title: 'Accountant', postedAt: new Date(0) }]);
    const results = await operatorModule.consoleSearch('gulf');
    expect([results.workspaces.length, results.requests.length]).toEqual([5, 5]);
  });

  it('a signed-in non-operator gets 403 and nothing is read', async () => {
    session.mockResolvedValue(ALEX);
    await expect(operatorModule.consoleSearch('gulf')).rejects.toThrow('NEXT_HTTP_ERROR_FALLBACK;403');
    expect(listSummaries).not.toHaveBeenCalled();
  });
});

describe('the scoring model change log (AIV-P5-073)', () => {
  it('writes an entry and a correction as the signed-in operator', async () => {
    session.mockResolvedValue(PIA);
    await operatorModule.addModelChange(MODEL_CHANGE);
    expect(modelChanges.add).toHaveBeenCalledWith(MODEL_CHANGE, PIA);
    const words = { sentence: 'New words.', reason: 'Plainer words here' };
    await operatorModule.correctModelChange(DEMO, words);
    expect(modelChanges.correct).toHaveBeenCalledWith(DEMO, words, PIA);
  });

  // SAFETY: mutation check: made previewModelChange call the contract's add -> this test failed
  it('a preview asks the contract for a preview alone', async () => {
    session.mockResolvedValue(PIA);
    await expect(operatorModule.previewModelChange(MODEL_CHANGE)).resolves.toEqual({ change: MODEL_CHANGE });
    expect(modelChanges.preview).toHaveBeenCalledWith(MODEL_CHANGE);
    expect(modelChanges.add).not.toHaveBeenCalled();
  });

  // SAFETY: mutation check: dropped `about` in refusedAs -> this test failed
  it('a refusal says when it is about the reason', async () => {
    session.mockResolvedValue(PIA);
    modelChanges.correct.mockRejectedValueOnce(new ModelChangeError('email', 'reason'));
    await expect(operatorModule.correctModelChange(DEMO, { sentence: 'x', reason: 'y' })).resolves.toEqual({
      refused: 'email',
      about: 'reason',
    });
  });
});
