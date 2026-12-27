// Fixture: a team change called outside server/operator.ts.
export const run = (t: { setPaused(i: unknown): void; takeBackInvitation(i: unknown): void }) => {
  t.setPaused({});
  t.takeBackInvitation({});
};
