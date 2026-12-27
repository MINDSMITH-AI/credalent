// Fixture: a leaving operator's work moved outside server/operator.ts.
export const run = (s: { handOver(tx: unknown, i: unknown): void; heldBy(id: string): void }) => {
  s.heldBy('u');
  s.handOver(null, {});
};
