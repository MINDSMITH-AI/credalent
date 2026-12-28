// Fixture: the one allowed caller.
export const run = (w: { changeStatus(i: unknown): void }) => w.changeStatus({});
// And the message console: built here, which is allowed.
declare const createMessageConsole: (ports: unknown) => unknown;
export const news = createMessageConsole(null);
