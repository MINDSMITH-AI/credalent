// A subscription write outside server/operator.ts: the rule reports it.
export const start = (subscriptions: { createWorkspaceSubscription(input: unknown): Promise<unknown> }) =>
  subscriptions.createWorkspaceSubscription({});
export const gift = (subscriptions: { grantComplimentaryPlus(input: unknown): Promise<void> }) =>
  subscriptions.grantComplimentaryPlus({});
