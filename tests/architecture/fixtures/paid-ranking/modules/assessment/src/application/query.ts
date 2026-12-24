export const paid = (sql: (s: TemplateStringsArray) => unknown) => sql`select plan_id from billing.workspace_subscription`;
