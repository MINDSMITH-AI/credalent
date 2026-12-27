import { createHash, randomBytes } from 'node:crypto';
import type { Tx } from '@credalent/db';
import { assertJobOpen } from '@credalent/jobs';
import type { Action, JobResource, WorkspaceContext } from '@credalent/workspaces';
import { z } from 'zod';
import { IntakeError, type Application } from '../domain/application.ts';
import { invitationExpiry, type InvitationAnswer } from '../domain/invitation.ts';
import { addingTo, type IntakeStore } from './applications.ts';

// Inviting someone who applied themselves to another job (AIV-P2-023): a member sends or copies a signed link; the
// person joins the job only by accepting it, with no account. The token is `<workspace id>_<32 random bytes>`: the
// workspace id lets the public page read it under that workspace's row-level security, with no bypass role.

const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');
const tokenSchema = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}_[\w-]{43}$/);
const targetSchema = z.strictObject({ personId: z.uuid(), jobId: z.uuid(), invitationId: z.uuid().optional() });

export type InvitationTarget = z.input<typeof targetSchema>;
/** A person who may be written to about a job; null from the port when archived, merged, hired, erased or asked to be. */
export type Invitee = { displayName: string; email: string | null };
export type InvitationPreview = Invitee & {
  jobTitle: string;
  replaces: boolean;
  /** Passed back to `createInvitation`, so one preview makes one invitation however often it is confirmed. */
  invitationId: string;
};

export type InvitationRow = {
  id: string;
  workspaceId: string;
  personId: string;
  jobId: string;
  tokenHash: string;
  createdBy: string;
  createdAt: Date;
  expiresAt: Date;
  answer?: InvitationAnswer | null;
};

export type InvitationStore = {
  replaceOpen(workspaceId: string, personId: string, jobId: string, at: Date): Promise<void>;
  /** False, writing nothing, when this id or an unanswered invitation for the person and job is there already. */
  insert(row: InvitationRow): Promise<boolean>;
  hasOpen(workspaceId: string, personId: string, jobId: string, at: Date): Promise<boolean>;
  /** `lock` holds the row, so two answers of one link take turns. */
  findByHash(workspaceId: string, tokenHash: string, lock: boolean): Promise<InvitationRow | null>;
  answer(workspaceId: string, id: string, answer: InvitationAnswer, at: Date): Promise<void>;
};

type Scope = Pick<WorkspaceContext, 'tx' | 'workspaceId'>;

/** What both sides need to decide whether an invitation may be sent or accepted. */
type Eligibility = {
  storeFor(tx: Tx): Pick<IntakeStore, 'listPersonIds' | 'findForPersonAndJob'>;
  invitee(scope: Scope, personId: string): Promise<Invitee | null>;
};

/** Only someone who applied themselves, and is still on file and free to be written to. */
async function eligible(p: Eligibility, scope: Scope, personId: string): Promise<Invitee | null> {
  // shortcut: reads every applicant's id per check; a per-person exists query when a workspace passes a few thousand.
  const applied = await p.storeFor(scope.tx).listPersonIds(scope.workspaceId, 'applied');
  return applied.includes(personId) ? p.invitee(scope, personId) : null;
}

/** Where the person already stands on the job, when that rules an invitation out: they were taken off it, or left. */
async function leftJob(p: Eligibility, { tx, workspaceId }: Scope, personId: string, jobId: string) {
  const stage = (await p.storeFor(tx).findForPersonAndJob(workspaceId, personId, jobId))?.stage;
  return stage === 'removed' || stage === 'withdrawn' ? stage : null;
}

export type InvitationPorts = Eligibility & {
  invitationsFor(tx: Tx): InvitationStore;
  authorize(ctx: WorkspaceContext, action: Action, resource?: JobResource): Promise<void>;
  jobResource(ctx: WorkspaceContext, jobId: string): Promise<JobResource | null>;
  job(ctx: WorkspaceContext, jobId: string): Promise<{ id: string; title: string; stage: string } | null>;
  /** The candidates contract's `getPerson`: null for someone a recruiter in a group does not reach. */
  reachedPerson(ctx: WorkspaceContext, personId: string): Promise<unknown>;
  audit(
    ctx: WorkspaceContext,
    action: 'application.invite_sent' | 'application.invite_link_created',
    invitation: InvitationRow,
  ): Promise<void>;
  newId(): string;
  now(): Date;
};

export function invitationUseCases(p: InvitationPorts) {
  const adding = addingTo(p);
  async function check(ctx: WorkspaceContext, raw: InvitationTarget) {
    const { personId, jobId, invitationId } = targetSchema.parse(raw);
    // SAFETY: the role with no job named, so hiring owners and interviewers are refused (AGENTS.md 1.3); a recruiter
    // in a group must work on the job (ADR-029 point 11).
    await adding(ctx, jobId);
    const job = await p.job(ctx, jobId);
    if (!job) throw new IntakeError('job_not_found');
    assertJobOpen(job);
    // SAFETY: a recruiter in a group invites only someone they reach; anyone else reads as not invitable.
    // SAFETY: mutation check: removed this check, with the job-scope policies opened -> group-people.test.ts "invitation" failed
    if (ctx.reach && !(await p.reachedPerson(ctx, personId))) throw new IntakeError('not_invitable');
    const invitee = await eligible(p, ctx, personId);
    if (!invitee) throw new IntakeError('not_invitable');
    const left = await leftJob(p, ctx, personId, job.id);
    if (left) throw new IntakeError(`application_${left}`);
    return { personId, job, invitee, invitationId };
  }
  return {
    async previewInvitation(ctx: WorkspaceContext, input: InvitationTarget): Promise<InvitationPreview> {
      const { personId, job, invitee } = await check(ctx, input);
      const replaces = await p.invitationsFor(ctx.tx).hasOpen(ctx.workspaceId, personId, job.id, p.now());
      return { ...invitee, jobTitle: job.title, replaces, invitationId: p.newId() };
    },
    async createInvitation(
      ctx: WorkspaceContext,
      input: InvitationTarget,
      alongside?: (sent: { invitationId: string; expiresAt: Date; token: string }) => Promise<void>,
    ): Promise<{ invitationId: string; token: string; expiresAt: Date }> {
      const { personId, job, invitationId } = await check(ctx, input);
      const at = p.now();
      const token = `${ctx.workspaceId}_${randomBytes(32).toString('base64url')}`;
      const invitation: InvitationRow = {
        id: invitationId ?? p.newId(),
        workspaceId: ctx.workspaceId,
        personId,
        jobId: job.id,
        tokenHash: hashToken(token),
        createdBy: ctx.userId,
        createdAt: at,
        expiresAt: invitationExpiry(at),
      };
      const store = p.invitationsFor(ctx.tx);
      await store.replaceOpen(ctx.workspaceId, personId, job.id, at);
      // A second confirm: the throw rolls the replacement back, so the first invitation stands.
      if (!(await store.insert(invitation))) throw new IntakeError('invitation_already_sent');
      const sent = { invitationId: invitation.id, expiresAt: invitation.expiresAt, token };
      // The email, queued in this transaction: no invitation without its email, nor an email without it.
      await alongside?.(sent);
      // The last statement before commit (AGENTS.md 3.6).
      await p.audit(ctx, alongside ? 'application.invite_sent' : 'application.invite_link_created', invitation);
      return sent;
    },
  };
}

/**
 * What the public page shows. `used`, `declined`, `expired` and `closed` say why; every other link that is not open
 * (unknown, replaced, or a person who can no longer be added) is `gone`, saying nothing of whose it was.
 */
export type InvitationPageView =
  | { status: 'open'; jobTitle: string; workspaceName: string }
  | { status: 'accepted' | 'used' | 'declined' | 'expired' | 'closed' | 'gone' };

export type InvitationPage = {
  /** Opening changes nothing, as mail scanners open links. */
  open(token: string): Promise<InvitationPageView>;
  /**
   * The person agrees, with the consent line ticked: in one transaction the application (stage `new`, or the one they
   * have, its stage untouched; a removed or withdrawn one reads `gone`) gains the source `invited` with their consent, the application is released (AIV-P2-160: a person picked
   * them, so kept reads, mapping and score start) and the
   * acceptance is audited last. Anything but `consent: true` changes nothing and returns the open view.
   */
  accept(token: string, consent: boolean): Promise<InvitationPageView>;
  /** Only the invitation's state changes; audited. */
  decline(token: string): Promise<InvitationPageView>;
};

export type InvitationPagePorts = Omit<Eligibility, 'storeFor'> & {
  storeFor(
    tx: Tx,
  ): Pick<IntakeStore, 'listPersonIds' | 'findForPersonAndJob' | 'insertOrGetApplication' | 'insertSource' | 'release'>;
  invitationsFor(tx: Tx): InvitationStore;
  inWorkspace<T>(workspaceId: string, work: (tx: Tx) => Promise<T>): Promise<T>;
  workspace(scope: Scope): Promise<{ name: string; active: boolean }>;
  job(scope: Scope, jobId: string): Promise<{ title: string; stage: string } | null>;
  /** Writes `ApplicationReleased.v1` to the outbox in `tx`, as a member's release does (AIV-P2-160). */
  publishReleased(tx: Tx, application: Application, at: Date): Promise<void>;
  /** Appends `application.released`, as the person who accepted. */
  auditReleased(scope: Scope, application: Application): Promise<void>;
  audit(
    scope: Scope,
    action: 'application.invite_accepted' | 'application.invite_declined',
    invitation: InvitationRow,
    applicationId?: string,
  ): Promise<void>;
  newId(): string;
  now(): Date;
};

export function invitationPageUseCases(p: InvitationPagePorts): InvitationPage {
  /** Runs `act` on an open invitation, holding its row when answering; any other link gets why it is not open. */
  async function onOpen(
    token: string,
    lock: boolean,
    act: (scope: Scope, invitation: InvitationRow, view: InvitationPageView) => Promise<InvitationPageView>,
  ): Promise<InvitationPageView> {
    if (!tokenSchema.safeParse(token).success) return { status: 'gone' };
    const workspaceId = token.slice(0, 36);
    return p.inWorkspace(workspaceId, async (tx) => {
      const scope = { tx, workspaceId };
      const invitation = await p.invitationsFor(tx).findByHash(workspaceId, hashToken(token), lock);
      if (!invitation || invitation.answer === 'replaced') return { status: 'gone' };
      if (invitation.answer) return { status: invitation.answer === 'accepted' ? 'used' : 'declined' };
      if (p.now() >= invitation.expiresAt) return { status: 'expired' };
      const workspace = await p.workspace(scope);
      if (!workspace.active) return { status: 'gone' };
      const job = await p.job(scope, invitation.jobId);
      if (!job || job.stage === 'closed') return { status: 'closed' };
      if (!(await eligible(p, scope, invitation.personId))) return { status: 'gone' };
      // Removed or withdrawn since the send: nothing may say they are being considered.
      if (await leftJob(p, scope, invitation.personId, invitation.jobId)) return { status: 'gone' };
      return act(scope, invitation, { status: 'open', jobTitle: job.title, workspaceName: workspace.name });
    });
  }
  return {
    open: (token) => onOpen(token, false, async (_scope, _invitation, view) => view),
    accept: (token, consent) =>
      onOpen(token, true, async (scope, invitation, view) => {
        // SAFETY: no application without the person's own tick (AGENTS.md 1.5).
        if (consent !== true) return view;
        const { tx, workspaceId } = scope;
        const at = p.now();
        const store = p.storeFor(tx);
        const application = await store.insertOrGetApplication({
          id: p.newId(),
          workspaceId,
          personId: invitation.personId,
          jobId: invitation.jobId,
          stage: 'new',
          receivedAt: at,
          submittedToClientAt: null,
          // Held only until the release below, so one rule starts the work for every picked person.
          held: true,
        });
        // Nothing new arrives: what Credalent already holds about them is used.
        await store.insertSource({
          id: p.newId(),
          workspaceId,
          applicationId: application.id,
          source: 'invited',
          receivedAt: at,
          fileIds: [],
          links: [],
          githubLogin: null,
          cvHash: null,
          batchId: null,
          applyKey: null,
          applicantConsented: true,
        });
        await p.invitationsFor(tx).answer(workspaceId, invitation.id, 'accepted', at);
        // Also releases one held from an arrival; nothing is queued for one already released.
        // SAFETY: mutation check: dropped this release -> invitations.test.ts "Accepting" and "held" failed
        const released = await store.release(workspaceId, application.id);
        if (released) await p.publishReleased(tx, application, at);
        // The audit writes are the last statements before commit (AGENTS.md 3.6).
        await p.audit(scope, 'application.invite_accepted', invitation, application.id);
        if (released) await p.auditReleased(scope, application);
        return { status: 'accepted' };
      }),
    decline: (token) =>
      onOpen(token, true, async (scope, invitation) => {
        await p.invitationsFor(scope.tx).answer(scope.workspaceId, invitation.id, 'declined', p.now());
        await p.audit(scope, 'application.invite_declined', invitation);
        return { status: 'declined' };
      }),
  };
}
