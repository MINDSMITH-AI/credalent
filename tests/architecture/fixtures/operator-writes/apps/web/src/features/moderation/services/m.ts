// Fixture: a feature service calling the moderation decision outside server/operator.ts (AIV-P5-026).
export const run = (m: { decideListing(i: unknown): void }) => m.decideListing({});
