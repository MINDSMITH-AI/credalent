import { linkedWorkspaceHas } from './features';
import 'server-only';
import type { AuditContract } from '@credalent/audit';
import { createAudit } from '@credalent/audit/composition';
import type { NotificationsContract, Sender } from '@credalent/notifications';
import {
  createDeleteLinks,
  createLogoLinks,
  createNotifications,
  fallbackDeleteLinkKeys,
  type DeleteLinks,
  type LogoLinks,
  type TeamInbox,
} from '@credalent/notifications/composition';
import { timeZoneAsSystem } from '@credalent/workspaces/composition';
import { log } from '@credalent/observability';
import { DEFAULT_ACCENT, type WorkspaceContext } from '@credalent/workspaces';
import { getIdentity } from './auth';
import { getDb } from './db';
import { env } from './env';
import { getCleanFileReader } from './files';
import { getJobs } from './jobs';
import { getWorkspaces } from './workspace';

/**
 * Whether emails arrived, by message id (AIV-P1-306) or by cause (AIV-P1-312), and a candidate's emails for their timeline
 * and by send (AIV-P2-073); read where sending is off too.
 */
export {
  emailsByCause,
  emailsForCandidate,
  messageStatuses,
  statusesByCause,
  type CandidateEmail,
} from '@credalent/notifications/composition';

const DEFAULT_LOOK = { accent: DEFAULT_ACCENT, brandColor: null, logoFileId: null };

let notifications: (NotificationsContract & TeamInbox) | undefined;
let audit: AuditContract | undefined;
let deleteLinks: DeleteLinks | undefined;
let logoLinks: LogoLinks | undefined;

/**
 * Whether anything may leave the app here: an email, an invitation or a public job listing (OUTBOUND, AIV-P1-165). Off
 * in the pilot, so pages hide their send buttons and the server queues and publishes nothing.
 */
export const outboundOn = (): boolean => env().OUTBOUND === 'on';

type Scope = Pick<WorkspaceContext, 'tx' | 'workspaceId'>;

/**
 * The sending workspace's name, accent and the logo its emails show (AIV-P2-078), in the queueing workspace's
 * transaction. Only a clean PNG logo: mail clients do not draw SVG reliably (ADR-016 point 2), so an SVG logo shows the
 * initials, and so does a logo storage cannot give back: a hiring action never fails over its email's logo.
 * shortcut: reads the logo's bytes once per transaction to learn its type, and an SVG logo shows as initials; store the
 * type with the branding or rasterise SVG to PNG (ADR-016 point 2) when branded email is sent in volume.
 */
async function readEmailBranding(ctx: Scope) {
  const saved = await getWorkspaces().getBranding(ctx);
  // AIV-P5-070: without `brand.workspace` the email goes in Credalent's default look, never held back; the saved
  // branding is kept.
  const own = await linkedWorkspaceHas(ctx.workspaceId, 'brand.workspace');
  const { name, accent, brandColor, logoFileId } = own ? saved : { ...saved, ...DEFAULT_LOOK };
  const read = getCleanFileReader();
  const file =
    logoFileId && read
      ? await read(ctx.tx, ctx.workspaceId, logoFileId).catch(() => {
          log.warn({ area: 'notifications', 'workspace.id': ctx.workspaceId }, 'email logo unreadable');
          return null;
        })
      : null;
  const png = file && typeof file !== 'string' && file.purpose === 'workspace_logo' && file.contentType === 'image/png';
  return { name, accent, brandColor, logoFileId: png ? logoFileId : null };
}
// One read per transaction: a bulk send (evidence requests, shortlists) queues many emails in one.
// Kept with its workspace: another workspace's id in the same transaction reads again (and RLS refuses it).
const brandingOf = new WeakMap<Scope['tx'], { workspaceId: string; read: ReturnType<typeof readEmailBranding> }>();
function emailBranding(ctx: Scope) {
  const known = brandingOf.get(ctx.tx);
  if (known?.workspaceId === ctx.workspaceId) return known.read;
  const read = readEmailBranding(ctx);
  brandingOf.set(ctx.tx, { workspaceId: ctx.workspaceId, read });
  return read;
}

function build(): { notifications: NotificationsContract & TeamInbox; origin: string } | null {
  const { NOTIFICATIONS_ENCRYPTION_KEY: encryptionKey, AUTH_URL: origin, APP_ENV, DELETE_LINK_KEYS } = env();
  if (!encryptionKey || !origin) return null;
  // The synthetic-data band on every environment but the pilot and production (AGENTS.md 1.1).
  const synthetic = APP_ENV !== 'pilot' && APP_ENV !== 'prod';
  notifications ??= createNotifications({
    encryptionKey,
    ...(DELETE_LINK_KEYS && { deleteLinkKeys: DELETE_LINK_KEYS }),
    origin,
    synthetic,
    summary: env().NEEDS_YOU_SUMMARY === 'on',
    branding: emailBranding,
    timeZone: (ctx) => timeZoneAsSystem(ctx.tx, ctx.workspaceId),
    // "Cancel" on a scheduled email (AIV-P2-075): the job as the member may see it, the policy and the audit log.
    cancel: {
      job: async (ctx, jobId) => {
        const job = await getJobs().getJob(ctx, jobId);
        return job && { jobId: job.id, clientId: job.clientId };
      },
      authorize: (ctx, action, resource) => getWorkspaces().authorize(ctx, action, resource),
      audit: { record: (ctx, entry) => (audit ??= createAudit(getDb())).record(ctx, entry) },
    },
  });
  return { notifications, origin };
}

/**
 * The app's notifications module, where emails are queued inside a confirmed action's transaction (AIV-P0-017), and the
 * public origin its links use; null when sending is off (OUTBOUND, which needs the email key and public origin to be on).
 * Every email the web app queues comes through here, so off, none is queued.
 */
export const getNotifications = (): { notifications: NotificationsContract; origin: string } | null =>
  outboundOn() ? build() : null;

/**
 * Credalent's own team inbox and the module that writes to it (AIV-P5-014, ADR-022): the website's "Tell us the role you
 * need". Null where sending is off or TEAM_INBOX is unset: the button is hidden and nothing is sent.
 */
export function getTeamInbox(): { to: string; inbox: TeamInbox } | null {
  const to = env().TEAM_INBOX;
  const built = outboundOn() && to ? build() : null;
  return built && to ? { to, inbox: built.notifications } : null;
}

/**
 * What a person copies where sending is off (AIV-P1-307): the invitation's text and the signed delete-data link, and the
 * public origin. Not the module itself, so nothing here can queue an email. Null when sending is on (the email goes out
 * instead: one way to invite in each environment) or without the email key and public origin.
 */
export function getCopyableTexts():
  (Pick<NotificationsContract, 'renderText' | 'deleteUrl'> & { origin: string }) | null {
  const built = outboundOn() ? null : build();
  return (
    built && {
      renderText: built.notifications.renderText,
      deleteUrl: built.notifications.deleteUrl,
      origin: built.origin,
    }
  );
}

/**
 * The text an email would carry, for its preview before a person sends or copies it (AIV-P2-073), and the whole branded
 * email (`previewEmail`, AIV-P1-551), whether sending is on or off: renders only, never queues, and signs nothing (the
 * preview's links are placeholders). Null without the email key and public origin.
 */
export function getEmailPreview():
  (Pick<NotificationsContract, 'renderText' | 'previewEmail'> & { origin: string }) | null {
  const built = build();
  return (
    built && {
      renderText: built.notifications.renderText,
      previewEmail: built.notifications.previewEmail,
      origin: built.origin,
    }
  );
}

/** The member an email is from: named in it, and its replies go to their work email. Read in the context's transaction. */
export async function senderFor(ctx: WorkspaceContext, userId = ctx.userId): Promise<Sender> {
  const [user, workspace] = [await getIdentity().getUser(userId, ctx), await getWorkspaces().getWorkspace(ctx)];
  if (!user || !workspace) throw new Error('sender or workspace not found');
  const name = user.displayName ?? user.email;
  return { name, shortName: name.split(' ')[0] ?? name, email: user.email, workspace: workspace.name };
}

/**
 * The check of a signed delete-data link's token (AIV-P2-090, AIV-P1-408), wherever the email key is set: a link sent
 * before sending was turned off still opens. Signed with DELETE_LINK_KEYS, or the fallback where it is not set yet (as
 * `build`). Null without the email key: no link can have been signed here.
 */
export function getDeleteLinks(): DeleteLinks | null {
  const { NOTIFICATIONS_ENCRYPTION_KEY: key, DELETE_LINK_KEYS } = env();
  if (!key) return null;
  deleteLinks ??= createDeleteLinks(DELETE_LINK_KEYS ?? fallbackDeleteLinkKeys(key));
  return deleteLinks;
}

/** The check of an email logo link's token (AIV-P2-078), wherever the email key is set, as `getDeleteLinks`. */
export function getLogoLinks(): LogoLinks | null {
  const key = env().NOTIFICATIONS_ENCRYPTION_KEY;
  if (!key) return null;
  logoLinks ??= createLogoLinks(key);
  return logoLinks;
}

/** "Send me a test" (AIV-P2-190): null where sending is off. Only the pressing operator's own address goes in. */
export function getTestMessages(): { inbox: Pick<TeamInbox, 'queueTestMessage'>; origin: string } | null {
  const built = outboundOn() ? build() : null;
  return built && { inbox: built.notifications, origin: built.origin };
}
