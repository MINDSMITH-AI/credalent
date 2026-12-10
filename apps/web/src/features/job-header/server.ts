// The job header feature's server-only API (ADR-003): the facts a job's steps are derived from (AIV-P1-283). Not in
// index.ts: client components import that, and this would pull the database into the browser bundle.
export { loadJobFacts } from './services/jobFacts.ts';
