import { useState, useTransition } from 'react';
import { nameKey, type CatalogueContent } from '@credalent/jobs';
import { saveFailure } from '@/features/shell/domain/saveFailure.ts';
import {
  balanced,
  balanceProposal,
  blankCompetency,
  catalogueChoices,
  changeRow,
  descriptionMarks,
  isSuggestion,
  morePackCompetencies,
  packCompetencies,
  rowError,
  rowErrors,
  redraftChange,
  rubricJson,
  skillsJson,
  tagsFor,
  starterCompetencies,
  visibleRows,
  weightsTotal,
  withPack,
  type DraftCompetency,
  type KeptDraft,
  type DraftResult,
  type DraftRow,
  type RedraftChange,
  type SkillOption,
  type SkillTag,
} from '../domain/draft.ts';
import { draftCompetencies } from '../services/draftCompetencies.ts';
import { fileSkillForReview } from '../services/fileSkill.ts';
import { duplicateRubric } from '../services/duplicateRubric.ts';
import { startFromTemplate } from '../services/startFromTemplate.ts';

const withId = (c: DraftCompetency): DraftRow => ({ ...c, id: crypto.randomUUID(), removed: false });
/** A drafted or pack row as the draft first shows it: a suggestion starts unticked, out of the rubric (AIV-P1-289). */
const offered = (c: DraftCompetency): DraftRow => ({ ...withId(c), removed: isSuggestion(c) });

/**
 * Steps 2 and 3 of Add a job: drafts competencies and suggestions from step 1's form, holds the rows the recruiter
 * keeps, edits, removes or restores, with the chosen industry's pack suggestions (AIV-P1-064), and checks them before
 * "Save job and rubric" posts them (AIV-P1-010). Nothing is saved here: the rows live in the page until that save, and
 * stay when it fails. `catalogue` is the published version the page read; pack rows record its version.
 */
export function useCompetencyDraftController(
  catalogue: CatalogueContent,
  skillOptions: readonly SkillOption[] = [],
  /** Told each draft's answer, for what it read from the description (AIV-P1-670). */
  onResult?: (result: DraftResult) => void,
) {
  const [result, setResult] = useState<DraftResult>({ status: 'idle' });
  const [allRows, setAllRows] = useState<DraftRow[]>([]);
  // The rows whose weight the recruiter typed, latest last: they stay as typed while the others rebalance.
  const [typed, setTyped] = useState<string[]>([]);
  // "Kept 2 competencies you added." with Undo, after an industry switch (AIV-P1-482); any other change ends it.
  const [industryUndo, setIndustryUndo] = useState<{ rows: DraftRow[]; industry: string | null; kept: number } | null>(
    null,
  );
  // A tick, removal or new row keeps the kept rows' weights at 100, holding the typed ones (AIV-P1-289); a typed weight
  // changes only its own row (AIV-P1-482).
  const setRows = (next: (current: DraftRow[]) => DraftRow[], held: readonly string[] = typed) => {
    setRebalanced(false);
    setIndustryUndo(null);
    setRedraftNotice(null);
    setAllRows((current) => balanced(next(current), held));
  };
  const [rebalanced, setRebalanced] = useState(false);
  // The recruiter's own change to the list: says so when it moved a weight that was already there (AIV-P1-E23).
  const changeRows = (next: (current: DraftRow[]) => DraftRow[]) => {
    const after = balanced(next(allRows), typed);
    setRows(next);
    setRebalanced(
      after.some(
        (row) =>
          !row.removed &&
          allRows.some((was) => was.id === row.id && !was.removed && was.weightPercent !== row.weightPercent),
      ),
    );
  };
  const [industry, setIndustry] = useState<string | null>(null);
  // The skills under each competency (AIV-P1-560, AIV-P1-670): the description's, then the recruiter's additions and removals.
  const [tags, setTags] = useState<SkillTag[]>([]);
  // A competency named as a regional hint the recruiter tried to make mandatory, until the next accepted change.
  const [refusedId, setRefusedId] = useState<string | null>(null);
  const rows = visibleRows(allRows, industry);
  const drafted = result.status === 'drafted' ? result : null;
  const pack = (key: string | null) =>
    key && drafted ? packCompetencies(catalogue, key, drafted.jobType).map(offered) : [];
  const [editingId, setEditingId] = useState<string | null>(null);
  // Reading a description and copying an earlier job are each a wait; "Your description" loads only for the first (AIV-P1-697).
  const [reading, startReading] = useTransition();
  const [copyPending, startCopy] = useTransition();
  const drafting = reading || copyPending;
  const [removedId, setRemovedId] = useState<string | null>(null);
  // Field errors show once a save was tried, and follow the edits from then on; for a row, once its Done was refused.
  const [checked, setChecked] = useState(false);
  const [doneTried, setDoneTried] = useState<ReadonlySet<string>>(() => new Set());
  // Rows added since the last save try: no error until they are left or saved.
  const [untouched, setUntouched] = useState<ReadonlySet<string>>(() => new Set());
  const touch = (id: string) => setDoneTried((tried) => new Set(tried).add(id));
  // "Balance the others": the proposed weights, until the recruiter confirms or keeps hers (AIV-P1-482).
  const [balancing, setBalancing] = useState<ReturnType<typeof balanceProposal> | null>(null);
  // "Copy competencies from an earlier job" over rows already on the page asks first (AIV-P1-482).
  const [copying, setCopying] = useState<{ jobId: string; from: string; title: string; template: boolean } | null>(
    null,
  );
  // The form read by "Draft competencies" while the preview asks before replacing the rows on the page.
  const [redraft, setRedraft] = useState<FormData | null>(null);
  // "This draft has 9 competencies (was 10)": what a redraft changed, until the next edit (AIV-P1-485).
  const [redraftNotice, setRedraftNotice] = useState<RedraftChange | null>(null);
  // "Add industry skills" or "Not this industry" is open: the industries to choose from show.
  const [industriesOpen, setIndustriesOpen] = useState(false);
  // The description the shown draft was read from (AIV-P1-697): the left column marks what became each competency in it.
  const [draftedText, setDraftedText] = useState('');
  const runDraft = (data: FormData, replacing: readonly DraftRow[] = []) =>
    startReading(async () => {
      let next: DraftResult;
      try {
        next = await draftCompetencies(data);
      } catch (error) {
        // A throw would reach the error boundary and take the rows with it.
        next = { status: saveFailure(error) };
      }
      setResult(next);
      onResult?.(next);
      setIndustryUndo(null);
      if (next.status === 'drafted') {
        const posted = data.get('description');
        setDraftedText(typeof posted === 'string' ? posted.trim() : '');
        const key = next.industry?.key ?? null;
        const suggested = key ? packCompetencies(catalogue, key, next.jobType).map(offered) : [];
        setTyped([]);
        const fresh = withPack(next.competencies.map(offered), suggested);
        setTags(tagsFor(fresh, next.skills ?? []));
        setRows(() => fresh, []);
        setRedraftNotice(
          replacing.length
            ? redraftChange(
                replacing.filter((row) => !row.removed),
                next.competencies,
              )
            : null,
        );
        setIndustry(key);
        setEditingId(null);
        setRefusedId(null);
      }
    });
  // `template`: a role template's competencies (AIV-P1-559) instead of an earlier job's; the rows are a draft either way.
  const runCopy = (jobId: string, from: string, template = false) =>
    startCopy(async () => {
      let copied: { rows: DraftCompetency[]; skipped: number } | null;
      try {
        if (template) {
          const found = await startFromTemplate(jobId);
          copied = found && { rows: found.competencies, skipped: found.skipped };
        } else {
          const earlier = await duplicateRubric(jobId);
          copied = earlier && { rows: earlier, skipped: 0 };
        }
      } catch (error) {
        const failure = saveFailure(error);
        return setResult({ status: failure === 'saveForbidden' ? failure : 'copyFailed' });
      }
      if (!copied) return setResult({ status: 'copyFailed' });
      setTyped([]);
      setRows(() => copied.rows.map(withId), []);
      setIndustry(null);
      setEditingId(null);
      setResult({ status: 'copied', from, ...(template && { template: true as const, skipped: copied.skipped }) });
    });
  const total = weightsTotal(rows);
  return {
    result,
    rows,
    industry,
    /** The industries to choose from, in catalogue order. */
    ...catalogueChoices(catalogue),
    /** "More from this pack", each with Add. */
    more: industry && drafted ? morePackCompetencies(catalogue, industry, drafted.jobType, allRows) : [],
    refusedId,
    editingId,
    removedId,
    drafting,
    /** A description is being drafted from: "Your description" shows its loading state (AIV-P1-697). */
    reading,
    errors: rowErrors(rows.filter((row) => doneTried.has(row.id) || (checked && !untouched.has(row.id)))),
    /** No competency is kept, after a save was tried. */
    emptyRubric: checked && rows.every((row) => row.removed),
    /** The kept weights' total; Save is refused until it is 100 (AIV-P1-482). */
    total,
    rebalanced,
    /** A save was tried while the weights did not total 100. */
    totalRefused: checked && total !== 100 && rows.some((row) => !row.removed),
    /** "Balance the others": the rows whose weight would change, while the preview asks; null otherwise. */
    balancing: balancing?.changes ?? null,
    /** With a weight to fix first, it shows that row's error instead: the others cannot be balanced around it. */
    onBalance: () => {
      const toFix = Object.entries(rowErrors(rows)).filter(([, error]) => error.weight);
      if (toFix.length === 0) return setBalancing(balanceProposal(allRows, typed));
      setDoneTried((tried) => new Set([...tried, ...toFix.map(([id]) => id)]));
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
    /** The kept competencies as the save posts them. */
    rubric: rubricJson(rows),
    /** The drafted description with each kept competency's number and the span it cites (AIV-P1-697); empty text when none. */
    description: { text: drafted ? draftedText : '', ...descriptionMarks(drafted ? draftedText : '', rows) },
    /**
     * The skill tags under each competency, as the save posts them (AIV-P1-670): each competency's group, a skill under every
     * competency it serves, and the suggestions to pick (AIV-P1-696).
     * shortcut: not kept through a refresh (the kept draft holds competencies only), so a refresh drops the tags; add
     * them to the kept draft's schema when recruiters reload mid-draft.
     */
    skills: {
      forRow: (rowId: string) => tags.filter((tag) => tag.rowId === rowId),
      json: skillsJson(
        tags,
        rows.filter((row) => !row.removed),
      ),
      forReview: drafted?.skillsForReview ?? 0,
      onRemove: (rowId: string, name: string) =>
        setTags((now) => now.filter((tag) => !(tag.rowId === rowId && tag.name === name))),
      /** A name the catalogue has becomes its skill; any other is filed for the operator's review and shown as a tag. */
      onAdd: (rowId: string, entered: string) => {
        const name = entered.trim();
        if (!name || tags.some((tag) => tag.rowId === rowId && !tag.suggested && nameKey(tag.name) === nameKey(name)))
          return;
        // The same name offered as a suggestion here is that pick.
        setTags((now) => now.filter((tag) => !(tag.rowId === rowId && nameKey(tag.name) === nameKey(name))));
        const known = skillOptions.find((skill) => skill.names.some((n) => nameKey(n) === nameKey(name)));
        if (known) return setTags((now) => [...now, { rowId, key: known.key, source: 'platform', name: known.name }]);
        setTags((now) => [...now, { rowId, key: null, source: 'platform', name }]);
        void fileSkillForReview(name).catch(() => undefined);
      },
      /** A suggested skill the recruiter picks joins the competency's group (AIV-P1-696); one the catalogue lacks is filed for review. */
      onPick: (rowId: string, name: string) => {
        const picked = tags.find((tag) => tag.rowId === rowId && tag.suggested && tag.name === name);
        if (!picked) return;
        const { suggested: _offered, ...kept } = picked;
        setTags((now) => now.map((tag) => (tag === picked ? kept : tag)));
        if (picked.key === null) void fileSkillForReview(name).catch(() => undefined);
      },
    },
    /**
     * A new draft replaces the rows; a failed one keeps what the recruiter already has. With rows on the page it asks
     * first (AGENTS.md 1.5): the preview lists what would be replaced.
     */
    onDraft: (form: HTMLFormElement) => {
      const data = new FormData(form);
      if (rows.length) setRedraft(data);
      else runDraft(data);
    },
    /** The names of the kept competencies a re-draft would replace, while its preview is open; null otherwise. */
    replacing: redraft ? rows.filter((row) => !row.removed).map((row) => row.name) : null,
    onConfirmRedraft: () => {
      if (redraft) runDraft(redraft, rows);
      setRedraft(null);
    },
    onCancelRedraft: () => setRedraft(null),
    /** What the last redraft changed; null otherwise. */
    redraftNotice,
    /**
     * "Copy competencies from an earlier job" (AIV-P1-165): that job's competencies become the rows, each the recruiter's
     * own from here on. Over rows already on the page it asks first (AIV-P1-482). `from` is the job as listed.
     */
    onDuplicate: (jobId: string, from: string, title: string) => {
      if (rows.some((row) => !row.removed)) setCopying({ jobId, from, title, template: false });
      else runCopy(jobId, from);
    },
    /** "Start from a template" (AIV-P1-559): as `onDuplicate`, with a role template's competencies. */
    onTemplate: (templateId: string, name: string) => {
      if (rows.some((row) => !row.removed)) setCopying({ jobId: templateId, from: name, title: name, template: true });
      else runCopy(templateId, name, true);
    },
    /** The copy waiting for "Replace", with the competencies it would replace; null when none waits. */
    copying: copying && { title: copying.title, count: rows.filter((row) => !row.removed).length },
    onConfirmCopy: () => {
      if (copying) runCopy(copying.jobId, copying.from, copying.template);
      setCopying(null);
    },
    onCancelCopy: () => setCopying(null),
    industriesOpen,
    onToggleIndustries: () => setIndustriesOpen((open) => !open),
    /**
     * Save was chosen: false blocks it while a kept competency needs a name or a weight, or none is kept, and opens the
     * first row to fix. A save shows its own field errors, not the last draft's.
     */
    onSaving: () => {
      setResult((current) => (current.status === 'invalid' ? { status: 'idle' } : current));
      setChecked(true);
      setUntouched(new Set());
      const [first] = Object.keys(rowErrors(rows));
      if (first) setEditingId(first);
      return !first && rows.some((row) => !row.removed) && total === 100;
    },
    onEdit: setEditingId,
    /** "Done" closes the row only when it passes: a name, and a weight from 1 to 100 (AIV-P1-482). */
    onDone: (id: string) => {
      const row = allRows.find((r) => r.id === id);
      if (row && rowError(row)) return touch(id);
      setEditingId(null);
    },
    onTouch: touch,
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
      setUntouched((ids) => new Set(ids).add(row.id));
      setEditingId(row.id);
    },
    /** What the kept draft holds of the rows (AIV-P1-481). */
    kept: {
      rows: allRows,
      typed,
      industry,
      drafted: drafted && {
        jobType: drafted.jobType,
        industry: drafted.industry,
        leftOutNonSkill: drafted.leftOutNonSkill,
        leftOutLine: drafted.leftOutLine,
        guardNotes: drafted.guardNotes,
      },
      copiedFrom: result.status === 'copied' ? result.from : null,
    } satisfies Omit<KeptDraft, 'values'>,
    /** The kept draft's rows, after a refresh, and the description it was drafted from (AIV-P1-697). */
    restore: (kept: KeptDraft) => {
      setAllRows(kept.rows);
      setDraftedText(kept.values.description.trim());
      setTyped(kept.typed);
      setIndustry(kept.industry);
      setResult(
        kept.drafted
          ? { status: 'drafted', competencies: kept.rows, ...kept.drafted }
          : kept.copiedFrom
            ? { status: 'copied', from: kept.copiedFrom }
            : { status: 'idle' },
      );
    },
    onUseStarters: (jobType: string) =>
      setRows((current) => [...current, ...starterCompetencies(catalogue, jobType).map(withId)]),
  };
}
