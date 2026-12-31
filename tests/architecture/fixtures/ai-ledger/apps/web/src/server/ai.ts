// Budget and ledger together: allowed.
export const ai = createAiClient({
  provider,
  budget: createAiTokenBudget(db),
  ledger: createAiCallLedger(db),
});
