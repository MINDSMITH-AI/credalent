import { useState } from 'react';
import type { EntryStatus } from '../domain/catalogueEditor.ts';
import { LIST_START, listPage, type ListState, type MasterListModel } from '../domain/masterData.ts';

/** A master data list page's search, filters and paging, over the rows already loaded (AIV-P1-683). */
export function useMasterListController<Row extends { status: EntryStatus }>(
  rows: readonly Row[],
  text: (row: Row) => string,
  extraOf?: (row: Row) => string,
): MasterListModel<Row> {
  const [state, setState] = useState<ListState>(LIST_START);
  return {
    ...listPage(rows, state, text, extraOf),
    query: state.query,
    status: state.status,
    extra: state.extra,
    onFilter: (patch) => setState((s) => ({ ...s, ...patch, page: 1 })),
    onPage: (page) => setState((s) => ({ ...s, page })),
  };
}
