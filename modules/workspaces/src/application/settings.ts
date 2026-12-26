import type { Action } from '../domain/permissions.ts';
import {
  parseConnectorChange,
  parseTimeZoneChange,
  parseWorkWeekChange,
  parseSettingsPatch,
  withDefaults,
  type ConnectorChange,
  type TimeZoneChange,
  type WorkWeekChange,
  type SettingsPatch,
  type WorkspaceSettings,
} from '../domain/settings.ts';
import type { WorkspaceContext } from './context.ts';
import type { WorkspaceStore } from './workspaces.ts';

export type SettingsPorts<Tx> = {
  storeFor(tx: Tx): WorkspaceStore;
  authorize(ctx: WorkspaceContext<Tx>, action: Action): Promise<void>;
  now(): Date;
};

/** Workspace settings (AIV-P1-051): read at call time, so a change applies going forward only. */
export function settingsUseCases<Tx>({ storeFor, authorize, now }: SettingsPorts<Tx>) {
  /** One reasoned, audited key (work week, time zone): locks so `before` is true; the caller authorises and validates. */
  async function setOne<K extends 'workWeek' | 'timeZone'>(
    ctx: WorkspaceContext<Tx>,
    key: K,
    value: WorkspaceSettings[K],
    reason: string,
  ): Promise<WorkspaceSettings> {
    const store = storeFor(ctx.tx);
    await store.lockWorkspace(ctx.workspaceId);
    const current = withDefaults(await store.readSettings(ctx.workspaceId));
    if (current[key] === value) return current;
    const next: WorkspaceSettings = { ...current, [key]: value };
    await store.writeSettings(ctx.workspaceId, next, ctx.userId);
    await store.audit(ctx.workspaceId, ctx.userId, {
      action: 'workspace.settings_changed',
      subject: { type: 'workspace', id: ctx.workspaceId },
      before: { [key]: current[key] },
      after: { [key]: value },
      note: reason,
    });
    return next;
  }

  return {
    /** Every member: the stored values over the approved defaults. */
    async getSettings(ctx: WorkspaceContext<Tx>): Promise<WorkspaceSettings> {
      return withDefaults(await storeFor(ctx.tx).readSettings(ctx.workspaceId));
    },

    /** Admins only. Refuses the whole patch on the first bad value; audits each changed key's old and new value, last. */
    async updateSettings(ctx: WorkspaceContext<Tx>, patch: SettingsPatch): Promise<WorkspaceSettings> {
      await authorize(ctx, 'workspace.settings');
      const changes = parseSettingsPatch(patch);
      const store = storeFor(ctx.tx);
      // Serialises concurrent changes, so each audit entry records a true "before".
      await store.lockWorkspace(ctx.workspaceId);
      const current = withDefaults(await store.readSettings(ctx.workspaceId));
      const changed = (Object.keys(changes) as (keyof SettingsPatch)[]).filter(
        (k) => changes[k] !== undefined && changes[k] !== current[k],
      );
      if (changed.length === 0) return current;
      const only = (s: SettingsPatch) =>
        Object.fromEntries(changed.map((k) => [k, s[k]])) as Record<string, number | boolean>;
      const next: WorkspaceSettings = { ...current, ...only(changes) };
      await store.writeSettings(ctx.workspaceId, next, ctx.userId);
      await store.audit(ctx.workspaceId, ctx.userId, {
        action: 'workspace.settings_changed',
        subject: { type: 'workspace', id: ctx.workspaceId },
        before: only(current),
        after: only(next),
      });
      return next;
    },

    /**
     * Admins only (AIV-P1-227, ADR-021 point 2). Turns ChatGPT and Claude on or off; the reason is required. Audits
     * `workspace.connector_enabled` or `workspace.connector_disabled` with the reason, last; no change writes nothing.
     */
    async setConnector(ctx: WorkspaceContext<Tx>, change: ConnectorChange): Promise<WorkspaceSettings> {
      await authorize(ctx, 'workspace.settings');
      const { enabled, reason } = parseConnectorChange(change);
      const store = storeFor(ctx.tx);
      await store.lockWorkspace(ctx.workspaceId);
      const current = withDefaults(await store.readSettings(ctx.workspaceId));
      if (current.connectorEnabled === enabled) return current;
      const next: WorkspaceSettings = { ...current, connectorEnabled: enabled };
      await store.writeSettings(ctx.workspaceId, next, ctx.userId);
      await store.audit(ctx.workspaceId, ctx.userId, {
        action: enabled ? 'workspace.connector_enabled' : 'workspace.connector_disabled',
        subject: { type: 'workspace', id: ctx.workspaceId },
        note: reason,
      });
      return next;
    },

    /**
     * Admins only (AIV-P1-354). Sets the days the Interviews grid shows; the reason is required. Audits
     * `workspace.settings_changed` with the old and new week and the reason as the note, last; no change writes nothing.
     */
    async setWorkWeek(ctx: WorkspaceContext<Tx>, change: WorkWeekChange): Promise<WorkspaceSettings> {
      await authorize(ctx, 'workspace.settings');
      const { workWeek, reason } = parseWorkWeekChange(change);
      return setOne(ctx, 'workWeek', workWeek, reason);
    },

    /**
     * Admins only (AIV-P2-100). Keeps the Microsoft tenant whose admin approved Credalent's app for Teams transcripts, and
     * when. Audits `workspace.teams_transcripts_allowed` with the tenant's opaque id, last; allowed again, it is renewed.
     */
    async allowTeamsTranscripts(ctx: WorkspaceContext<Tx>, tenantId: string): Promise<WorkspaceSettings> {
      await authorize(ctx, 'workspace.settings');
      const store = storeFor(ctx.tx);
      await store.lockWorkspace(ctx.workspaceId);
      const current = withDefaults(await store.readSettings(ctx.workspaceId));
      const teamsTranscripts = { tenantId, allowedAt: now().toISOString() };
      const next: WorkspaceSettings = { ...current, teamsTranscripts };
      await store.writeSettings(ctx.workspaceId, next, ctx.userId);
      await store.audit(ctx.workspaceId, ctx.userId, {
        action: 'workspace.teams_transcripts_allowed',
        subject: { type: 'workspace', id: ctx.workspaceId },
        after: { tenantId },
      });
      return next;
    },

    /** Admins only (AIV-P1-353). Sets the zone every time in the workspace is shown in; same rules as `setWorkWeek`. */
    async setTimeZone(ctx: WorkspaceContext<Tx>, change: TimeZoneChange): Promise<WorkspaceSettings> {
      await authorize(ctx, 'workspace.settings');
      const { timeZone, reason } = parseTimeZoneChange(change);
      return setOne(ctx, 'timeZone', timeZone, reason);
    },
  };
}
