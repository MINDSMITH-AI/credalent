// The ranking feature's API for other features (ADR-003): its table cells, for Candidates (all jobs, AIV-P1-048), and the
// suggestion badge, for Compare in Simple mode (AIV-P1-265).
export { NextActionCell } from './components/NextActionCell.tsx';
export { ApartLine, SuggestionBadge } from './components/RankingCells.tsx';
export { ScoreCell } from './components/ScoreCell.tsx';
// One score notation on every page, "68 of 100, up to 84" (AIV-P1-328).
export { Score, SkillFit } from './components/Score.tsx';
export { StageLine } from './components/StageLine.tsx';
// "Add to decision pack" with its preview-confirm, for Compare's "Add these to a decision pack" (AIV-P1-165 §10).
export { AddToPack } from './components/AddToPack.tsx';
export { usePackController } from './hooks/usePackController.ts';
// What merging two records combines, for the spreadsheet import's rows that match two people (AIV-P1-789).
export { MergePreview } from './components/MergePreview.tsx';
