'use server';

// AIV-P2-199: the policy is awaited, but names no operator action.
export async function unnamed() {
  await platformOperator();
}
