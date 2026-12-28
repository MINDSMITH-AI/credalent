import 'server-only';
import { auditReasonSchema, type Subject, type Values } from '@credalent/audit';
import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { JobClosedError } from '@credalent/jobs';
import { annotateSpan, LISTED, log, withSpan, type ListedValue } from '@credalent/observability';
import {
  ForbiddenError,
  WorkspacePausedError,
  type Action,
  type JobResource,
  type MyWorkspace,
  type PreparedConfirmation,
  type WorkspaceContext,
} from '@credalent/workspaces';
import type { Scope } from '@credalent/identity';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import type { CallToolResult, ToolAnnotations } from '@modelcontextprotocol/sdk/types.js';
import { z as zod, type z } from 'zod';
import { firstRun, firstRunText, type FirstRun } from '@/features/mcp/domain/firstRun';
import { clientLabel, clientOf, type McpClient } from '@/features/mcp/domain/tools';
import { confirmPath } from '@/features/mcp-confirm/domain/confirmPath';
import type { FeatureLock } from '@/features/shell/domain/featureLock';
import { env } from './env';
import { featureLock } from './features';
import { getOAuth, oauthServer } from './oauth';
import { getAudit } from './operator';
import { windowLimiter } from './rateLimit';
import { getWorkspaces } from './workspace';

// The MCP server's bearer-token workspace guard (AIV-P1-226, ADR-021 point 4): the counterpart of `workspaceAction` for
// ChatGPT and Claude. The token names the user and the grant; the workspace is that user's active one, held
// server-side; every `mcpTool` call is authorised exactly as the app's actions are, in the workspace's scoped
// transaction, once the first run allows it (AIV-P1-245). An `mcpSessionTool` (the member's own workspaces, AIV-P1-229)
// opens none: it is keyed on the token's user only.

type ToolName = ListedValue<'credalent.mcp.tool'>;
/**
 * The token's user and grant, never ids from the chat; `workspaceChosen` once they said which workspace on it; the one
 * workspace the grant is bound to (null until it is) and what it may do (AIV-P1-417).
 */
type Caller = {
  userId: string;
  grantId: string;
  workspaceChosen: boolean;
  workspaceId: string | null;
  scope: Scope;
  client: McpClient;
};
type ToolConfig = {
  description: string;
  inputSchema: z.ZodObject;
  outputSchema: z.ZodObject;
  annotations: ToolAnnotations;
  /** Host-specific descriptor fields, such as ChatGPT's `openai/fileParams` (AIV-P1-232). */
  _meta?: Record<string, unknown>;
};

/** A named choice to write no `connector.tool_called` entry (AIV-P1-547): the reason is in the code, never a bare null. */
export type NoAudit = { readonly noAudit: string };
export const noAudit = (reason: string): NoAudit => ({ noAudit: reason });

/**
 * A prepared change on its confirm page (AIV-P1-548): the preview to confirm, the change made at the click, or a preview
 * that expired, was used or no longer matches what it showed.
 */
export type PersonStep = { client: McpClient } & (
  { status: 'ready' | 'done'; tool: ToolName; summary: string } | { status: 'stale' }
);
/** Shows (`click` false) or applies one prepared change of a person-confirmed tool, in the member's own context. */
type ByPerson = (
  ctx: WorkspaceContext,
  id: string,
  prepared: PreparedConfirmation,
  click: boolean,
) => Promise<PersonStep>;

// A class with a private member, so the endpoint takes only tools built by `mcpTool` or `mcpSessionTool`, never a
// hand-made object.
class Tool {
  readonly name: ToolName;
  readonly config: Omit<ToolConfig, 'description'>;
  /** Why the tool writes no entry of its own (a write tool: none for its preview); null when it is audited. */
  readonly noAudit: string | null;
  /** What the confirm page runs, for a write only a person confirms; null for every other tool (AIV-P1-548). */
  readonly byPerson: ByPerson | null;
  readonly #call: (caller: Caller, args: unknown) => Promise<CallToolResult>;
  constructor(
    name: ToolName,
    config: Omit<ToolConfig, 'description'>,
    call: (caller: Caller, args: unknown) => Promise<CallToolResult>,
    why: string | null,
    byPerson: ByPerson | null = null,
  ) {
    this.name = name;
    this.config = config;
    this.noAudit = why;
    this.byPerson = byPerson;
    this.#call = call;
  }
  call(caller: Caller, args: unknown): Promise<CallToolResult> {
    return this.#call(caller, args);
  }
}

// 60 tool calls a minute per user; windowLimiter's shortcut applies: per replica, so N replicas allow N times as many.
const allowCall = windowLimiter(60, 60_000);

const toolError = (sentence: string): CallToolResult => ({
  content: [{ type: 'text', text: sentence }],
  isError: true,
});

const refusal = async (
  key:
    | 'access.forbidden'
    | 'access.memberPaused'
    | 'mcp.rateLimited'
    | 'mcp.failed'
    | 'mcp.connectorOff'
    | 'mcp.readOnly'
    | 'mcp.firstRun.paused'
    | 'mcp.confirm.unconfirmed'
    | McpRefusal['key'],
  values?: Record<string, string>,
): Promise<CallToolResult> =>
  // The keys' own placeholders, from `McpRefusal`'s values: the translator's types cannot follow a key union here.
  toolError((await getTranslations(defaultLocale, defaultTimeZone))(key, values as never));

/** The public origin links in the chat start with; the endpoint answers 404 without one (`mcpEndpoint`). */
export const mcpOrigin = () => oauthServer()?.issuer ?? '';

/** The Credalent page where the member confirms a prepared change: an opaque id only, never who or what (AIV-P1-548). */
const confirmLink = (id: string) => `${mcpOrigin()}${confirmPath(id)}`;

/**
 * Thrown before a workspace tool runs when the first run stops it (AIV-P1-245): no workspace, several and none chosen on
 * this grant, or one not open. Carries the member's own memberships only, for the sentence.
 */
export class FirstRunStop extends Error {
  readonly why: Exclude<FirstRun, 'run'>;
  readonly activeId: string | null;
  readonly mine: readonly MyWorkspace[];
  constructor(why: Exclude<FirstRun, 'run'>, activeId: string | null = null, mine: readonly MyWorkspace[] = []) {
    super(why);
    this.why = why;
    this.activeId = activeId;
    this.mine = mine;
  }
}

// ADR-021 point 2: while a workspace admin has not turned ChatGPT and Claude on, every workspace tool refuses. The
// session tools (`whoami`, `list_workspaces`, `switch_workspace`) open no workspace, so they never meet the check: they
// answer only about the member's own memberships, so the member can see where it is on and move there. A member who is
// paused where the call would run is told so first (`stopIfPaused`).

/** The member's own access to the workspace is paused (AIV-P2-212); carries its name only. */
class AccessPaused extends Error {
  readonly workspace: string;
  constructor(workspace: string) {
    super('access paused');
    this.workspace = workspace;
  }
}

/**
 * Stops a call whose member is paused where it would run: in the grant's own workspace (`bound`), or in the only ones
 * they have. Otherwise they would be told that they have no workspace. `mine`: their active memberships.
 */
export async function stopIfPaused(userId: string, bound: string | null, mine: readonly MyWorkspace[]): Promise<void> {
  if (bound ? mine.some((w) => w.id === bound) : mine.length > 0) return;
  const paused = await getWorkspaces().listMyPausedWorkspaces(userId);
  const held = paused.find((w) => w.id === bound) ?? (mine.length === 0 ? paused[0] : undefined);
  if (held) throw new AccessPaused(held.name);
}

/** Thrown inside the workspace's transaction when the connector is off there; carries the workspace's name only. */
class ConnectorOff extends Error {
  readonly workspace: string;
  constructor(workspace: string) {
    super('connector off');
    this.workspace = workspace;
  }
}

/** The workspace's plan has no connector (AIV-P5-070). */
class FeatureLocked extends Error {
  readonly lock: FeatureLock;
  constructor(lock: FeatureLock) {
    super('feature locked');
    this.lock = lock;
  }
}

/** A write tool's confirm call whose preview is not this member's, for this tool and input, unused and unexpired. */
class Unconfirmed extends Error {}

/**
 * Input a tool refuses, or a state that stops it, for a fixed sentence that says what to change (AIV-P1-230): never the
 * input's value. `values` fill the sentence: a candidate's display name, a time or a link into Credalent, never contact
 * details (ADR-021 point 1). Thrown inside the workspace's transaction, it rolls back everything the call wrote.
 */
export class McpRefusal extends Error {
  readonly key: Extract<Parameters<Awaited<ReturnType<typeof getTranslations>>>[0], `mcp.${string}`>;
  readonly values: Record<string, string> | undefined;
  constructor(key: McpRefusal['key'], values?: Record<string, string>) {
    super(key);
    this.key = key;
    this.values = values;
  }
}

/**
 * A write's reason as the recruiter typed it, trimmed (AIV-P1-547): refused with `required` when blank, and when it holds
 * a contact detail, as every audited reason is (`auditReasonSchema`, AGENTS.md 1.2).
 */
export function typedReason(typed: string, required: McpRefusal['key']): string {
  const parsed = auditReasonSchema.safeParse(typed);
  if (parsed.success) return parsed.data;
  throw new McpRefusal(typed.trim() ? 'mcp.reasonContact' : required);
}

/**
 * One tool call: rate limit, input, `run`, and the result as structured content plus text, its `summary` when it has
 * one (what a host that shows text only shows), else the JSON. Refusals are fixed sentences, never record detail.
 */
function toolCall<I extends z.ZodObject>(
  name: ToolName,
  input: I,
  run: (caller: Caller, input: z.output<I>) => Promise<Record<string, unknown>>,
): (caller: Caller, args: unknown) => Promise<CallToolResult> {
  // Tool name, client, outcome and the workspace id only on the span (its duration is the latency); never the arguments
  // or the result (AGENTS.md 1.2).
  return (caller, args) =>
    withSpan(`mcp tool ${name}`, async () => {
      let outcome: ListedValue<'credalent.mcp.outcome'> = 'error';
      annotateSpan({ 'credalent.mcp.tool': name, 'credalent.mcp.client': caller.client });
      try {
        if (!allowCall(caller.userId, Date.now())) {
          outcome = 'rate_limited';
          return await refusal('mcp.rateLimited');
        }
        // The SDK has parsed `args` with this schema already (invalid input never reaches here, so it is neither counted
        // nor traced); parsed again so the handler gets typed input. Input schemas therefore carry no transforms.
        const result = await run(caller, input.parse(args));
        outcome = 'ok';
        const text = typeof result.summary === 'string' ? result.summary : JSON.stringify(result);
        return { content: [{ type: 'text', text }], structuredContent: result };
      } catch (error) {
        if (error instanceof FirstRunStop) {
          outcome = error.why;
          const t = await getTranslations(defaultLocale, defaultTimeZone);
          return toolError(firstRunText(t, mcpOrigin(), error.why, error.activeId, error.mine));
        }
        if (error instanceof AccessPaused) {
          outcome = 'forbidden';
          return await refusal('access.memberPaused', { workspace: error.workspace });
        }
        // A suspended workspace refuses reads too; `authorize` refuses its writes (AIV-P2-037).
        if (error instanceof WorkspacePausedError) {
          outcome = 'paused';
          return await refusal('mcp.firstRun.paused');
        }
        // A closed job takes nothing new (AIV-P1-478): say so, not that access is refused.
        if (error instanceof JobClosedError) {
          outcome = 'forbidden';
          return await refusal('mcp.jobClosed');
        }
        if (error instanceof Unconfirmed) {
          outcome = 'unconfirmed';
          return await refusal('mcp.confirm.unconfirmed');
        }
        if (error instanceof McpRefusal) {
          outcome = 'invalid';
          return await refusal(error.key, error.values);
        }
        if (error instanceof ConnectorOff) {
          outcome = 'connector_off';
          return await refusal('mcp.connectorOff', { workspace: error.workspace });
        }
        if (error instanceof FeatureLocked) {
          outcome = 'forbidden';
          // MCP answers in the protocol, not by HTTP status: the refusal's body, the key only.
          return await refusal('mcp.featureLocked', { code: error.lock.error, feature: error.lock.feature });
        }
        if (error instanceof ForbiddenError) {
          outcome = 'forbidden';
          return await refusal('access.forbidden');
        }
        // The SDK would send the error's message to the chat, and a stack starts with it: the type alone is logged, and
        // the chat gets a fixed sentence.
        log.error({ area: 'mcp', 'error.type': error instanceof Error ? error.name : 'unknown' }, 'mcp tool failed');
        return await refusal('mcp.failed');
      } finally {
        annotateSpan({ 'credalent.mcp.outcome': outcome });
      }
    });
}

/**
 * Declares an MCP tool with its policy, as `workspaceAction` declares a server action: validate the input, stop on the
 * first run (AIV-P1-245: no workspace, several and none chosen on this grant, or one not open), open the caller's
 * active workspace, refuse when ChatGPT and Claude are off there (AIV-P1-227), `authorize(action, resource)`,
 * run `handler`, and return only what `output` names. A refusal is the tool error "You do not have access to this. Ask your workspace admin." with no record detail. For a
 * job-scoped tool `resource` loads the job of the stored record through `ctx.tx`, never from the input. A tool answers
 * within 10 s (Claude's limit): longer work is started and returns its status.
 */
// ADR-021 point 5: a tool that returns candidate data names what it returned in `audit`, and the call is audited
// `connector.tool_called` with the tool, the client and those opaque ids, as the last statement before commit
// (AIV-P1-233). A write tool records the client and the tool on its own change's entry instead (`job.created`, AIV-P1-230),
// or, when that change is made later, on a `connector.tool_called` entry of its own (`add_cvs_from_chat`, AIV-P1-232).
export function mcpTool<I extends z.ZodObject, O extends z.ZodObject>(
  action: Action,
  handler: (ctx: WorkspaceContext, input: z.output<I>, client: McpClient) => Promise<z.input<O>>,
  options: {
    name: ToolName;
    input: I;
    output: O;
    annotations: ToolAnnotations;
    meta?: Record<string, unknown>;
    resource?: (ctx: WorkspaceContext, input: z.output<I>) => Promise<JobResource>;
    /**
     * What a result with candidate data is about: opaque ids and counts only, never a name or a score (AGENTS.md 1.2).
     * Required, so a new tool cannot ship unaudited by leaving it out: `noAudit(why)` for one that returns no candidate
     * data and mints no credential (a job's own fields, a count).
     */
    audit: ((input: z.output<I>, result: z.output<O>) => { subject: Subject; after?: Values }) | NoAudit;
  },
): Tool {
  const { name, input, output, annotations, meta, resource, audit } = options;
  const call = toolCall(
    name,
    input,
    async ({ userId, grantId, workspaceChosen, workspaceId: bound, scope, client }, parsed) => {
      // SAFETY: AIV-P1-417, a read-only grant never runs a tool that changes state (see "A read-only grant refuses a write
      // tool" in mcp.test.ts).
      if (scope !== 'write' && annotations.readOnlyHint !== true) throw new McpRefusal('mcp.readOnly');
      // SAFETY: AIV-P1-417, the grant's own workspace once bound, whatever the member's active one; never one from the
      // input (input schemas are strict, AIV-P1-245). See "A grant is bound to one workspace" in mcp.test.ts.
      const workspaceId = bound ?? (await getWorkspaces().activeWorkspace(userId));
      // shortcut: lists every membership on every call (one short transaction each), for the count and the active one's
      // status; read the status from `ctx.status` and list only while not chosen if members come to hold many workspaces.
      const mine = await getWorkspaces().listMyWorkspaces(userId);
      await stopIfPaused(userId, bound, mine);
      // SAFETY: see "Scenario: A user with no workspace is sent to create one" and "Several workspaces are asked about
      // once per grant" in mcp.test.ts (AIV-P1-245).
      const why = firstRun(workspaceId, mine, bound !== null || workspaceChosen);
      // `run` always has an active workspace (firstRun); `!workspaceId` only narrows the type.
      if (why !== 'run' || !workspaceId)
        throw new FirstRunStop(why === 'run' ? 'no_workspace' : why, workspaceId, mine);
      // A grant approved before its person had a workspace is bound by its first run (AIV-P1-417).
      // False when another call bound it to another workspace first: then this one runs nowhere.
      if (!bound && !(await getOAuth().bindWorkspace(grantId, workspaceId))) throw new ForbiddenError();
      annotateSpan({ 'workspace.id': workspaceId });
      // A connector's token proves no second factor, so admin-only actions are refused here (AIV-P1-396).
      return getWorkspaces().withWorkspace({ userId, secondFactor: false }, workspaceId, async (ctx) => {
        // SAFETY: see "Scenario: A new workspace starts with the connector off" in mcp.test.ts (AIV-P1-227).
        if (!(await getWorkspaces().getSettings(ctx)).connectorEnabled)
          throw new ConnectorOff((await getWorkspaces().getWorkspace(ctx))?.name ?? '');
        await getWorkspaces().authorize(ctx, action, await resource?.(ctx, parsed));
        // AIV-P5-070 (ADR-023 point 13): the connector's own key, never `api.access`; added to the authorisation above,
        // never in its place. The session tools open no workspace, so a member can still switch away.
        const lock = await featureLock(ctx, 'api.connector');
        if (lock) throw new FeatureLocked(lock);
        const result = output.parse(await handler(ctx, parsed, client));
        if (typeof audit === 'function') {
          const { subject, after } = audit(parsed, result);
          // SAFETY: see "The call is audited, last" in mcp.test.ts: a failed entry fails the call, which returns nothing.
          await getAudit().record(
            { tx: ctx.tx, workspaceId: ctx.workspaceId, actor: { type: 'user', id: ctx.userId } },
            { action: 'connector.tool_called', subject, after: { ...after, tool: name, client } },
          );
        }
        return result;
      });
    },
  );
  return new Tool(
    name,
    { inputSchema: input, outputSchema: output, annotations, ...(meta && { _meta: meta }) },
    call,
    typeof audit === 'function' ? null : audit.noAudit,
  );
}

/**
 * Declares a write tool (AIV-P1-230, ADR-021 point 3): `mcpTool`'s policy, then preview-then-confirm. Called without
 * `confirmationId`, `preview` validates and changes nothing; the result adds a confirmationId recorded for this member,
 * tool and input, valid 10 minutes, and says who confirms. `output` names `confirmationId` (optional) for that result.
 * Any other id, or other input, is refused with "This preview has expired or changed. Ask me to prepare it again." and
 * nothing changes. `confirmedBy` says who confirms a matching one:
 * - `model`: a second call with the same input and the id; `apply` makes the change once, the id used in its
 *   transaction. Only for a change to Credalent's own records; the host's own prompt is an extra, not the control.
 * - `person` (AIV-P1-548, ADR-021 point 3c): anything that contacts or moves a candidate. The preview links to
 *   Credalent's confirm page and the validated input is stored for it; the member's click there, on their session,
 *   which no assistant holds, runs `apply` (`personStep`). The second call never applies and never uses the id up.
 */
export function mcpWriteTool<I extends z.ZodObject, O extends z.ZodObject>(
  action: Action,
  steps: {
    preview: (
      ctx: WorkspaceContext,
      input: z.output<I>,
      client: McpClient,
    ) => Promise<z.input<O> & { summary: string }>;
    apply: (ctx: WorkspaceContext, input: z.output<I>, client: McpClient) => Promise<z.input<O> & { summary: string }>;
  },
  options: {
    name: ToolName;
    input: I;
    output: O;
    annotations: ToolAnnotations;
    meta?: Record<string, unknown>;
    /**
     * What the confirmation is bound to, when not the whole input: the parts a host keeps the same between calls, and
     * the stored state the preview showed (an interview's time, a clash), read again on the confirm, so a change in
     * Credalent meanwhile makes the confirm "expired or changed" and nothing happens (AIV-P1-236, AIV-P1-248).
     */
    confirms?: (input: z.output<I>, ctx: WorkspaceContext) => unknown;
    /** Who confirms: required, so a new write tool cannot leave a candidate's change to the model by omission. */
    confirmedBy: 'model' | 'person';
    /** As `mcpTool`'s: the stored record's job, for a job-scoped write (AIV-P1-232). */
    resource?: (ctx: WorkspaceContext, input: z.output<I>) => Promise<JobResource>;
    /**
     * What the preview's audit entry is about, opaque ids only: the candidate and, in `after`, the job, so the job's trail
     * finds it and "who saw which candidate, from which assistant" can be answered. `noAudit(why)` only for a preview
     * that returns nothing but what the person typed (AIV-P1-547).
     */
    previewAudit:
      ((ctx: WorkspaceContext, input: z.output<I>) => Promise<{ subject: Subject; after?: Values }>) | NoAudit;
  },
): Tool {
  const { confirms = (parsed: z.output<I>) => parsed, previewAudit, confirmedBy, resource, ...rest } = options;
  const input = options.input.extend({ confirmationId: zod.uuid().optional() });
  const write = mcpTool(
    action,
    async (ctx, args, client) => {
      // The generic `extend` loses the field's type; the schema above makes it an optional uuid.
      const { confirmationId, ...fields } = args as { confirmationId?: string };
      const parsed = fields as z.output<I>;
      if (!confirmationId) {
        const shown = await steps.preview(ctx, parsed, client);
        const t = await getTranslations(defaultLocale, defaultTimeZone);
        const prepared = await getWorkspaces().prepareConfirmation(
          ctx,
          options.name,
          await confirms(parsed, ctx),
          confirmedBy === 'person' ? { client, fields } : undefined,
        );
        // A preview returns the candidate's name to the chat, so it is audited too (ADR-021 point 5): the tool, the
        // client and what it is about, as the last statement before commit. A failed entry fails the call.
        // SAFETY: see "a preview whose entry cannot be written fails" in features/mcp/services/uploads.test.ts.
        if (typeof previewAudit === 'function') {
          const about = await previewAudit(ctx, parsed);
          await getAudit().record(
            { tx: ctx.tx, workspaceId: ctx.workspaceId, actor: { type: 'user', id: ctx.userId } },
            {
              action: 'connector.tool_called',
              subject: about.subject,
              note: t('mcp.confirm.auditPreview', { client: clientLabel(t, client) }),
              after: { tool: options.name, client, phase: 'preview', ...about.after },
            },
          );
        }
        const line =
          confirmedBy === 'person'
            ? t('mcp.confirm.inCredalent', { link: confirmLink(prepared) })
            : t('mcp.confirm.nothingChanges');
        return { ...shown, summary: `${shown.summary}\n${line}`, confirmationId: prepared };
      }
      // SAFETY: AIV-P1-548, the model never applies a change that contacts or moves a candidate, and leaves the
      // confirmation unused for the person: see "The assistant alone cannot confirm" in features/mcp/services tests.
      if (confirmedBy === 'person') {
        const own = await getWorkspaces().readConfirmation(ctx, confirmationId);
        if (!own?.open || own.tool !== options.name || !own.matches(await confirms(parsed, ctx)))
          throw new Unconfirmed();
        throw new McpRefusal('mcp.confirm.onlyYou', { link: confirmLink(confirmationId) });
      }
      // SAFETY: see "A confirmation that does not match changes nothing" in features/mcp/services/createJobDraft.test.ts.
      if (!(await getWorkspaces().useConfirmation(ctx, confirmationId, options.name, await confirms(parsed, ctx))))
        throw new Unconfirmed();
      return steps.apply(ctx, parsed, client);
    },
    // The stored job is read from the tool's own fields; `confirmationId` plays no part in it.
    {
      ...rest,
      input,
      // Replaced below by the preview's choice.
      audit: noAudit('A write tool: see previewAudit.'),
      ...(resource && { resource: (ctx, args) => resource(ctx, args as z.output<I>) }),
    },
  );
  const byPerson: ByPerson = async (ctx, id, prepared, click) => {
    const client = zod.enum(LISTED['credalent.mcp.client']).parse(prepared.client);
    const stale = { status: 'stale', client } as const;
    if (!prepared.open) return stale;
    const parsed = options.input.parse(prepared.fields) as z.output<I>;
    // SAFETY: the member's role and the stored record's job as they are now, not as they were at the preview.
    await getWorkspaces().authorize(ctx, action, await resource?.(ctx, parsed));
    // As for a tool call: an admin who turned ChatGPT and Claude off, or a plan without them, stops what they prepared.
    if (!(await getWorkspaces().getSettings(ctx)).connectorEnabled || (await featureLock(ctx, 'api.connector')))
      return stale;
    const bound = await confirms(parsed, ctx);
    if (!prepared.matches(bound)) return stale;
    if (!click)
      return {
        status: 'ready',
        client,
        tool: options.name,
        summary: (await steps.preview(ctx, parsed, client)).summary,
      };
    // SAFETY: used in the change's transaction, so of two clicks one applies and a change that fails leaves it unused.
    if (!(await getWorkspaces().useConfirmation(ctx, id, options.name, bound))) return stale;
    return { status: 'done', client, tool: options.name, summary: (await steps.apply(ctx, parsed, client)).summary };
  };
  // The tool's own audit choice is the preview's.
  return new Tool(
    write.name,
    write.config,
    (caller, args) => write.call(caller, args),
    typeof previewAudit === 'function' ? null : previewAudit.noAudit,
    confirmedBy === 'person' ? byPerson : null,
  );
}

/**
 * The confirm page's one entry to a prepared change (AIV-P1-548), in the signed-in member's active workspace: shows it, or
 * with `click` applies it once. Null when the member has no such confirmation there, whoever else's it is. Throws
 * `ForbiddenError` when they may no longer make the change and `McpRefusal` when the tool refuses it.
 */
// shortcut: looked up in the active workspace only, as the CV upload link is (AIV-P1-231): a member whose grant is bound to
// another of their workspaces switches there first; look through their memberships if recruiters meet this.
export async function personStep(
  tools: readonly Tool[],
  ctx: WorkspaceContext,
  id: string,
  click: boolean,
): Promise<PersonStep | null> {
  const prepared = await getWorkspaces().readConfirmation(ctx, id);
  const byPerson = prepared && tools.find((tool) => tool.name === prepared.tool)?.byPerson;
  return byPerson ? byPerson(ctx, id, prepared, click) : null;
}

/**
 * Declares an MCP tool about the member's own memberships, which opens no workspace (as the app's workspace switcher,
 * a `sessionEntry`): `handler` gets the token's user and grant only, never ids from the chat, and reads through a
 * contract keyed on the user that re-checks membership. The first run does not stop it: it is how the member sees and
 * answers it. No workspace transaction is held while it opens its own, and no workspace's
 * connector switch applies (ADR-021 point 2). Input, rate limit, tracing and refusals are `mcpTool`'s.
 */
export function mcpSessionTool<I extends z.ZodObject, O extends z.ZodObject>(
  handler: (caller: Pick<Caller, 'userId' | 'grantId' | 'workspaceId'>, input: z.output<I>) => Promise<z.input<O>>,
  // Only these: a session tool skips the connector switch and `authorize`, so a new one needs a deliberate change here.
  options: {
    name: Extract<ToolName, 'whoami' | 'list_workspaces' | 'switch_workspace'>;
    input: I;
    output: O;
    annotations: ToolAnnotations;
    audit: NoAudit;
  },
): Tool {
  const { name, input, output, annotations, audit } = options;
  const call = toolCall(name, input, async (caller, parsed) => output.parse(await handler(caller, parsed)));
  return new Tool(name, { inputSchema: input, outputSchema: output, annotations }, call, audit.noAudit);
}

/** The MCP Apps resource type (SEP-1865): an HTML document a host renders in a sandboxed frame. */
const MCP_APP = 'text/html;profile=mcp-app';

/**
 * A widget's `ui://` resource (AIV-P1-238): one self-contained document, the same for every caller, holding no data
 * and no token; the host feeds it the linked tool's structured content. Read behind the same bearer-token guard.
 */
type UiResource = { name: string; uri: string; html: string };

/**
 * The MCP endpoint over Streamable HTTP, stateless (any replica answers): a missing, expired, revoked or other-audience
 * bearer token is 401 with the resource's metadata URL (RFC 9728), which starts the host's OAuth flow.
 */
export function mcpEndpoint(
  tools: readonly Tool[],
  widgets: readonly UiResource[] = [],
): (request: Request) => Promise<Response> {
  return async (request) => {
    const server = oauthServer();
    if (!server) return Response.json({ error: 'not_found' }, { status: 404 });
    const token = /^Bearer ([\w.~+/-]+=*)$/i.exec(request.headers.get('authorization') ?? '')?.[1];
    // SAFETY: the token must have been issued for this resource (its audience); findAccessToken refuses any other.
    const grant = token ? await getOAuth().findAccessToken(token, server.resource) : null;
    if (!grant) {
      const metadata = `resource_metadata="${server.issuer}/.well-known/oauth-protected-resource/api/mcp"`;
      // RFC 6750 3.1: a presented token that is refused says so, so the client signs in again rather than retrying it.
      const challenge = token ? `Bearer error="invalid_token", ${metadata}` : `Bearer ${metadata}`;
      return new Response(null, {
        status: 401,
        headers: { 'WWW-Authenticate': challenge, 'Cache-Control': 'no-store' },
      });
    }
    const caller: Caller = {
      userId: grant.userId,
      grantId: grant.grantId,
      workspaceChosen: grant.workspaceChosen,
      workspaceId: grant.workspaceId,
      scope: grant.scope,
      client: clientOf(grant.clientId),
    };
    const t = await getTranslations(defaultLocale, defaultTimeZone);
    // So hosts show the connector's name and icon before a directory listing exists (AIV-P1-242). Without tool titles
    // and these instructions, hosts show tool ids (`list_jobs`) and fill gaps with invented examples (AIV-P1-262).
    const mcp = new McpServer(
      {
        name: 'credalent',
        title: 'Credalent',
        version: env().COMMIT_SHA,
        websiteUrl: server.issuer,
        icons: [{ src: `${server.issuer}/brand/credalent-mark.png`, mimeType: 'image/png', sizes: ['512x512'] }],
      },
      { instructions: t('mcp.instructions') },
    );
    for (const tool of tools)
      mcp.registerTool(
        tool.name,
        { ...tool.config, title: t(`mcp.titles.${tool.name}`), description: t(`mcp.tools.${tool.name}`) },
        (args) => tool.call(caller, args),
      );
    for (const { name, uri, html } of widgets)
      mcp.registerResource(name, uri, { mimeType: MCP_APP }, async () => ({
        // The frame loads and calls nothing of its own: the host reads the empty lists as "no network" instead of its own
        // default (SEP-1865 `_meta.ui.csp`); the document's own policy (build.ts) says the same.
        // SAFETY: see "A widget resource declares no network" in mcp.test.ts.
        contents: [
          {
            uri,
            mimeType: MCP_APP,
            text: html,
            _meta: { ui: { prefersBorder: true, csp: { connectDomains: [], resourceDomains: [] } } },
          },
        ],
      }));
    const transport = new WebStandardStreamableHTTPServerTransport({ enableJsonResponse: true });
    await mcp.connect(transport);
    return transport.handleRequest(request);
  };
}
