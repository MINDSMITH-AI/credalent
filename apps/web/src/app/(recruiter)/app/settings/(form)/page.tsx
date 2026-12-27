// Workspace settings (AIV-P1-108, AIV-P1-516), ported from R-Settings (docs/01-design/artboards/R-Settings.dc.html).
// Six areas as Accordion rows, closed until opened; a link to a section (#members, the old /app/settings/members) opens
// the area that holds it. Deviations:
// - the people area reads "People and jobs", where the artboard says "People and roles" (the copy lint keeps "role"
//   for members);
// - a hiring owner or interviewer opening /app/settings gets the not-found page (404), as every screen they may not open
//   does (`requireScreen`), not a 403;
// - People and jobs shows the member count (members and open invitations) for an admin, the only role that lists them;
// - "Interviews" (AIV-P2-100: Teams transcripts) follows Hiring defaults, as the artboard draws no such group;
// - Workspace holds Hiring defaults, the work week and the time zone: the artboard's "Workspace name" lives in Branding,
//   and "Default location" is not held (each job has its own location);
// - Branding: "Candidate page address" and "Custom domain" are not built (BrandingSection's own list); its four accents
//   are the artboard's, drawn by BrandingSection with the preview and the logo upload;
// - People and jobs keeps the members table, "What each role can do", the invitation and sign-in timings, and Clients
//   (agencies only, AIV-P1-056); the artboard's two example members and "Invite people" are the real table and
//   "Invite member"; only an admin lists members (`member.invite`), so anyone else sees the role guide and timings;
// - Agents and MCP shows the artboard's sentence and the ChatGPT and Claude switch (AIV-P1-227); the artboard's MCP
//   address and tool chips are not drawn, as no tool list is held on this page;
// - Data and privacy shows where data is hosted (UAE North); "Keep candidate data for" is not built, so it is not drawn;
// - Plan and billing has nothing built (AIV-P5-013): the area says "Not yet available" and "See plans" is not drawn;
// - each section inside an area keeps its own heading and its one primary button, as they are separate forms;
// - the Agent strip's suggestion opens "Invite member" and is drawn only for an admin who may invite; no MCP tool name
//   is drawn until the tool it names is confirmed;
// - anyone but an admin reads every area, with "Only an admin can change these settings" under the intro and no save
//   buttons; Clients stays editable for recruiters, whom the workspaces module lets manage clients.
import Link from 'next/link';
import { featureState } from '@/server/features';
import { personLabel } from '@credalent/identity';
import { defaultLocale, defaultTimeZone, formatDate, getTranslations } from '@credalent/i18n';
import { ForbiddenError, type Action, type WorkspaceContext } from '@credalent/workspaces';
import { notFound } from 'next/navigation';
import { openJobsByClient } from '@/features/clients/domain/clients.ts';
import { loadHandOver } from '@/features/members/services/loadHandOver.ts';
import { loadMembers } from '@/features/members/services/loadMembers.ts';
import { SettingsAreas, type SettingsArea } from '@/features/settings/components/SettingsAreas.tsx';
import { Chip, Note, PageLayout } from '@credalent/ui';
import { Building2, Check, CreditCard, Palette, Plug, ShieldCheck, Users } from 'lucide-react';
import type { ApiKeyRow } from '@/features/settings/domain/apiKeys.ts';
import { allowOutcomeOf } from '@/features/teams-connection/domain/teams.ts';
import { getTeams } from '@/server/teams';
import { requireScreen } from '@/features/shell/services/request.ts';
import { getApiKeys } from '@/server/apiKeys';
import { getIdentity } from '@/server/auth';
import { getJobs } from '@/server/jobs';
import { outboundOn } from '@/server/notifications';
import { getWorkspaces, inActiveWorkspace, workspaceTimeZone } from '@/server/workspace';
import { screenMetadata } from '../../Placeholder.tsx';
import { BrandingClient } from './BrandingClient.tsx';
import { ClientsClient } from './ClientsClient.tsx';
import { IntegrationsClient } from './IntegrationsClient.tsx';
import { InterviewsClient } from './InterviewsClient.tsx';
import { MembersClient } from './MembersClient.tsx';
import { HiringDefaultsClient } from './SettingsClient.tsx';

export const generateMetadata = screenMetadata('settings');

/** The module's own rule for an action, so the page cannot drift from it. */
const allows = (ctx: WorkspaceContext, action: Action) =>
  getWorkspaces()
    .authorize(ctx, action)
    .then(
      () => true,
      (error: unknown) => {
        if (error instanceof ForbiddenError) return false;
        throw error;
      },
    );

const loadApiKeys = async (ctx: WorkspaceContext): Promise<ApiKeyRow[]> => {
  const keys = await getApiKeys().list(ctx.workspaceId, ctx);
  const people = await getIdentity().getUsers(
    keys.map((key) => key.createdBy),
    ctx,
  );
  const zone = await workspaceTimeZone(ctx);
  const day = (at: Date) => formatDate(at, defaultLocale, zone);
  return keys.map((key) => {
    const creator = people.get(key.createdBy);
    return {
      id: key.id,
      name: key.name,
      createdBy: creator ? personLabel(creator) : null,
      createdOn: day(key.createdAt),
      lastUsedOn: key.lastUsedAt && day(key.lastUsedAt),
    };
  });
};

// Every member who can open the screen reads; only an admin saves, and each server action re-checks (AIV-P1-052).
export default async function SettingsPage({ searchParams }: PageProps<'/app/settings'>) {
  await requireScreen('settings');
  const allowOutcome = allowOutcomeOf((await searchParams).transcripts);
  const result = await inActiveWorkspace(async (ctx) => {
    const workspaces = getWorkspaces();
    const workspace = await workspaces.getWorkspace(ctx);
    // AIV-P1-056: only an agency has clients; `listClients` authorises client.manage (admins and recruiters).
    const clients =
      workspace?.type === 'agency' && (await allows(ctx, 'client.manage')) ? await workspaces.listClients(ctx) : null;
    const open = clients && openJobsByClient(await getJobs().listJobs(ctx));
    return {
      name: workspace?.name ?? '',
      type: workspace?.type ?? 'in_house',
      settings: await workspaces.getSettings(ctx),
      branding: await workspaces.getBranding(ctx),
      canEdit: await allows(ctx, 'workspace.settings'),
      // AIV-P2-171: names and dates of the workspace's API keys, never a key.
      // AIV-P5-070: what the plan leaves locked here; each action refuses it too.
      brandLock: (await featureState(ctx, 'brand.workspace')).lock,
      connectorLock: (await featureState(ctx, 'api.connector')).lock,
      apiLock: (await featureState(ctx, 'api.access')).lock,
      seats: (await allows(ctx, 'member.invite')) ? await featureState(ctx, 'core.members') : null,
      apiKeys: (await allows(ctx, 'api_key.view')) ? await loadApiKeys(ctx) : null,
      // AIV-P1-003: only an admin lists and manages members.
      members: (await allows(ctx, 'member.invite')) ? await loadMembers(ctx) : null,
      // AIV-P2-206: the owner and admins see who the owner is, and the one hand-over step that is theirs.
      handOver: (await allows(ctx, 'member.invite')) ? await loadHandOver(ctx) : null,
      clients: clients?.map((c) => ({
        id: c.id,
        name: c.name,
        openJobs: open?.get(c.id) ?? 0,
        archived: !!c.archivedAt,
      })),
    };
  });
  if (!result) notFound();
  const {
    name,
    type,
    settings,
    branding,
    canEdit,
    members,
    handOver,
    clients,
    apiKeys,
    brandLock,
    connectorLock,
    apiLock,
    seats,
  } = result.value;
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  const tArea = (id: string) => t(`settings.areas.${id}.title` as 'settings.areas.workspace.title');
  const icon = 'size-5';
  const areas: SettingsArea[] = [
    {
      id: 'workspace',
      sections: ['workspace', 'defaults', 'interviews'],
      icon: <Building2 aria-hidden="true" className={icon} />,
      meta: t('settings.areas.workspace.meta', { name, type: t(`settings.areas.workspace.type.${type}`) }),
      children: (
        <>
          <HiringDefaultsClient settings={settings} canEdit={canEdit} workspace={name} />
          <InterviewsClient
            view={{
              available: getTeams().available,
              allowed: settings.teamsTranscripts !== null,
              canEdit,
              outcome: allowOutcome,
            }}
          />
        </>
      ),
    },
    {
      id: 'branding',
      sections: ['branding'],
      icon: <Palette aria-hidden="true" className={icon} />,
      meta: t('settings.areas.branding.meta'),
      children: <BrandingClient branding={branding} canEdit={canEdit} locked={brandLock !== null} />,
    },
    {
      id: 'people',
      sections: ['people', 'members', 'clients'],
      icon: <Users aria-hidden="true" className={icon} />,
      meta: members ? t('members.section.count', { count: members.rows.length }) : t('settings.areas.people.meta'),
      children: (
        <>
          <MembersClient
            members={members}
            settings={settings}
            canEdit={canEdit}
            outbound={outboundOn()}
            handOver={handOver}
            places={
              typeof seats?.used === 'number' && typeof seats.limit === 'number'
                ? { used: seats.used, limit: seats.limit }
                : null
            }
          />
          {clients && <ClientsClient rows={clients} />}
        </>
      ),
    },
    {
      id: 'agents',
      sections: ['agents', 'integrations'],
      icon: <Plug aria-hidden="true" className={icon} />,
      meta: t('settings.areas.agents.meta'),
      children: (
        <>
          <Note>{t('settings.areas.agents.note')}</Note>
          <IntegrationsClient
            connectorEnabled={settings.connectorEnabled}
            canEdit={canEdit}
            workspace={name}
            apiKeys={apiKeys}
            connectorLocked={connectorLock ? t('featureLock.reason') : null}
            keysLocked={apiLock ? t('featureLock.reason') : null}
          />
        </>
      ),
    },
    {
      id: 'data',
      sections: ['data'],
      icon: <ShieldCheck aria-hidden="true" className={icon} />,
      meta: t('settings.areas.data.meta'),
      children: (
        <div id="data" className="flex scroll-mt-6 flex-col items-start gap-3">
          <Chip tone="ok" icon={<Check aria-hidden="true" className="size-3.5 shrink-0" />}>
            {t('settings.areas.data.region')}
          </Chip>
          <p className="text-meta text-text-2">{t('settings.areas.data.body')}</p>
          {canEdit && (
            <Link href="/app/settings/support-access" className="text-body font-bold text-action underline">
              {t('settings.supportAccess.title')}
            </Link>
          )}
        </div>
      ),
    },
    {
      id: 'billing',
      sections: ['billing'],
      icon: <CreditCard aria-hidden="true" className={icon} />,
      meta: t('settings.areas.billing.meta'),
      children: (
        <p id="billing" className="scroll-mt-6 text-meta text-text-2">
          {t('settings.areas.billing.body')}
        </p>
      ),
    },
  ].map((area) => ({
    ...area,
    title: tArea(area.id),
    toggleLabel: t('settings.areas.toggle', { name: tArea(area.id) }),
  }));
  return (
    <PageLayout title={t('settings.title')} description={t('settings.description')}>
      {!canEdit && (
        <p className="rounded-card border border-border bg-surface-subtle p-4 text-body">{t('settings.readOnly')}</p>
      )}
      <SettingsAreas
        areas={areas}
        agent={
          canEdit && members
            ? { prompt: t('settings.agent.prompt'), suggestion: t('settings.agent.invite') }
            : undefined
        }
      />
    </PageLayout>
  );
}
