// The add-applicants feature's API for other features (ADR-003): Bring in candidates (AIV-P1-101) now, the Inbox (AIV-P1-021) next.
export { AddApplicantsDialog, CheckSummary } from './components/AddApplicantsDialog.tsx';
export { CvFileRow } from './components/CvFileRow.tsx';
export { summariseCheck, type CvRow } from './domain/addApplicants.ts';
export { useAddApplicantsController } from './hooks/useAddApplicantsController.ts';
