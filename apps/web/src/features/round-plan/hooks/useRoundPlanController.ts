import type { PlanRound } from '@credalent/interviews';
import { useEffect, useRef, useState, useTransition } from 'react';
import { useLeaveGuard } from '@/features/forms';
import {
  blankRound,
  canAdd,
  moveRound,
  roundControlId,
  type RoundPlanData,
  type RoundPlanView,
} from '../domain/roundPlan.ts';
import { saveFailure } from '@/features/shell/domain/saveFailure.ts';
import { saveRoundPlan } from '../services/saveRoundPlan.ts';

/**
 * The round plan editor (AIV-P2-096): the rounds as edited, saved together. Nothing is stored until Save.
 * Each round has a key of its own while it is edited, so a moved round keeps its fields and the focus follows it.
 */
// Rounds the page loaded get their place as key, the same on the server and in the browser (their ids are in the
// server HTML); only a round added here gets a new one.
const loaded = (round: PlanRound, index: number) => ({ key: `loaded-${index}`, round });
const added = (round: PlanRound) => ({ key: crypto.randomUUID(), round });

export function useRoundPlanController(data: RoundPlanData): RoundPlanView {
  const [items, setItems] = useState(() => data.rounds.map(loaded));
  const [outcome, setOutcome] = useState<RoundPlanView['outcome']>(null);
  const [stored, setStored] = useState(() => JSON.stringify(data.rounds));
  // The control to focus once the list has changed under the keyboard: a moved round's, or "Add a round". Read after
  // every render, so it lands once the moved round is in its new place.
  const focus = useRef<string | null>(null);
  const [saving, start] = useTransition();
  useEffect(() => {
    const id = focus.current;
    if (!id) return;
    focus.current = null;
    const target = document.getElementById(id);
    // A round moved to either end has that button disabled: its other move button takes the focus.
    const other = id.endsWith('-up') ? id.replace(/-up$/, '-down') : id.replace(/-down$/, '-up');
    (target instanceof HTMLButtonElement && target.disabled ? document.getElementById(other) : target)?.focus();
  });
  const change = (nextItems: typeof items) => {
    setItems(nextItems);
    setOutcome(null);
  };
  const update = (index: number, patch: Partial<PlanRound>) =>
    change(items.map((item, i) => (i === index ? { ...item, round: { ...item.round, ...patch } } : item)));
  const all = data.competencies?.map((c) => c.id) ?? [];
  const rounds = items.map((item) => item.round);
  const dirty = JSON.stringify(rounds) !== stored;
  // The job switcher's link, and every other, asks before the edits are dropped.
  const guard = useLeaveGuard(dirty);
  return {
    ...data,
    rounds,
    keys: items.map((item) => item.key),
    canAdd: data.canEdit && canAdd(rounds),
    saving,
    outcome,
    dirty,
    guard,
    onAdd: () => change([...items, added(blankRound())]),
    onRemove: (index) => {
      focus.current = roundControlId('add');
      change(items.filter((_, i) => i !== index));
    },
    onMove: (index, to) => {
      const item = items[index];
      if (item) focus.current = roundControlId(item.key, to < index ? 'up' : 'down');
      change(moveRound(items, index, to));
    },
    onName: (index, name) => update(index, { name }),
    onFormat: (index, format) => update(index, { format }),
    // "Chosen" starts from every competency of the rubric; unticking them all leaves a round that rates none.
    onTests: (index, tests) =>
      update(index, { competencyIds: tests === 'gaps' ? null : tests === 'chosen' ? all : [] }),
    onToggle: (index, competencyId, on) => {
      const ids = items[index]?.round.competencyIds ?? [];
      update(index, { competencyIds: on ? [...ids, competencyId] : ids.filter((id) => id !== competencyId) });
    },
    onSave: () =>
      start(async () => {
        try {
          const result = await saveRoundPlan(data.jobId, rounds);
          if (result === 'saved') setStored(JSON.stringify(rounds));
          setOutcome(result);
        } catch (error) {
          // A throw would reach the error page and take what was typed with it; keep it and say so.
          setOutcome(saveFailure(error));
        }
      }),
  };
}
