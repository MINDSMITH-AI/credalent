// The application-state feature's API for other features (ADR-003, AIV-P1-321): who is assessed, and each application's
// current interview round, read once for every page.
export { assessedPeople, inInbox, stillToAssess } from './domain/applicationState.ts';
export { currentInterviewsOf } from './services/currentInterviewsOf.ts';
