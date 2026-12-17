// The ranking feature's server-only API (ADR-003): not in index.ts, whose client components would pull the database
// into the browser bundle.
export { loadLiveJobCounts } from './services/liveJobCounts.ts';
