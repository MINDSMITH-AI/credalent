// A workspace client with no ledger: reported. The eval's client, on a budget of its own, is not.
export const shared = createAiClient({
  provider,
  budget: createAiTokenBudget(db),
});
export const evalAi = createAiClient({ provider, budget: runBudget(1) });
