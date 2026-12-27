import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { PostgreSqlContainer } from '@testcontainers/postgresql';
import type { AssessmentContract } from '@credalent/assessment';
import type { CandidatesContract } from '@credalent/candidates';
import { createDb, migrateModules, MODULES, withWorkspace } from '@credalent/db';
import type { EvidenceContract } from '@credalent/evidence';
import { createIdentity } from '@credalent/identity/composition';
import type { IntakeContract } from '@credalent/intake';
import type { InterviewsContract } from '@credalent/interviews';
import type { ApprovedRubricReads, JobsContract } from '@credalent/jobs';
import type { WorkspaceContext, WorkspacesContract } from '@credalent/workspaces';
import { sql } from 'drizzle-orm';

// The two-group fixture of AIV-P2-220 over the web app's own composition roots (apps/web/src/server), on real
// PostgreSQL as the non-owner aivera_app role: Gulf Talent Partners, an agency, with Layla Haddad in "Falcon Pay desk",
// Rana in no group and Omar the owner. The suite that uses it mocks the app's env, db and auth (vi.mock is per file)
// and passes the holder its db mock reads. Synthetic cast only (personas.md).

const rolesSql = readFileSync(createRequire(import.meta.url).resolve('@credalent/db/sql/roles.sql'), 'utf8');
const server = (file: string) => join(import.meta.dirname, '../../../apps/web/src/server', file);
const ISSUER = 'https://tenant.credalent.example';

export type WebHolder = { db: () => unknown; identity: () => unknown };

/** Synthetic evidence text: a Dune Logistics line must never reach Layla. */
export const FALCON_CLAIM = 'built the settlement ledger for card payments';
export const DUNE_CLAIM = 'planned the night dispatch routes for the desert fleet';

export async function startGroupWeb(web: WebHolder) {
  const container = await new PostgreSqlContainer('pgvector/pgvector:pg17').withDatabase('aivera').start();
  const urlFor = (role: string) =>
    `postgres://${role}:local_dev_only@${container.getHost()}:${container.getPort()}/${container.getDatabase()}`;
  const admin = createDb(container.getConnectionUri(), { max: 1 });
  await admin.$client.unsafe(rolesSql);
  await migrateModules(urlFor('aivera_migrator'), MODULES);
  const app = createDb(urlFor('aivera_app'), { max: 8 });
  const identity = createIdentity(app, { trustedIssuer: ISSUER });
  web.db = () => app;
  web.identity = () => identity;

  // The app's own module instances, so every read is wired as the app wires it.
  const [w, j, i, e, a, v, p] = await Promise.all(
    ['workspace.ts', 'jobs.ts', 'intake.ts', 'evidence.ts', 'assessment.ts', 'interviews.ts', 'people.ts'].map(
      (file) => import(server(file)),
    ),
  );
  const workspaces: WorkspacesContract = w.getWorkspaces();
  const jobs: JobsContract = j.getJobs();
  const rubrics: ApprovedRubricReads = j.getApprovedRubricReads();
  const intake: IntakeContract = i.getIntake();
  const evidence: EvidenceContract = e.getEvidence();
  const assessment: AssessmentContract = a.getAssessment();
  const interviews: InterviewsContract = v.getInterviews();
  const candidates: CandidatesContract = p.getCandidates();

  const user = async (key: string, displayName: string) =>
    (
      await identity.upsertUserFromIdToken({
        issuer: ISSUER,
        subject: key,
        email: `${key}@example.com`,
        emailVerified: true,
        displayName,
      })
    ).id;
  const omar = await user('omar', 'Omar Agency');
  const layla = await user('layla', 'Layla Haddad');
  const rana = await user('rana', 'Rana Recruiter');

  const gulf = (
    await workspaces.createWorkspace({
      name: 'Gulf Talent Partners',
      company: 'Gulf Talent Partners',
      hiringFocus: 'several',
      synthetic: true,
      creatorUserId: omar,
    })
  ).id;
  const as = <T>(userId: string, fn: (ctx: WorkspaceContext) => Promise<T>) =>
    workspaces.withWorkspace({ userId, secondFactor: true }, gulf, fn);
  for (const userId of [layla, rana])
    await withWorkspace(app, gulf, (tx) =>
      tx.execute(
        sql`insert into workspaces.member (workspace_id, user_id, role, status) values (${gulf}, ${userId}, 'recruiter', 'active')`,
      ),
    );
  const clients = await as(omar, async (ctx) => {
    await workspaces.setWorkspaceType(ctx, 'agency');
    await workspaces.setConnector(ctx, { enabled: true, reason: 'Synthetic: on for the test' });
    return {
      falcon: (await workspaces.addClient(ctx, 'Falcon Pay')).id,
      dune: (await workspaces.addClient(ctx, 'Dune Logistics')).id,
    };
  });

  /** A job with an approved two-competency rubric; the first competency's id is what the fixture's evidence speaks to. */
  const job = (title: string, clientId: string) =>
    as(omar, async (ctx) => {
      const created = await jobs.createJob(ctx, {
        title,
        jobType: 'software_engineering',
        description: `${title}, a synthetic job.`,
        synthetic: true,
        clientId,
      });
      const saved = await jobs.saveRubric(ctx, created.id, {
        successStatement: 'Ships.',
        competencies: ['Systems design', 'Delivery'].map((name) => ({
          name,
          evidenceExpected: `Evidence for ${name}`,
          weightPercent: 50,
          levelNeeded: 3,
          type: 'mandatory' as const,
          origin: 'from_description' as const,
        })),
      });
      await jobs.submitRubric(ctx, saved.id);
      await jobs.approveRubric(ctx, saved.id, 'Synthetic: approved for the test.');
      return created.id;
    });
  const f1 = await job('Falcon engineer', clients.falcon);
  const d1 = await job('Dune dispatcher', clients.dune);
  await as(omar, (ctx) =>
    workspaces.createGroup(ctx, { name: 'Falcon Pay desk', leaderUserId: layla, clientIds: [clients.falcon] }),
  );

  /** Records, as Omar, one CV claim of the person on the job's first competency; gives the approved rubric. */
  const claim = (jobId: string, candidateId: string, excerpt: string) =>
    as(omar, async (ctx) => {
      const rubric = await rubrics.approvedRubric(ctx.tx, gulf, jobId);
      if (!rubric?.competencies[0]) throw new Error('The rubric was not approved.');
      await evidence.recordEvidence(ctx, {
        candidateId,
        source: {
          kind: 'cv',
          label: 'CV',
          url: null,
          blobFileId: null,
          capturedAt: new Date('2026-12-20T08:00:00Z'),
          checkedAt: null,
          checkMethod: null,
        },
        items: [
          {
            excerpt,
            excerptSpan: null,
            provenance: 'claim',
            strength: 'supporting',
            limit: 'A claim until a second source supports it.',
            competencies: [{ jobId, competencyId: rubric.competencies[0].id, level: 4 }],
          },
        ],
        synthetic: true,
      });
      return rubric;
    });

  /** Applies as Omar, with one CV claim on the job's first competency, assessed and released. */
  const apply = async (jobId: string, displayName: string, excerpt: string) => {
    const email = `${displayName.toLowerCase().replace(' ', '.')}@example.com`;
    const applied = await as(omar, (ctx) =>
      intake.receiveApplication(ctx, {
        jobId,
        source: 'careers_page',
        person: { displayName, synthetic: true, identifiers: [{ type: 'email', value: email }] },
      }),
    );
    await admin.execute(sql`update intake.application set held = false where id = ${applied.applicationId}`);
    const rubric = await claim(jobId, applied.personId, excerpt);
    await as(omar, async (ctx) =>
      assessment.assessCandidate(ctx, {
        candidateId: applied.personId,
        jobId,
        rubric: { versionId: rubric.id, competencies: rubric.competencies },
        evidence: await evidence.listEvidenceForCandidate(ctx, applied.personId, jobId),
      }),
    );
    return applied;
  };
  // Tarek applied to both clients' jobs, Sami and Huda to Falcon Pay's only, Mariam and Noor to Dune Logistics' only.
  const tarek = await apply(f1, 'Tarek Mansour', FALCON_CLAIM);
  await apply(d1, 'Tarek Mansour', DUNE_CLAIM);
  const sami = await apply(f1, 'Sami Haddad', FALCON_CLAIM);
  const huda = await apply(f1, 'Huda Karim', FALCON_CLAIM);
  const mariam = await apply(d1, 'Mariam Saleh', DUNE_CLAIM);
  const noor = await apply(d1, 'Noor Aziz', DUNE_CLAIM);

  /** Chosen for interview by Omar: the application's Round 1 interview, not scheduled yet. */
  const chosen = async (jobId: string, applied: { applicationId: string; personId: string }) => {
    await as(omar, (ctx) =>
      intake.chooseForInterview(ctx, { jobId, applicationIds: [applied.applicationId], reason: 'Synthetic shortlist' }),
    );
    const [row] = await admin.execute<{ id: string }>(
      sql`select id from interviews.interview where candidate_id = ${applied.personId} and job_id = ${jobId}`,
    );
    return row?.id ?? '';
  };
  const samiInterview = await chosen(f1, sami);
  const mariamInterview = await chosen(d1, mariam);

  /** A drafted evidence request with its message saved, so no model is asked. */
  const drafted = (jobId: string, candidateId: string) =>
    as(omar, async (ctx) => {
      const draft = await evidence.createDraftRequest(ctx, { candidateId, jobId });
      await evidence.saveRequestMessage(ctx, draft.id, 'Hi, could you share a design note or a repository?');
      return draft.id;
    });
  await drafted(f1, huda.personId);
  await drafted(d1, noor.personId);

  /** Rows in every table, so a refused call that wrote anywhere is seen. */
  const rows = async () => {
    const tables = await admin.execute<{ t: string }>(sql`select format('%I.%I', table_schema, table_name) as t
      from information_schema.tables where table_type = 'BASE TABLE'
        and table_schema not in ('pg_catalog', 'information_schema', 'migrations', 'drizzle')`);
    const counts: Record<string, number> = {};
    for (const { t } of tables)
      counts[t] = Number((await admin.execute<{ n: string }>(sql`select count(*) as n from ${sql.raw(t)}`))[0]?.n);
    return counts;
  };

  return {
    admin,
    app,
    as,
    rows,
    claim,
    workspaces,
    jobs,
    intake,
    evidence,
    assessment,
    interviews,
    candidates,
    gulf,
    omar,
    layla,
    rana,
    falcon: clients.falcon,
    dune: clients.dune,
    f1,
    d1,
    tarek: tarek.personId,
    sami: sami.personId,
    huda: huda.personId,
    mariam: mariam.personId,
    noor: noor.personId,
    samiInterview,
    mariamInterview,
    /** Takes a job out of Layla's reach ("Not on it"), or with null gives it back to her group. */
    hideFromLayla: (jobId: string, hidden: boolean) =>
      as(omar, (ctx) => workspaces.setJobChoice(ctx, { userId: layla, jobId, choice: hidden ? 'hidden' : null })),
    stop: async () => {
      await app.$client.end();
      await admin.$client.end();
      await container.stop();
    },
  };
}

export type GroupWeb = Awaited<ReturnType<typeof startGroupWeb>>;
