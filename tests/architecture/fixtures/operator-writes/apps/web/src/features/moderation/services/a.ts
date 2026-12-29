// Fixture: a feature service calling the appeal decision outside server/operator.ts (AIV-P5-062).
export const run = (m: { decideAppeal(i: unknown): void }) => m.decideAppeal({});
