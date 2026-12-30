// The evidence profile feature's API for other features (ADR-003): a CV's status line, its "Try again" and the live
// refresh while a CV is read or assessed, for the ranking (AIV-P1-165 §7).
export { CvStatusLine } from './components/CvStatusLine.tsx';
// How cited evidence states its strength and its limit, for the scorecard (AIV-P1-165 §11).
export { FindingLines, LimitLine, Standing } from './components/Standing.tsx';
// A question's cited lines of code, for the scorecard (AIV-P1-191).
export { CodeCitations } from './components/CodeCitations.tsx';
// A card's sources, for the Evidence page's opened row.
export { SourceChipLink } from './components/SourceChipLink.tsx';
export type { Finding } from './domain/history.ts';
export { useCvRetryController, useLiveRefresh } from './hooks/useCvRetryController.ts';
// "Re-read CV and links", for the ranking's row menu (AIV-P1-703).
export { Reread } from './components/Reread.tsx';
// "Suggest interview questions", for a scorecard with no guide yet (AIV-P1-784).
export { useQuestionsController } from './hooks/useQuestionsController.ts';
export { useRereadController } from './hooks/useRereadController.ts';
