'use client';

import { useState } from 'react';
import type { EvalRow, EvalTableView } from '../domain/evalResults.ts';

export const EVAL_PAGE = 10;

/** The eval table's page and its one open row (AIV-P1-741). Both are what is on screen only. */
export function useEvalTableController(rows: EvalRow[]): EvalTableView {
  const [page, setPage] = useState(0);
  const [openTask, setOpenTask] = useState<string | null>(null);
  return {
    page,
    pages: Math.ceil(rows.length / EVAL_PAGE),
    total: rows.length,
    from: page * EVAL_PAGE,
    rows: rows.slice(page * EVAL_PAGE, (page + 1) * EVAL_PAGE),
    openTask,
    onPage: setPage,
    onToggle: (task: string) => setOpenTask((was) => (was === task ? null : task)),
  };
}
