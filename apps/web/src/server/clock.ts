import 'server-only';

// The web app's clock (AGENTS.md 3.9): the composition root passes it to the modules, and pages take the day from it.
export const clock = (): Date => new Date();
