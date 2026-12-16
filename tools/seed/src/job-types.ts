// AIV-P1-483: the leadership job types, published as the console publishes them (/ops/master-data/job-types/new): one
// live save each, a new catalogue version audited with its operator. Local and test only; on dev a platform operator
// adds them through the console. Synthetic catalogue text only.
import type { CatalogueEditor, CatalogueReads, DraftJobTypeInput } from '@credalent/jobs';

type LeadershipJobType = Pick<DraftJobTypeInput, 'key' | 'label' | 'evidence' | 'starters'> & {
  /** Placed after this job type in the Add a job list. */
  after: string;
  /** Its family (AIV-P1-556), one migration 0036 added; saved with the job type, in the same version. */
  family: string;
};

export const LEADERSHIP_JOB_TYPES: readonly LeadershipJobType[] = [
  {
    key: 'engineering_management',
    label: 'Engineering management',
    evidence:
      'Team plans and hiring plans, incident reviews you led, delivery metrics with their source, references from reports and peers',
    starters: [
      'Grow and lead engineering teams',
      'Run reliable delivery',
      'Hire and develop engineers',
      'Partner with product',
    ],
    after: 'devops_sre',
    family: 'engineering',
  },
  {
    key: 'product_owner',
    label: 'Product owner',
    evidence: 'Refined backlogs, testable acceptance criteria, sprint review notes, release notes',
    starters: [
      'Own and order the backlog',
      'Write testable acceptance criteria',
      'Run refinement and reviews',
      'Plan releases with stakeholders',
    ],
    after: 'product_management',
    family: 'product',
  },
  {
    key: 'product_technology_leadership',
    label: 'Product and technology leadership',
    evidence:
      'Product strategy documents, board or leadership papers, OKR sets with results, organisation designs, references',
    starters: [
      'Set product strategy',
      'Lead and grow a product organisation',
      'Report to the board',
      'Set and track OKRs with the business',
    ],
    after: 'product_owner',
    family: 'product',
  },
];

/**
 * Publishes each leadership job type the catalogue does not hold yet, retired ones included, as `operatorId`. Rerunning
 * it publishes nothing. Returns the keys it added.
 */
export async function addLeadershipJobTypes(
  editor: Pick<CatalogueEditor, 'live'>,
  reads: CatalogueReads,
  operatorId: string,
): Promise<string[]> {
  const added: string[] = [];
  for (const { after, ...jobType } of LEADERSHIP_JOB_TYPES) {
    const published = await reads.getPublishedCatalogue();
    if (published.jobTypes.some((t) => t.key === jobType.key)) continue;
    const position = published.jobTypes.findIndex((t) => t.key === after) + 1 || published.jobTypes.length;
    await editor.live.saveDraftJobType(operatorId, {
      ...jobType,
      version: published.version,
      revision: 0,
      adding: true,
      position,
    });
    added.push(jobType.key);
  }
  return added;
}
