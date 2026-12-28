import 'server-only';
import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { ForbiddenError } from '@credalent/workspaces';
import { FirstRunStop, McpRefusal, mcpOrigin, mcpSessionTool, noAudit, stopIfPaused } from '@/server/mcp';
import { getOAuth } from '@/server/oauth';
import { getWorkspaces } from '@/server/workspace';
import {
  listWorkspacesInput,
  listWorkspacesOutput,
  listWorkspacesResult,
  switchWorkspaceInput,
  switchWorkspaceOutput,
} from '../domain/tools';

// MCP tools (AIV-P1-229): every export here is one tool, declared with `mcpTool` or `mcpSessionTool` (entry-point
// architecture test). These two read the member's own memberships, keyed on the token's user, never on an id from the
// chat; they open no workspace, so they answer while ChatGPT and Claude are off in the active one (ADR-021 point 2).

/**
 * The member's workspaces with their role in each, whether ChatGPT and Claude are on there, and which one is active;
 * none, with the link to create one, while they belong to no workspace (AIV-P1-245). Where their access is paused it
 * says that instead (AIV-P2-212), as every tool does.
 */
export const listWorkspaces = mcpSessionTool(
  async ({ userId, workspaceId: bound }) => {
    const mine = await getWorkspaces().listMyWorkspaces(userId);
    await stopIfPaused(userId, bound, mine);
    return listWorkspacesResult(
      await getTranslations(defaultLocale, defaultTimeZone),
      mcpOrigin(),
      await getWorkspaces().activeWorkspace(userId),
      mine,
    );
  },
  {
    name: 'list_workspaces',
    input: listWorkspacesInput,
    output: listWorkspacesOutput,
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
    audit: noAudit("The member's own memberships."),
  },
);

/**
 * Makes another of the member's workspaces the active one, as the app's switcher does (AIV-P1-055), for the browser
 * too (ADR-009), audited `via: connector`. It answers "which workspace?" on this grant (AIV-P1-245), the active one
 * included, so later calls on it run without asking. It changes no hiring state, so there is no preview (ADR-021 point
 * 3); one the member is not in is refused and nothing changes.
 */
export const switchWorkspace = mcpSessionTool(
  async ({ userId, grantId, workspaceId: bound }, { workspaceId }) => {
    const mine = await getWorkspaces().listMyWorkspaces(userId);
    await stopIfPaused(userId, bound, mine);
    if (mine.length === 0) throw new FirstRunStop('no_workspace');
    const target = mine.find((w) => w.id === workspaceId);
    if (!target) throw new ForbiddenError();
    // SAFETY: AIV-P1-417, a grant bound to one workspace never moves to another, so nothing switches.
    if (bound && bound !== workspaceId)
      throw new McpRefusal('mcp.workspaceBound', { workspace: mine.find((w) => w.id === bound)?.name ?? '' });
    // Bound first, so a grant another call bound elsewhere meanwhile moves nothing (AIV-P1-417); a retry is harmless.
    if (!(await getOAuth().bindWorkspace(grantId, workspaceId))) throw new ForbiddenError();
    // The module re-checks the membership and keeps the active workspace when it refuses.
    await getWorkspaces().switchWorkspace({ userId }, workspaceId, 'connector');
    const t = await getTranslations(defaultLocale, defaultTimeZone);
    return {
      workspace: { id: target.id, name: target.name },
      summary: t('mcp.workspaces.switched', { workspace: target.name }),
    };
  },
  {
    name: 'switch_workspace',
    input: switchWorkspaceInput,
    output: switchWorkspaceOutput,
    // It changes something, the member's active workspace and this grant's, so a host is told so (AIV-P1-242). It changes
    // no workspace record, so a read-only grant may still answer "which workspace?" with it.
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    audit: noAudit('No candidate data; the switch itself is audited by the workspaces module.'),
  },
);
