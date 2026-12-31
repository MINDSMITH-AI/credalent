'use client';
// Ported to the R-Rubric artboard (AIV-P1-508). Deviations from it:
// - The H1, team and location are the shared job header's (every job step has it), with the step bar and the
//   "Scoring guide" H2 the artboard does not draw; "Send to the hiring owner" and "Approve scoring guide" sit at the top
//   of this page's body, under that header, not beside the H1, and show only when there is a version to decide on.
// - Copy says "scoring guide", not "rubric" (AIV-P1-165 §15, one name per thing): "Approve scoring guide", "Send to the
//   hiring owner", "The scoring guide every candidate is scored against."
// - The competency rows draw no weight bar:
//   the shared bar is the evidence Score bar, whose fill means "backed by evidence"; a weight is not a score.
// - The first summary card leads with a Tile, not a Ring: the Ring's solid arc means backed by evidence.
// - "Target level" is the five-level LevelMeter with "Level N of 5" and its one-line meaning (AIV-P1-165), not three pips
//   and "Independent"; "Counts as evidence" is the competency's own words, not type chips: the rubric stores free text.
// - "Does not count" is the same list for every competency: no competency stores its own yet.
// - The assistant strip suggests "Compare with our last scoring guide for a similar job", not a QA-specific question.
// - Kept from before, not drawn: edit mode (a table, below 640 px a stack of cards, AIV-P1-013, AIV-P1-357), "What
//   success means", scoring definitions and the approval history in a side column, the decision panel.
// - A competency with code anchors shows "What each level looks like in code" in its details (AIV-P1-190), and one
//   suggested by Credalent says so under its name; the artboard draws neither.
// - Required skills (AIV-P1-560), which the artboard does not draw: each is listed in its competency's details with its
//   level word, mandatory or desirable and weight; the card's footer holds "Skill score: Not assessed, ...", the pin and
//   "Upgrade to version N" (a preview-confirm card, secondary so the view keeps one primary); edit mode adds a section
//   per skill under the table (DESIGN.md Forms: label above the control, one column under 640 px).
// - The version card's line ("Editing a weight creates version N", or "Edits go into version N" while one is open) and
//   "Optional review before you approve" are said only to the recruiter who edits; the summary stays in edit mode.

import { useTranslations } from '@credalent/i18n/react';
import {
  Button,
  Card,
  CardHead,
  DataTable,
  FormFooter,
  Label,
  Note,
  StatusBadge,
  StrengthMeter,
  Textarea,
} from '@credalent/ui';
import { useId, type ReactNode } from 'react';
import {
  STRENGTHS,
  weightsTotal,
  type RubricEditorView,
  type RubricView,
  type SkillUpgradeView,
} from '../domain/rubric.ts';
import { cells, type Row } from './RubricCells.tsx';
import { NeedsList, RubricSummary } from './RubricNeeds.tsx';
import { SkillsEditor, SkillsSummary } from './RubricSkills.tsx';

export type RubricState =
  { status: 'loading' } | { status: 'error'; onRetry: () => void } | { status: 'ready'; rubric: RubricView };

type Props = {
  state: RubricState;
  /** Edit mode, for admins and recruiters only (AIV-P1-013); absent for everyone else. */
  editor?: RubricEditorView | undefined;
  /** The job's hiring owner: the summary card, and who approves the new version, for the "sent" message. */
  hiringOwner?: string | null;
  /** An invited hiring owner who has not accepted yet, for the summary card. */
  invitedOwner?: string | null;
  /** "Upgrade to version N" for the skills (AIV-P1-560), for admins and recruiters when a newer catalogue applies. */
  skillUpgrade?: SkillUpgradeView | null;
  /** The decision's buttons, at the top of the page (RubricDecisionActions); absent for readers. */
  actions?: ReactNode;
  /** The assistant strip (the shared Agent), for members who can ask; absent for everyone else. */
  agent?: ReactNode;
  /**
   * Panels first in the side column: the hiring owner's approval panel (AIV-P1-014); absent for everyone else.
   */
  aside?: ReactNode;
};

/**
 * The job's rubric (AIV-P1-012): agreed competencies, what success means, scoring definitions and approval history.
 * In edit mode (AIV-P1-013) weights, levels and types change locally, and competencies can be added or removed;
 * nothing changes until the recruiter saves the draft or sends it for approval.
 * Deviations from the Rubric artboard, each asked for by AIV-P1-165: every "Level N of 5" carries a one-line meaning;
 * the intro adds "Mandatory never rejects anyone automatically."; the scoring definitions sit under a "Show scoring
 * definitions" toggle; approving goes through the preview-confirm card with a reason (RubricDecision).
 */
export function Rubric({
  state,
  editor,
  hiringOwner = null,
  invitedOwner = null,
  actions,
  agent,
  aside,
  skillUpgrade = null,
}: Props) {
  const t = useTranslations('rubric');
  const tc = useTranslations('tableCards');
  const ta = useTranslations('access');
  const tEvidence = useTranslations('evidence');
  const tForm = useTranslations('forms');
  const successId = useId();
  const rubric = state.status === 'ready' ? state.rubric : null;
  const editing = editor?.editing ? editor : null;
  const shown = editing?.competencies ?? rubric?.shown?.competencies ?? [];
  const guides = (!editing && rubric?.shown && rubric.guides[rubric.shown.version]) || {};
  // What the shown version requires (AIV-P1-560): its snapshot once approved.
  const skills = (rubric?.shown && rubric.skills?.[rubric.shown.version]) || {
    rows: [],
    catalogueVersion: null,
    libraryRevision: null,
  };
  const rows: Row[] = editing ? shown.map((c, index) => ({ ...c, id: String(index), index, editor: editing })) : [];
  const total = editing?.total ?? weightsTotal(shown);
  const columns = cells.map((column) => ({ ...column, header: t(`columns.${column.id}`) }));
  // A save that did not happen is said in the bar (AIV-P1-765); one that did, under the list.
  // Not while a retry is pending: the same failure again is then announced again.
  const failed =
    !editor || editor.pending || editor.status === 'idle' || editor.status === 'saved' || editor.status === 'sent'
      ? undefined
      : editor.status === 'saveFailed' || editor.status === 'saveForbidden'
        ? ta(editor.status)
        : t(`edit.${editor.status}`);
  // "Draft saved" goes once something is changed again: the bar then says "Unsaved changes".
  const done = editor?.status === 'sent' || (editor?.status === 'saved' && !(editor.editing && editor.dirty));
  const message = editor && done && (
    <output className="mx-5 mb-5 block">
      <Note>
        {editor.status === 'saved'
          ? t('edit.saved')
          : hiringOwner
            ? t('edit.sent', { name: hiringOwner })
            : t('edit.sentNoOwner')}
      </Note>
    </output>
  );
  // The state of the version the list shows, beside "What the job needs".
  const shownState = rubric?.history.find((h) => h.version === rubric.shown?.version)?.status;
  const open = rubric?.review ?? rubric?.approvable;
  // An edit goes into the open version, or else makes the next number after every version so far.
  const next = Math.max(rubric?.shown?.version ?? 0, ...(rubric?.history.map((h) => h.version) ?? [])) + 1;

  return (
    <div className="flex flex-col gap-6">
      {actions && <div className="flex flex-wrap justify-end gap-2">{actions}</div>}
      {agent}
      {/* Kept in edit mode, so the version an edit makes is said before saving (AIV-P1-508 scenario 3). */}
      {rubric?.shown && (
        <RubricSummary
          competencies={shown}
          version={rubric.shown.version}
          editsVersion={open ? { version: open.version, open: true } : { version: next, open: false }}
          hiringOwner={hiringOwner}
          invitedOwner={invitedOwner}
          forRecruiter={Boolean(editor)}
        />
      )}
      <div className="flex flex-wrap items-start gap-6">
        <Card as="section" flush className="min-w-0 flex-[8_1_600px]">
          <CardHead
            level={2}
            title={t('needs')}
            action={
              <div className="flex flex-wrap items-center gap-3">
                {shownState && !editing && (
                  <StatusBadge
                    status={shownState === 'approved' ? 'supported' : 'needsValidation'}
                    label={t(`state.${shownState}`)}
                  />
                )}
                {editor && !editing && rubric?.edit && <Button onClick={editor.onStart}>{t('edit.start')}</Button>}
              </div>
            }
          />
          {editing ? (
            <DataTable
              caption={t('tableCaption')}
              columns={columns}
              stackBelow={{
                title: 'competency',
                action: 'actions',
                sortLabel: tc('sortLabel'),
                ascendingLabel: tc('ascending'),
                descendingLabel: tc('descending'),
              }}
              rows={rows}
              getRowId={(c) => c.id}
              emptyMessage={t('noRubric')}
            />
          ) : (
            <NeedsList state={state} competencies={shown} guides={guides} skills={skills.rows} />
          )}
          {editing ? (
            <SkillsEditor editor={editing} />
          ) : (
            shown.length > 0 && <SkillsSummary skills={skills} upgrade={skillUpgrade} />
          )}
          {(shown.length > 0 || editing) && (
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-6 py-4">
              <StatusBadge
                status={total === 100 ? 'supported' : 'needsValidation'}
                label={total === 100 ? t('weightsTotal', { total }) : t('edit.weightsWrong', { total })}
              />
              {editing && (
                <>
                  <Button onClick={editing.onAdd}>{t('edit.add')}</Button>
                  {/* The page's bottom bar (AIV-P1-761): Cancel, Save, and the send for approval where email is on. */}
                  <FormFooter
                    error={failed}
                    unsaved={editing.dirty ? tForm('unsaved') : undefined}
                    cancel={
                      <Button variant="ghost" onClick={editing.onCancel}>
                        {t('edit.cancel')}
                      </Button>
                    }
                    secondary={
                      editing.onSend && (
                        <Button variant="secondary" disabled={!editing.canSave} onClick={editing.onSave}>
                          {tForm('save')}
                        </Button>
                      )
                    }
                    main={
                      editing.onSend ? (
                        <Button variant="primary" disabled={!editing.canSave} onClick={editing.onSend}>
                          {t('edit.send')}
                        </Button>
                      ) : (
                        <Button variant="primary" disabled={!editing.canSave} onClick={editing.onSave}>
                          {tForm('save')}
                        </Button>
                      )
                    }
                  />
                </>
              )}
            </div>
          )}
          {message}
        </Card>
        {rubric && (
          <div className="flex min-w-0 flex-[4_1_320px] flex-col gap-6">
            {aside}
            <Card title={editing ? undefined : t('success')} level={2}>
              {editing ? (
                <div className="flex flex-col gap-2">
                  <Label htmlFor={successId} className="text-card">
                    {t('success')}
                  </Label>
                  <Textarea
                    id={successId}
                    value={editing.successStatement}
                    maxLength={2000}
                    onChange={(e) => editing.onSuccessStatement(e.target.value)}
                  />
                </div>
              ) : (
                <p className="text-text-2">{rubric.shown?.successStatement || t('successEmpty')}</p>
              )}
            </Card>
            <Card title={t('scoring')} level={2}>
              {/* Collapsed until asked for (AIV-P1-165); the summary takes focus and opens with Enter or Space. */}
              <details>
                <summary className="min-h-11 cursor-pointer py-2 font-bold pointer-coarse:min-h-11">
                  {t('showScoring')}
                </summary>
                <dl className="mt-2 flex flex-col gap-3">
                  {STRENGTHS.map((s) => (
                    <div key={s} className="flex flex-col gap-1">
                      <dt>
                        <StrengthMeter strength={s} label={tEvidence(`strength.${s}`)} />
                      </dt>
                      <dd className="text-meta text-text-2">{t(`strengthMeaning.${s}`)}</dd>
                    </div>
                  ))}
                </dl>
              </details>
            </Card>
            <Card title={t('approval')} level={2}>
              <ol className="flex flex-col">
                {rubric.history.map((h) => (
                  <li key={h.version} className="flex flex-col gap-1 border-border py-3 first:pt-0 not-first:border-t">
                    <span className="font-bold">
                      {h.approved
                        ? t(h.approved.by ? 'versionApprovedBy' : 'versionApproved', {
                            version: h.version,
                            date: h.approved.at,
                            name: h.approved.by ?? '',
                          })
                        : t('version', { version: h.version, status: t(`status.${h.status}`) })}
                    </span>
                    {!h.approved && h.note && (
                      <span className="text-meta text-text-2">
                        {/* Two lines on screen, one sentence when read: "Version 2, draft · note". */}
                        <span className="sr-only">{t('separator')}</span>
                        {h.note}
                      </span>
                    )}
                    {h.returnNote && (
                      <span className="text-meta text-text-2">{t('returnNote', { note: h.returnNote })}</span>
                    )}
                  </li>
                ))}
              </ol>
              {/* While a version is open an edit goes into it, as the version card says (AIV-P1-781). */}
              {!open && <p className="mt-3 text-meta text-text-2">{t('editNote')}</p>}
            </Card>
          </div>
        )}
      </div>
    </div>
  );
}
