import { useState } from 'react';
import {
  inTeamFilter,
  TEAM_FILTERS,
  TEAM_PAGE_SIZE,
  type TeamFilter,
  type TeamRow,
  type TeamView,
} from '../domain/team.ts';

/** The team list (AIV-P2-201): the filter and the page, both in the browser; the rows came with the page. */
export function useOperatorTeamController(all: TeamRow[], now: Date): TeamView {
  const [filter, setFilter] = useState<TeamFilter>('all');
  const [page, setPage] = useState(0);
  const shown = inTeamFilter(all, filter);
  const pages = Math.max(1, Math.ceil(shown.length / TEAM_PAGE_SIZE));
  const current = Math.min(page, pages - 1);
  return {
    filter,
    counts: Object.fromEntries(
      TEAM_FILTERS.map((each) => [each, inTeamFilter(all, each).length]),
    ) as TeamView['counts'],
    onFilter: (next) => {
      setFilter(next);
      setPage(0);
    },
    rows: shown.slice(current * TEAM_PAGE_SIZE, (current + 1) * TEAM_PAGE_SIZE),
    total: shown.length,
    page: current,
    pages,
    onPage: setPage,
    now,
  };
}
