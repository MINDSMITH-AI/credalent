import type { getTranslations } from '@credalent/i18n';
import { JOB_STAGES, type DeskJob, type Job, type Rubric, type RubricState } from '@credalent/jobs';
import type { ListedValue } from '@credalent/observability';
import type { MyWorkspace } from '@credalent/workspaces';
import { z } from 'zod';
import { DESCRIPTION_MAX, TEXT_MAX } from '@/features/job-new/domain/jobNew';
import { noWorkspaceText } from './firstRun';

// The MCP tools' schemas (AIV-P1-226, ADR-021). An output schema strips every field it does not name, so a tool result
// carries only what ADR-021 point 1 allows to leave UAE North. Input schemas are strict: an argument a tool does not
// name, a `workspaceId` above all, is refused, never ignored (AIV-P1-245); the workspace is the member's active one.

type T = Awaited<ReturnType<typeof getTranslations>>;

/** The assistant that holds the grant, as telemetry and the audit name it. */
export type McpClient = ListedValue<'credalent.mcp.client'>;

const HOSTS: Record<string, McpClient> = {
  'chatgpt.com': 'ChatGPT',
  'openai.com': 'ChatGPT',
  'claude.ai': 'Claude',
  'anthropic.com': 'Claude',
};

// shortcut: named from the client id's host (its metadata document, CIMD); a dynamically registered client (AIV-P1-225)
// is "other" until the grant records the host it was issued to.
/** The assistant behind a grant's client id: its host or a subdomain of it, never a name the client sends. */
export function clientOf(clientId: string): McpClient {
  const host = URL.parse(clientId)?.hostname ?? '';
  return Object.entries(HOSTS).find(([name]) => host === name || host.endsWith(`.${name}`))?.[1] ?? 'other';
}

/** "Claude", or "your assistant" for one whose client Credalent cannot name. */
export const clientLabel = (t: T, client: McpClient): string =>
  client === 'other' ? t('mcp.confirm.otherClient') : client;

/** The reason a change its person confirmed in Credalent is audited with (AIV-P1-548). */
export const confirmedInCredalent = (t: T, client: McpClient): string =>
  t('mcp.confirm.auditReason', { client: clientLabel(t, client) });

/**
 * One line: no line breaks, control or invisible characters. What the assistant typed is shown beside Credalent's own
 * words where a person confirms (AIV-P1-548), so it can never add a line of its own there.
 */
export const oneLine = (value: string): string =>
  value
    .replace(/[\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}\u2028\u2029\u2800]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/**
 * Text from a candidate's own files (a display name, a source label) as it may reach a chat: one line, no control
 * characters or markup, bounded. It is data the assistant shows, never an instruction (ADR-021 point 1; the connector's
 * instructions say so). A model that reads the result cannot be stopped from reading words, only from being handed
 * newlines, links and markup to hide them in.
 */
export const untrusted = (value: string, max = 80): string => {
  const clean = oneLine(
    value
      // Markup marks: a heading, bold, a link or an image, a quote or a table.
      .replace(/[<>`[\]{}|\\*#~()]/g, '')
      // Italics: a space, not nothing, so a repository's name stays readable (llm_eval_harness).
      .replace(/_/g, ' '),
  );
  const chars = [...clean];
  return chars.length > max ? `${chars.slice(0, max - 1).join('')}…` : clean;
};

/** A candidate's display name for a chat, or the fallback when there is none or nothing is left of it. */
export const shownName = (name: string | null, fallback: string): string => (name && untrusted(name)) || fallback;

export const whoamiInput = z.strictObject({});
// Role and workspace are null while the member belongs to no workspace (AIV-P1-245).
export const whoamiOutput = z.object({
  name: z.string().nullable(),
  role: z.string().nullable(),
  workspace: z.string().nullable(),
});

// The read tools (AIV-P1-229). `summary` is the text content, what a host that shows text only shows (`mcpTool`); the
// whole object is the structured content.
const summary = z.string();
const joined = (...parts: (string | null)[]) => parts.filter(Boolean).join(' · ');

export const listWorkspacesInput = z.strictObject({});
export const listWorkspacesOutput = z.object({
  workspaces: z.array(
    z.object({ id: z.uuid(), name: z.string(), role: z.string(), on: z.boolean(), active: z.boolean() }),
  ),
  summary,
});

/**
 * The member's workspaces, the active one marked; `role` is the role's word ("Workspace admin"), `on` whether a workspace
 * admin has turned ChatGPT and Claude on there (AIV-P1-227). No active workspace (`null`) marks none; none at all says
 * where to create one (AIV-P1-245).
 */
export function listWorkspacesResult(
  t: T,
  origin: string,
  activeId: string | null,
  mine: readonly Pick<MyWorkspace, 'id' | 'name' | 'role' | 'connectorEnabled'>[],
): z.input<typeof listWorkspacesOutput> {
  const workspaces = mine.map((w) => ({
    id: w.id,
    name: w.name,
    role: t(`members.roles.${w.role}`),
    on: w.connectorEnabled,
    active: w.id === activeId,
  }));
  if (workspaces.length === 0) return { workspaces, summary: noWorkspaceText(t, origin) };
  return {
    workspaces,
    summary: workspaces
      .map((w) =>
        joined(
          w.name,
          w.role,
          t(w.on ? 'mcp.workspaces.on' : 'mcp.workspaces.off'),
          w.active ? t('mcp.workspaces.active') : null,
        ),
      )
      .join('\n'),
  };
}

export const switchWorkspaceInput = z.strictObject({ workspaceId: z.uuid() });
export const switchWorkspaceOutput = z.object({ workspace: z.object({ id: z.uuid(), name: z.string() }), summary });

/** The scoring guide's status: an approved version in force reads "Approved", whatever is open beside it. */
// Not jobs-list's `rubricLabel`: that folds a version sent for approval into "Draft", and the ticket names "Waiting for approval".
export const rubricStatus = ({ approved, latest }: RubricState) =>
  approved ? 'approved' : latest === 'awaiting_approval' || latest === 'returned' ? latest : 'draft';

const jobLink = (origin: string, jobId: string) => `${origin}/app/jobs/${jobId}`;

export const listJobsInput = z.strictObject({ stage: z.enum(JOB_STAGES).optional() });
export const listJobsOutput = z.object({
  jobs: z.array(
    z.object({
      id: z.uuid(),
      title: z.string(),
      client: z.string().nullable(),
      stage: z.string(),
      // The stage's key, what list_jobs's `stage` filter takes.
      stageKey: z.enum(JOB_STAGES),
      rubricStatus: z.string(),
      assessed: z.number().int().nonnegative(),
      link: z.url(),
    }),
  ),
  summary,
});

/** A job as list_jobs reads it; `client` is null for members who may not list clients (`clientName`). */
type ListedJob = Pick<DeskJob, 'id' | 'title' | 'stage' | 'rubric'> & {
  client: string | null;
  assessed: number;
};

export function listJobsResult(t: T, origin: string, listed: readonly ListedJob[]): z.input<typeof listJobsOutput> {
  const jobs = listed.map((job) => ({
    id: job.id,
    title: job.title,
    client: job.client,
    stage: t(`jobsList.stage.${job.stage}`),
    stageKey: job.stage,
    rubricStatus: t(`mcp.rubricStatus.${rubricStatus(job.rubric)}`),
    assessed: job.assessed,
    link: jobLink(origin, job.id),
  }));
  const line = (job: (typeof jobs)[number]) =>
    joined(
      job.title,
      job.client,
      job.stage,
      t('mcp.jobs.assessed', { count: job.assessed }),
      t('mcp.jobs.rubric', { status: job.rubricStatus }),
      job.link,
    );
  return { jobs, summary: jobs.length === 0 ? t('mcp.jobs.empty') : jobs.map(line).join('\n') };
}

// The first write tool (AIV-P1-230). Its job types come from list_job_types; the job's fields have the Add a job form's
// limits (job-new's domain); trimming and every rule the jobs module holds run again when the job is created.
export const listJobTypesInput = z.strictObject({});
export const listJobTypesOutput = z.object({
  jobTypes: z.array(z.object({ id: z.string(), name: z.string(), deprecated: z.boolean() })),
  summary,
});

export const listJobTypesResult = (
  t: T,
  jobTypes: readonly { key: string; label: string; deprecated: boolean }[],
): z.input<typeof listJobTypesOutput> => {
  const listed = jobTypes.map((type) => ({ id: type.key, name: type.label, deprecated: type.deprecated }));
  const named = (type: (typeof listed)[number]) =>
    type.deprecated ? t('jobNew.deprecatedOption', { label: type.name }) : type.name;
  return { jobTypes: listed, summary: listed.map((type) => `${named(type)} (${type.id})`).join('\n') };
};

const someText = (max: number) => z.string().max(max).regex(/\S/);
export const createJobDraftInput = z.strictObject({
  title: someText(TEXT_MAX),
  jobTypeId: z.string().min(1).max(TEXT_MAX),
  description: someText(DESCRIPTION_MAX),
  team: someText(TEXT_MAX).optional(),
  location: someText(TEXT_MAX).optional(),
  clientId: z.uuid().optional(),
});
export const createJobDraftOutput = z.object({
  job: z.object({
    // Present once the job is created.
    id: z.uuid().optional(),
    title: z.string(),
    jobType: z.string(),
    team: z.string().nullable(),
    location: z.string().nullable(),
    client: z.string().nullable(),
    stage: z.string(),
    rubricStatus: z.string(),
  }),
  // The preview's (`mcpWriteTool`); the created job's links.
  confirmationId: z.uuid().optional(),
  link: z.url().optional(),
  rubricLink: z.url().optional(),
  summary,
});

type DraftedJob = {
  title: string;
  jobType: string;
  team: string | null;
  location: string | null;
  client: string | null;
};

/** The job as it will be created (`id` absent) or as created, with its scoring guide still a draft. */
export function createJobDraftResult(
  t: T,
  origin: string,
  job: DraftedJob & { id?: string },
): z.input<typeof createJobDraftOutput> & { summary: string } {
  const stage = t('jobsList.stage.defining_rubric');
  const line = joined(job.title, job.jobType, job.team, job.location, job.client, stage);
  const shown = { ...job, stage, rubricStatus: t('mcp.rubricStatus.draft') };
  if (!job.id)
    return { job: shown, summary: [t('mcp.jobDraft.preview', { job: line }), t('mcp.jobDraft.guide')].join('\n') };
  const link = jobLink(origin, job.id);
  const rubricLink = `${link}/rubric`;
  return {
    job: shown,
    link,
    rubricLink,
    summary: [t('mcp.jobDraft.created', { job: line }), t('mcp.jobDraft.review', { link: rubricLink })].join('\n'),
  };
}

// The CV upload link (AIV-P1-231): the URL carries the opaque token only, never a name, email or the job's title.
export const cvUploadLinkInput = z.strictObject({ jobId: z.uuid() });
export const cvUploadLinkOutput = z.object({ link: z.url(), expiresAt: z.iso.datetime(), summary });

export const cvUploadLinkResult = (
  t: T,
  origin: string,
  title: string,
  token: string,
  expiresAt: Date,
): z.input<typeof cvUploadLinkOutput> => {
  const link = `${origin}/app/upload/${token}`;
  return { link, expiresAt: expiresAt.toISOString(), summary: t('mcp.uploadLink', { title, link }) };
};

export const getJobInput = z.strictObject({ jobId: z.uuid() });
export const getJobOutput = z.object({
  id: z.uuid(),
  title: z.string(),
  team: z.string().nullable(),
  location: z.string().nullable(),
  stage: z.string(),
  rubricStatus: z.string(),
  competencies: z.array(z.object({ name: z.string(), weightPercent: z.number().int(), levelNeeded: z.number().int() })),
  link: z.url(),
  rubricLink: z.url(),
  summary,
});

/** The job and its scoring guide: the approved version's competencies, or the latest version's before one is approved. */
export function getJobResult(
  t: T,
  origin: string,
  job: Pick<Job, 'id' | 'title' | 'team' | 'location' | 'stage'>,
  versions: readonly Pick<Rubric, 'status' | 'competencies'>[],
): z.input<typeof getJobOutput> {
  // `listRubricVersions` gives the newest first.
  const approved = versions.find((v) => v.status === 'approved');
  const status = t(`mcp.rubricStatus.${rubricStatus({ approved: !!approved, latest: versions[0]?.status ?? null })}`);
  const competencies = ((approved ?? versions[0])?.competencies ?? []).map(({ name, weightPercent, levelNeeded }) => ({
    name,
    weightPercent,
    levelNeeded,
  }));
  const link = jobLink(origin, job.id);
  const rubricLink = `${link}/rubric`;
  const stage = t(`jobsList.stage.${job.stage}`);
  return {
    id: job.id,
    title: job.title,
    team: job.team,
    location: job.location,
    stage,
    rubricStatus: status,
    competencies,
    link,
    rubricLink,
    summary: [
      joined(job.title, job.team, job.location, stage, t('mcp.jobs.rubric', { status })),
      ...competencies.map((c) =>
        t('mcp.job.competency', {
          name: c.name,
          weight: c.weightPercent,
          level: t('proficiency.level', { level: c.levelNeeded }),
        }),
      ),
      t('mcp.job.links', { link, guideLink: rubricLink }),
    ].join('\n'),
  };
}
