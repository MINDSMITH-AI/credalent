// The remove-from-job feature's API for other features (ADR-003, AIV-P1-465): the Inbox, the ranking and the
// candidate profile take an application off its job, and restore it, through this one preview and controller.
export { ProfileRemoval, RemovedLine, RemoveFromJob } from './components/RemoveFromJob.tsx';
export { removable, type RemovalTarget, type RemoveFromJobView } from './domain/removal.ts';
export { useRemoveFromJobController } from './hooks/useRemoveFromJobController.ts';
