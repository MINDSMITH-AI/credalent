// The job header feature's API for other features (ADR-003), safe in client components; the server-only part is
// server.ts. The application days' badge and fields (AIV-P3-017), shared with the rubric page's publish card.
export { ApplicationsBadge } from './components/ApplicationsBadge.tsx';
export { ApplicationDaysFields } from './components/ApplicationDaysFields.tsx';
// The warning before a job's words reach candidates (AIV-P1-773), shared with the scoring guide's approval preview.
export { ListedWordingNote } from './components/ListedWordingNote.tsx';
