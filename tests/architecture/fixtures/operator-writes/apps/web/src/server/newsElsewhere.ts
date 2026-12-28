// Fixture: the message console built in a server file other than operator.ts.
declare const createMessageConsole: (ports: unknown) => unknown;
export const news = createMessageConsole(null);
