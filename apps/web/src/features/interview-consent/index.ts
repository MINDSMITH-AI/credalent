// The candidate's interview answers as the recruiter's pages show them (AIV-P1-200, ADR-003). Pure and presentational:
// the reads are the interviews contract's `getConsent` and `listConsents`, called by the pages' own loaders.
export { ConsentLines, ConsentWording } from './components/ConsentLines.tsx';
export { toConsentView, type ConsentView } from './domain/consent.ts';
