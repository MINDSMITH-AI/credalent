// The rubric feature's API for other features (ADR-003).
export { sendRubricForApproval } from './services/sendRubricForApproval.ts';
// For another feature's server action that sends a version for approval (Calibrate's proposal, AIV-P2-072). Server
// only: a client component importing this index fails the build.
export { queueApprovalRequest } from './services/rubricEmails.ts';
