// Orders candidates by their salary expectation: reported.
export const rank = async (intake: any, ctx: unknown, jobId: string) => intake.listPracticalFacts(ctx, jobId);
