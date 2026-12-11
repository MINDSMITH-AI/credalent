// A plan write outside server/operator.ts (AIV-P5-027).
export const draft = (plans: { createPlan(input: unknown): Promise<string> }) => plans.createPlan({});
export const sell = (plans: { putOnSale(input: unknown): Promise<void> }) => plans.putOnSale({});
