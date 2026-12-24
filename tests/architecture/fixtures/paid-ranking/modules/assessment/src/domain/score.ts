export const score = (backed: number, monthlyQuota: number) => Math.min(backed, monthlyQuota);
