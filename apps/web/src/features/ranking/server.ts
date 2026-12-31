// The ranking feature's server-only API (ADR-003): the two sides of a merge preview, for the spreadsheet import
// (AIV-P1-789). Not in index.ts: client components import that, and this would pull the database into the browser bundle.
export { mergeSides } from './services/mergeSides.ts';
