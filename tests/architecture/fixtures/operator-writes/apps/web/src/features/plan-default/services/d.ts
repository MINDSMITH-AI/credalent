// The default-plan mark set outside server/operator.ts (AIV-P5-042).
export const mark = (plans: { setDefaultPlan(input: unknown): Promise<void> }) => plans.setDefaultPlan({});
