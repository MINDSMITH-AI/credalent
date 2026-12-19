// AIV-P1-483: the leadership job types, published as the console publishes them (/ops/master-data/job-types/new): one
// live save each, a new catalogue version audited with its operator. Local and test only; on dev a platform operator
// adds them through the console. Synthetic catalogue text only.
import type { CatalogueEditor, CatalogueReads, DraftJobTypeInput } from '@credalent/jobs';

type LeadershipJobType = Pick<DraftJobTypeInput, 'key' | 'label' | 'evidence' | 'competencies'> & {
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
    // Platform competencies migration 0047 publishes.
    competencies: [
      { competency: 'grow_and_lead_engineering_teams', weightPercent: 30, levelNeeded: 4, type: 'mandatory' },
      { competency: 'run_reliable_delivery', weightPercent: 30, levelNeeded: 4, type: 'mandatory' },
      { competency: 'hire_and_develop_engineers', weightPercent: 20, levelNeeded: 3, type: 'desirable' },
      { competency: 'partner_with_product', weightPercent: 20, levelNeeded: 3, type: 'desirable' },
    ],
    after: 'devops_sre',
    family: 'engineering',
  },
  {
    key: 'product_owner',
    label: 'Product owner',
    evidence: 'Refined backlogs, testable acceptance criteria, sprint review notes, release notes',
    // Platform competencies migration 0047 publishes.
    competencies: [
      { competency: 'own_and_order_the_backlog', weightPercent: 30, levelNeeded: 4, type: 'mandatory' },
      { competency: 'write_testable_acceptance_criteria', weightPercent: 30, levelNeeded: 4, type: 'mandatory' },
      { competency: 'run_refinement_and_reviews', weightPercent: 20, levelNeeded: 3, type: 'desirable' },
      { competency: 'plan_releases_with_stakeholders', weightPercent: 20, levelNeeded: 3, type: 'desirable' },
    ],
    after: 'product_management',
    family: 'product',
  },
  {
    key: 'product_technology_leadership',
    label: 'Product and technology leadership',
    evidence:
      'Product strategy documents, board or leadership papers, OKR sets with results, organisation designs, references',
    // Platform competencies migration 0047 publishes.
    competencies: [
      { competency: 'set_product_strategy', weightPercent: 35, levelNeeded: 4, type: 'mandatory' },
      { competency: 'lead_and_grow_a_product_organisation', weightPercent: 25, levelNeeded: 4, type: 'mandatory' },
      { competency: 'report_to_the_board', weightPercent: 20, levelNeeded: 3, type: 'desirable' },
      { competency: 'set_and_track_okrs_with_the_business', weightPercent: 20, levelNeeded: 3, type: 'desirable' },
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
