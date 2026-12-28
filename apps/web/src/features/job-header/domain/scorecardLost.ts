/**
 * A closed job's page when a scorecard change was refused (AIV-P1-766): beside the closed banner it says the last
 * changes were not saved. A fixed key and value, no id (AGENTS.md 1.2).
 */
export const SCORECARD_LOST = '/rubric?lost=scorecard';
export const scorecardLost = (params: { get(name: string): string | null }) => params.get('lost') === 'scorecard';
