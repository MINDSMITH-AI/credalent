// The read-only view of a workspace's setup during approved support access (AIV-P5-083, ADR-030 point 3). Pure: the
// server's reads become the rows each section's one table shows (ADR-003).
import type { SupportSection } from '@credalent/workspaces';

/** The codes the reads hold, each with its words under `ops.supportSetup.values`. */
export type ValueCode =
  | 'owner'
  | 'admin'
  | 'recruiter'
  | 'hiring_owner'
  | 'interviewer'
  | 'active'
  | 'invited'
  | 'paused'
  | 'removed'
  | 'agency'
  | 'in_house'
  | 'mon_fri'
  | 'sun_thu'
  | 'seven'
  | 'defining_rubric'
  | 'collecting_evidence'
  | 'round_1'
  | 'decision'
  | 'closed'
  | 'draft'
  | 'awaiting_approval'
  | 'approved'
  | 'superseded'
  | 'returned'
  | 'queued'
  | 'sending'
  | 'sent'
  | 'failed'
  | 'bounced'
  | 'cancelled'
  | 'held'
  | 'video_call'
  | 'phone'
  | 'in_person'
  | 'connector'
  | 'teams_transcripts'
  | 'teams'
  | 'api_key'
  | 'several'
  | 'other'
  | 'accent_teal'
  | 'accent_ink'
  | 'accent_mulberry'
  | 'accent_amber'
  | 'member-invitation'
  | 'rubric-approval'
  | 'rubric-approved'
  | 'rubric-returned'
  | 'workspace-approved'
  | 'workspace-rejected'
  | 'role-family-request'
  | 'listing-moderated'
  | 'needs-you'
  | 'support-access-request'
  | 'invoice'
  | 'sign-in-help'
  | 'candidate-email';

export type SettingKey = keyof SetupSettings;

export type SetupCell =
  | string
  | number
  | boolean
  | Date
  | null
  | { code: ValueCode }
  | { setting: SettingKey }
  | { round: number; name: string | null };

export type SetupColumn =
  | 'setting'
  | 'value'
  | 'name'
  | 'email'
  | 'role'
  | 'status'
  | 'jobTitle'
  | 'access'
  | 'stage'
  | 'client'
  | 'owner'
  | 'published'
  | 'version'
  | 'approver'
  | 'approvedAt'
  | 'expiresAt'
  | 'service'
  | 'on'
  | 'connectedAt'
  | 'lastUsedAt'
  | 'template'
  | 'queuedAt'
  | 'sentAt'
  | 'messageId'
  | 'errorReference'
  | 'page';

/** `details` is what opens behind the row's arrow: a job's description, or what a member may see. */
export type SetupRow = { id: string; cells: Partial<Record<SetupColumn, SetupCell>>; details?: string };
export type SetupTable = { section: SupportSection; columns: SetupColumn[]; rows: SetupRow[] };

export const SETUP_PAGE_SIZE = 10;

type Person = { name: string | null; email: string };
export type SetupPeople = ReadonlyMap<string, Person>;
type Job = {
  id: string;
  title: string;
  description: string;
  stage: ValueCode;
  clientId: string | null;
  hiringOwnerUserId: string | null;
  published: boolean;
};

type Accent = 'teal' | 'ink' | 'mulberry' | 'amber';

export type SetupSettings = {
  name: string;
  type: ValueCode | null;
  hiringFocus: string;
  accent: Accent | null;
  brandColor: string | null;
  hasLogo: boolean;
  teamsTranscripts: boolean;
  candidateFeedbackEnabled: boolean;
  clientShareLinkDays: number;
  connectorEnabled: boolean;
  evidenceFollowUpAfterDays: number;
  evidenceFollowUpMax: number;
  evidencePortalLinkDays: number;
  invitationDays: number;
  mergeUndoDays: number;
  monthlyCloseTarget: number;
  pilotPassLinePercent: number;
  scorecardReminderMax: number;
  sessionIdleHours: number;
  sessionMaxDays: number;
  timeZone: string;
  workWeek: ValueCode;
};

const who = (people: SetupPeople, id: string | null) => {
  const person = id ? people.get(id) : undefined;
  return person ? (person.name ?? person.email) : null;
};
const titles = (jobs: readonly Job[]) => new Map(jobs.map((job) => [job.id, job.title]));
const table = (section: SupportSection, columns: SetupColumn[], rows: SetupRow[]): SetupTable => ({
  section,
  columns,
  rows,
});

export function settingsTable(
  settings: SetupSettings,
  rounds: readonly { number: number; name: string | null; format: ValueCode }[],
  jobTypeName: (key: string) => string,
) {
  const words = (key: SettingKey): SetupCell => {
    if (key === 'type' || key === 'workWeek') return settings[key] && { code: settings[key] };
    if (key === 'accent') return settings.accent && { code: `accent_${settings.accent}` };
    if (key !== 'hiringFocus') return settings[key];
    const focus = settings.hiringFocus;
    return focus === 'several' || focus === 'other' ? { code: focus } : focus && jobTypeName(focus);
  };
  return table(
    'settings',
    ['setting', 'value'],
    [
      ...(Object.keys(settings) as SettingKey[]).map((key) => ({
        id: key,
        cells: { setting: { setting: key }, value: words(key) },
      })),
      ...rounds.map(({ number, name, format }) => ({
        id: `round-${number}`,
        cells: { setting: { round: number, name }, value: { code: format } },
      })),
    ],
  );
}

export function membersTable(
  members: readonly {
    userId: string;
    role: ValueCode;
    status: ValueCode;
    jobIds: string[];
    clientIds: string[];
  }[],
  people: SetupPeople,
  jobs: readonly Job[],
  clients: readonly { id: string; name: string }[],
) {
  const jobTitles = titles(jobs);
  const clientNames = new Map(clients.map((c) => [c.id, c.name]));
  return table(
    'members',
    ['name', 'email', 'role', 'status', 'access'],
    members.map((m) => {
      const grants = [...m.jobIds.map((id) => jobTitles.get(id)), ...m.clientIds.map((id) => clientNames.get(id))];
      return {
        id: m.userId,
        cells: {
          name: people.get(m.userId)?.name ?? null,
          email: people.get(m.userId)?.email ?? null,
          role: { code: m.role },
          status: { code: m.status },
          access: grants.length || null,
        },
        ...(grants.length > 0 && { details: grants.filter(Boolean).join(', ') }),
      };
    }),
  );
}

export function invitationsTable(
  invitations: readonly { email: string; name: string | null; role: ValueCode; expiresAt: Date }[],
) {
  return table(
    'invitations',
    ['name', 'email', 'role', 'expiresAt'],
    invitations.map(({ email, name, role, expiresAt }) => ({
      id: email,
      cells: { name, email, role: { code: role }, expiresAt },
    })),
  );
}

export function jobsTable(jobs: readonly Job[], people: SetupPeople, clients: readonly { id: string; name: string }[]) {
  const clientNames = new Map(clients.map((c) => [c.id, c.name]));
  return table(
    'jobs',
    ['jobTitle', 'stage', 'client', 'owner', 'published'],
    jobs.map((job) => ({
      id: job.id,
      cells: {
        jobTitle: job.title,
        stage: { code: job.stage },
        client: job.clientId ? (clientNames.get(job.clientId) ?? null) : null,
        owner: who(people, job.hiringOwnerUserId),
        published: job.published,
      },
      details: job.description,
    })),
  );
}

export function guidesTable(
  guides: readonly {
    jobId: string;
    version: number;
    status: ValueCode;
    approvedBy: string | null;
    approvedAt: Date | null;
  }[],
  people: SetupPeople,
  jobs: readonly Job[],
) {
  const jobTitles = titles(jobs);
  return table(
    'guides',
    ['jobTitle', 'version', 'status', 'approver', 'approvedAt'],
    guides.map((guide) => ({
      id: `${guide.jobId}-${guide.version}`,
      cells: {
        jobTitle: jobTitles.get(guide.jobId) ?? null,
        version: guide.version,
        status: { code: guide.status },
        approver: who(people, guide.approvedBy),
        approvedAt: guide.approvedAt,
      },
    })),
  );
}

export function integrationsTable(
  settings: Pick<SetupSettings, 'connectorEnabled' | 'teamsTranscripts'>,
  teams: readonly { userId: string; organisation: string | null; connectedAt: Date }[],
  apiKeys: readonly { name: string; createdAt: Date; lastUsedAt: Date | null }[],
  people: SetupPeople,
) {
  return table(
    'integrations',
    ['service', 'on', 'name', 'connectedAt', 'lastUsedAt'],
    [
      { id: 'connector', cells: { service: { code: 'connector' }, on: settings.connectorEnabled } },
      { id: 'transcripts', cells: { service: { code: 'teams_transcripts' }, on: settings.teamsTranscripts } },
      ...teams.map((t) => ({
        id: `teams-${t.userId}`,
        cells: {
          service: { code: 'teams' as const },
          on: true,
          name: [who(people, t.userId), t.organisation].filter(Boolean).join(', '),
          connectedAt: t.connectedAt,
        },
      })),
      ...apiKeys.map((key, index) => ({
        id: `key-${index}`,
        cells: {
          service: { code: 'api_key' as const },
          on: true,
          name: key.name,
          connectedAt: key.createdAt,
          lastUsedAt: key.lastUsedAt,
        },
      })),
    ],
  );
}

export function emailsTable(
  deliveries: readonly { messageId: string; template: ValueCode; status: ValueCode; at: Date; sentAt: Date | null }[],
) {
  return table(
    'emails',
    ['template', 'status', 'queuedAt', 'sentAt', 'messageId'],
    deliveries.map((d) => ({
      id: d.messageId,
      cells: {
        template: { code: d.template },
        status: { code: d.status },
        queuedAt: d.at,
        sentAt: d.sentAt,
        messageId: d.messageId,
      },
    })),
  );
}

export function errorsTable(
  context: { errorReference: string | null; page: string | null; jobId: string | null } | null,
  jobs: readonly Job[],
) {
  const known = context && (context.errorReference || context.page || context.jobId);
  return table(
    'errors',
    ['errorReference', 'page', 'jobTitle'],
    known
      ? [
          {
            id: 'request',
            cells: {
              errorReference: context.errorReference,
              page: context.page,
              jobTitle: context.jobId ? (titles(jobs).get(context.jobId) ?? null) : null,
            },
          },
        ]
      : [],
  );
}
