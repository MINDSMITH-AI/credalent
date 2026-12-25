import { useState } from 'react';
import type { CatalogueContent } from '@credalent/jobs';
import {
  balanced,
  balanceProposal,
  blankCompetency,
  changeRow,
  isSuggestion,
  packCompetencies,
  rowError,
  rowErrors,
  starterCompetencies,
  visibleRows,
  weightsTotal,
  withPack,
  type DraftCompetency,
  type DraftRow,
  type RedraftChange,
} from '../domain/draft.ts';
import { useRowChecks } from './useRowChecks.ts';

export const withId = (c: DraftCompetency): DraftRow => ({ ...c, id: crypto.randomUUID(), removed: false });
/** A drafted or pack row as the draft first shows it: a suggestion starts unticked, out of the rubric (AIV-P1-289). */
export const offered = (c: DraftCompetency): DraftRow => ({ ...withId(c), removed: isSuggestion(c) });

/**
 * The rows the recruiter keeps, edits, removes or restores, with the chosen industry's pack suggestions (AIV-P1-064)
 * and their weights (AIV-P1-482). `jobType` is the drafted job type the pack rows are for, or null with no draft.
 */
export function useDraftRows(catalogue: CatalogueContent, jobType: string | null) {
  const [allRows, setAllRows] = useState<DraftRow[]>([]);
  // The rows whose weight the recruiter typed, latest last: they stay as typed while the others rebalance.
  const [typed, setTyped] = useState<string[]>([]);
  // "Kept 2 competencies you added." with Undo, after an industry switch (AIV-P1-482); any other change ends it.
  const [industryUndo, setIndustryUndo] = useState<{ rows: DraftRow[]; industry: string | null; kept: number } | null>(
    null,
  );
  const [rebalanced, setRebalanced] = useState(false);
  const [industry, setIndustry] = useState<string | null>(null);
  // A competency named as a regional hint the recruiter tried to make mandatory, until the next accepted change.
  const [refusedId, setRefusedId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [removedId, setRemovedId] = useState<string | null>(null);
  // "Balance the others": the proposed weights, until the recruiter confirms or keeps hers (AIV-P1-482).
  const [balancing, setBalancing] = useState<ReturnType<typeof balanceProposal> | null>(null);
  // "This draft has 9 competencies (was 10)": what a redraft changed, until the next edit (AIV-P1-485).
  const [redraftNotice, setRedraftNotice] = useState<RedraftChange | null>(null);
  const checks = useRowChecks();
  // A tick, removal or new row keeps the kept rows' weights at 100, holding the typed ones (AIV-P1-289); a typed weight
  // changes only its own row (AIV-P1-482).
  const setRows = (next: (current: DraftRow[]) => DraftRow[], held: readonly string[] = typed) => {
    setRebalanced(false);
    setIndustryUndo(null);
    setRedraftNotice(null);
    setAllRows((current) => balanced(next(current), held));
  };
  // The recruiter's own change to the list: says so when it moved a weight that was already there (AIV-P1-E23).
  const changeRows = (next: (current: DraftRow[]) => DraftRow[], held: readonly string[] = typed) => {
    const after = balanced(next(allRows), held);
    setRows(next, held);
    setRebalanced(
      after.some(
        (row) =>
          !row.removed &&
          allRows.some((was) => was.id === row.id && !was.removed && was.weightPercent !== row.weightPercent),
      ),
    );
  };
  const rows = visibleRows(allRows, industry);
  const pack = (key: string | null) => (key && jobType ? packCompetencies(catalogue, key, jobType).map(offered) : []);
  const total = weightsTotal(rows);

  return {
    allRows,
    typed,
    clearIndustryUndo: () => setIndustryUndo(null),
    /** A draft or a copy becomes the rows; `notice` says what a redraft changed. */
    replace(next: DraftRow[], key: string | null, notice: RedraftChange | null = null) {
      setTyped([]);
      setRows(() => next, []);
      setRedraftNotice(notice);
      setIndustry(key);
      setEditingId(null);
      setRefusedId(null);
    },
    /** The kept draft's rows, after a refresh. */
    restore(kept: { rows: DraftRow[]; typed: string[]; industry: string | null }) {
      setAllRows(kept.rows);
      setTyped(kept.typed);
      setIndustry(kept.industry);
    },
    /** Save was chosen: false while a kept competency needs a name or a weight, or none is kept; opens the first row to fix. */
    checkForSave() {
      checks.saveTried();
      const [first] = Object.keys(rowErrors(rows));
      if (first) setEditingId(first);
      return !first && rows.some((row) => !row.removed) && total === 100;
    },
    view: {
      rows,
      industry,
      refusedId,
      editingId,
      removedId,
      errors: rowErrors(rows.filter((row) => checks.shows(row.id))),
      /** No competency is kept, after a save was tried. */
      emptyRubric: checks.checked && rows.every((row) => row.removed),
      /** The kept weights' total; Save is refused until it is 100 (AIV-P1-482). */
      total,
      rebalanced,
      /** A save was tried while the weights did not total 100. */
      totalRefused: checks.checked && total !== 100 && rows.some((row) => !row.removed),
      /** "Balance the others": the rows whose weight would change, while the preview asks; null otherwise. */
      balancing: balancing?.changes ?? null,
      /** With a weight to fix first, it shows that row's error instead: the others cannot be balanced around it. */
      onBalance: () => {
        const toFix = Object.entries(rowErrors(rows)).filter(([, error]) => error.weight);
        if (toFix.length === 0) return setBalancing(balanceProposal(allRows, typed));
        checks.touch(...toFix.map(([id]) => id));
        setEditingId(toFix[0]?.[0] ?? null);
      },
      onConfirmBalance: () => {
        if (balancing) setAllRows(balancing.rows);
        setBalancing(null);
      },
      onCancelBalance: () => setBalancing(null),
      /** "Kept 2 competencies you added." after an industry switch, with Undo; null otherwise. */
      industryKept: industryUndo && industryUndo.kept > 0 ? industryUndo.kept : null,
      onUndoIndustry: () => {
        if (!industryUndo) return;
        setAllRows(industryUndo.rows);
        setIndustry(industryUndo.industry);
        setIndustryUndo(null);
      },
      /** What the last redraft changed; null otherwise. */
      redraftNotice,
      onEdit: setEditingId,
      /** "Done" closes the row only when it passes: a name, and a weight from 1 to 100 (AIV-P1-482). */
      onDone: (id: string) => {
        const row = allRows.find((r) => r.id === id);
        if (row && rowError(row)) return checks.touch(id);
        setEditingId(null);
      },
      onTouch: (id: string) => checks.touch(id),
      onChange: (id: string, change: Partial<DraftCompetency>) => {
        setRebalanced(false);
        const row = allRows.find((r) => r.id === id);
        const next = row && changeRow(catalogue, row, change);
        setRefusedId(row && !next ? id : null);
        if (!next) return;
        if (change.weightPercent !== undefined) setTyped((held) => [...held.filter((t) => t !== id), id]);
        setIndustryUndo(null);
        setAllRows((current) => current.map((r) => (r.id === id ? next : r)));
      },
      /** The weight stepper (AIV-P1-698): the stepped weight holds, and the others share the rest at once. */
      onStep: (id: string, weightPercent: number) => {
        const held = [...typed.filter((t) => t !== id), id];
        setTyped(held);
        changeRows((current) => current.map((row) => (row.id === id ? { ...row, weightPercent } : row)), held);
      },
      /** "Not this industry" or "Add industry skills": the previous pack's suggestions give way to this one's, or none. */
      onIndustry: (key: string | null) => {
        setIndustry(key);
        // AIV-P1-289: the generic industry suggestion the pack replaces is hidden, so it leaves the guide too.
        changeRows((current) => {
          const next = withPack(current, pack(key));
          const shown = new Set(visibleRows(next, key).map((row) => row.id));
          return next.map((row) => (shown.has(row.id) ? row : { ...row, removed: true }));
        });
        // AIV-P1-482: what the recruiter added stays, and the switch says so, with Undo.
        const kept = allRows.filter(
          (row) => !row.removed && (row.origin === 'added_by_recruiter' || row.origin === 'domain_pack'),
        ).length;
        setIndustryUndo({ rows: allRows, industry, kept });
        setEditingId(null);
      },
      onAddFromPack: (competency: DraftCompetency) => changeRows((current) => [...current, withId(competency)]),
      /** Takes the competency out of the rubric; it stays on the page with Restore (AIV-P1-009). */
      onRemove: (id: string) => {
        changeRows((current) => current.map((row) => (row.id === id ? { ...row, removed: true } : row)));
        setRemovedId(id);
        if (editingId === id) setEditingId(null);
      },
      onRestore: (id: string) =>
        changeRows((current) => current.map((row) => (row.id === id ? { ...row, removed: false } : row))),
      onAdd: () => {
        const row = withId(blankCompetency());
        changeRows((current) => [...current, row]);
        checks.added(row.id);
        setEditingId(row.id);
      },
      onUseStarters: (type: string) =>
        setRows((current) => [...current, ...starterCompetencies(catalogue, type).map(withId)]),
    },
  };
}
