export const widen = (tx: any) => tx.execute("select set_config('app.join_domain', 'example.com', true)");
