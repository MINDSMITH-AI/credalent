// Fixture: the message console built in a feature, where an empty hook would stand in for a second person's agreement.
declare const createMessageConsole: (ports: unknown) => { messages: { create: (...args: unknown[]) => unknown } };
export const send = () => createMessageConsole(null).messages.create('operator', {}, async () => {});
