// Workspace settings (AIV-P1-108), ported from the Settings artboard (docs/01-design/artboards/Settings.dc.html).
// Deviations:
// - every built section is on the page at once, reached by the "Settings sections" links (the one in view marked
//   `aria-current`), where the artboard shows one section at a time behind pressed buttons: the ticket asks for links to
//   in-page sections, so the old addresses (/app/settings/members, /clients, /branding, /integrations) land on theirs.
//   The nav stays in view on screens wide enough to hold it beside the sections;
// - Emails, Privacy and data, and Plan and billing are not shown: nothing in them is built (AIV-P2-078, AIV-P5-020,
//   AIV-P5-021, AIV-P3-014, AIV-P5-013, and the owner's decision on a KSA data location);
// - Branding: "Candidate page address" and "Custom domain" are not built (BrandingSection's own list);
// - Members and roles: "Edit" opens the row's changes in a dialog (role, jobs, remove; or new link, revoke) and "Invite
//   member" opens the invite form in one; the Edit column's header is visible (the shared table's headers are text); an
//   invitation reads "· link copied, not emailed" or "· invitation expired" as well as "· invited" (AIV-P1-205). Only
//   an admin lists members (`member.invite`), so anyone else sees the section without the table;
// - "What each role can do" follows the permissions, not the artboard: a recruiter approves scoring guides (ADR-014) and
//   records decisions (AIV-P1-217, the owner's decision on #677); a hiring owner approves the scoring guides sent to
//   them, interviews and reviews decision packs, with no "calibrate" (AIV-P2-071) or "decide"; the admin's line drops
//   "billing" (not built);
// - Clients (agencies only, AIV-P1-056) follows Members and roles: the artboard does not draw it;
// - the timings the artboard has no row for keep a place, folded so the drawn rows lead (6 Dec dev-run finding):
//   "Invitations and sign-in" under Members and roles, with its own secondary save; "Links and reminders" under Hiring
//   defaults, saved with them;
// - Hiring defaults: the lead reads "Starting points for every job in this workspace." and drops "Each job can change
//   them" (no job overrides these); "Level needed on each competency" and "Suggest missing competencies" (no stored
//   setting), "Calibration before interviews" (AIV-P2-071) and the feedback choice "Always offered" (AIV-P4-019) are not
//   built; "Decided per job" is the ticket's word for candidateFeedbackEnabled, which nothing reads yet (see the
//   shortcut in HiringDefaults); the reminders row says only emailed requests
//   are followed up (AIV-P1-286); an "Interview rounds" row links the default rounds (AIV-P2-096), admins only; the
//   guardrails read "No automatic rejection" and "Human decision: A person records every hiring decision" (the
//   artboard's "Only a hiring owner can record" is not the rule), with a lock icon where the artboard draws an info one;
// - Integrations: only the ChatGPT and Claude row is built (IntegrationsSection's own list);
// - anyone but an admin reads every section, with "Only an admin can change these settings" under the intro (Branding
//   and Integrations keep their own line) and no save buttons; Clients stays editable for recruiters, whom the workspaces module lets manage clients;
// - each section has its one primary button, so the page shows several at once (the artboard shows one section at a
//   time);
// - cards use the shared Card's padding (16 px) where the artboard draws 24 px; the assistant's suggestions are hidden
//   (AIV-P1-095).
import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { ForbiddenError, type Action, type WorkspaceContext } from '@credalent/workspaces';
import { notFound } from 'next/navigation';
import { openJobsByClient } from '@/features/clients/domain/clients.ts';
import { loadMembers } from '@/features/members/services/loadMembers.ts';
import { SETTINGS_SECTIONS } from '@/features/settings/domain/settings.ts';
import { PageHeader } from '@/features/shell/components/PageHeader.tsx';
import { requireScreen } from '@/features/shell/services/request.ts';
import { getJobs } from '@/server/jobs';
import { outboundOn } from '@/server/notifications';
import { getWorkspaces, inActiveWorkspace } from '@/server/workspace';
import { screenMetadata } from '../../Placeholder.tsx';
import { BrandingClient } from './BrandingClient.tsx';
import { ClientsClient } from './ClientsClient.tsx';
import { IntegrationsClient } from './IntegrationsClient.tsx';
import { MembersClient } from './MembersClient.tsx';
import { HiringDefaultsClient, SectionsNav } from './SettingsClient.tsx';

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

// Every member who can open the screen reads; only an admin saves, and each server action re-checks (AIV-P1-052).
export default async function SettingsPage() {
  await requireScreen('settings');
  const result = await inActiveWorkspace(async (ctx) => {
    const workspaces = getWorkspaces();
    const workspace = await workspaces.getWorkspace(ctx);
    // AIV-P1-056: only an agency has clients; `listClients` authorises client.manage (admins and recruiters).
    const clients =
      workspace?.type === 'agency' && (await allows(ctx, 'client.manage')) ? await workspaces.listClients(ctx) : null;
    const open = clients && openJobsByClient(await getJobs().listJobs(ctx));
    return {
      name: workspace?.name ?? '',
      settings: await workspaces.getSettings(ctx),
      branding: await workspaces.getBranding(ctx),
      canEdit: await allows(ctx, 'workspace.settings'),
      // AIV-P1-003: only an admin lists and manages members.
      members: (await allows(ctx, 'member.invite')) ? await loadMembers(ctx) : null,
      clients: clients?.map((c) => ({
        id: c.id,
        name: c.name,
        openJobs: open?.get(c.id) ?? 0,
        archived: !!c.archivedAt,
      })),
    };
  });
  if (!result) notFound();
  const { name, settings, branding, canEdit, members, clients } = result.value;
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  const sections = SETTINGS_SECTIONS.filter((id) => id !== 'clients' || clients);
  return (
    <>
      <PageHeader title={t('settings.title')} />
      <p className="-mt-3 mb-6 max-w-[72ch] text-body text-text-2">{t('settings.intro', { workspace: name })}</p>
      {!canEdit && (
        <p className="mb-6 max-w-3xl rounded-card border border-border bg-surface-subtle p-4 text-body">
          {t('settings.readOnly')}
        </p>
      )}
      <div className="flex flex-wrap items-start gap-6">
        <SectionsNav sections={sections} />
        <div className="flex min-w-0 flex-[999_1_560px] flex-col gap-6">
          <BrandingClient branding={branding} canEdit={canEdit} />
          <MembersClient members={members} settings={settings} canEdit={canEdit} outbound={outboundOn()} />
          {clients && <ClientsClient rows={clients} />}
          <HiringDefaultsClient settings={settings} canEdit={canEdit} workspace={name} />
          <IntegrationsClient connectorEnabled={settings.connectorEnabled} canEdit={canEdit} workspace={name} />
        </div>
      </div>
    </>
  );
}
