// Writes a candidate's practical facts from the assistant, as if she gave them: reported (AIV-P2-163 layer c).
export const claimFacts = (intake: any, tx: unknown, workspaceId: string, target: unknown, facts: unknown, audit: unknown) =>
  intake.recordCandidateFactsAsSystem(tx, workspaceId, target, facts, audit);
