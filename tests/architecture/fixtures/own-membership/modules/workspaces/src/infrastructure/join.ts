export const workspacesOpenTo = (tx: any, domain: string) => tx.execute(`select set_config('app.join_domain', ${domain}, true)`);
