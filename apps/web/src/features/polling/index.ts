// The polling feature's public API (ADR-003): the one loop every waiting screen shares (AIV-P1-732), and what a
// bell's reads found new (AIV-P2-247), with its toast in components/ArrivalToast.tsx: a shell imports that
// file itself, so the pages that only poll do not carry the toast's code.
export { useArrivals } from './hooks/useArrivals.ts';
export { usePolling } from './hooks/usePolling.ts';
export { useRefreshPolling } from './hooks/useRefreshPolling.ts';
