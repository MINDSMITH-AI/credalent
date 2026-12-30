'use client';

import { useTranslations } from '@credalent/i18n/react';
import { Button, CheckIcon, Dialog, DialogFooter, Field, RadioGroup, StatusBadge, Textarea } from '@credalent/ui';
import type { MouseEvent } from 'react';
import { BOTH_STAND, type ContradictionPair, type ContradictionView } from '../domain/contradictions.ts';
import { SourceChipLink } from './SourceChipLink.tsx';
import { Standing } from './Standing.tsx';

// AIV-P2-063: a flagged contradiction's two sources on the competency's card, and "Resolve" in the shared Dialog. No
// artboard draws either (deviation listed in EvidenceCards.tsx). Nothing is highlighted: a disputed source backs
// nothing (AGENTS.md 1.6).

const SIDES = ['a', 'b'] as const;

export function Contradiction({
  pair,
  onResolve,
}: {
  pair: ContradictionPair;
  /** "Resolve" on an open pair; absent, the member may not resolve. */
  onResolve: ((comparisonId: string, event: MouseEvent<HTMLElement>) => void) | undefined;
}) {
  const t = useTranslations('candidateProfile.flagged');
  // No landmark: two pairs on one page would be two regions with one name; the status line below names the panel.
  return (
    <div className="flex max-w-[72ch] flex-col gap-2">
      {/* A status travels with an icon and its words (DESIGN.md). */}
      {pair.resolved ? (
        <p className="inline-flex items-center gap-2 text-body text-text">
          <CheckIcon />
          {t('checked')}
        </p>
      ) : (
        <>
          <div>
            <StatusBadge status="contradiction" label={t('title')} />
          </div>
          <p className="text-meta text-text-2">{t(`effect.${pair.effect}`)}</p>
        </>
      )}
      <ul className="flex flex-col gap-2 border-s-2 border-border-strong ps-3">
        {pair.sides.map((side, i) => (
          <li key={side.itemId} className="flex flex-col gap-1">
            <p className="text-body text-text">
              <span className="font-bold">{t(`side.${SIDES[i] ?? 'a'}`)}</span> {side.excerpt}
            </p>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <Standing strength={side.strength} provenance={side.provenance} />
              {pair.resolved && <span className="text-meta text-text-2">{t(side.stands ? 'stands' : 'setAside')}</span>}
            </div>
            <ul className="flex flex-wrap gap-x-5 gap-y-2 font-mono text-meta text-text-2">
              {side.sources.map((chip) => (
                <li key={chip.key}>
                  <SourceChipLink chip={chip} />
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
      {!pair.resolved && onResolve && (
        <div>
          <Button size="compact" aria-haspopup="dialog" onClick={(event) => onResolve(pair.comparisonId, event)}>
            {t('resolve')}
          </Button>
        </div>
      )}
    </div>
  );
}

/** The one "Resolve" dialog of a view; the owner returns focus to its button in `onCloseAutoFocus`. */
export function ContradictionDialog({
  view,
  pairs,
  onCloseAutoFocus,
}: {
  view: ContradictionView;
  pairs: readonly ContradictionPair[];
  onCloseAutoFocus: (event: Event) => void;
}) {
  const t = useTranslations('candidateProfile.flagged');
  const { openId, form } = view;
  const pair = pairs.find((p) => p.comparisonId === openId);
  return (
    <Dialog
      open={openId !== null}
      onOpenChange={(next) => openId && view.onOpenChange(openId, next)}
      onCloseAutoFocus={onCloseAutoFocus}
      title={t('dialog.title')}
      closeLabel={t('dialog.close')}
      closeDisabled={view.pending}
    >
      <form
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (view.ready) view.onConfirm();
        }}
      >
        <RadioGroup
          legend={t('dialog.legend')}
          required
          options={[
            ...(pair?.sides ?? []).map((side, i) => ({
              value: side.itemId,
              label: `${t(`side.${SIDES[i] ?? 'a'}`)}: ${side.sources[0] && 'text' in side.sources[0] ? side.sources[0].text : side.excerpt}`,
            })),
            { value: BOTH_STAND, label: t('dialog.both') },
          ]}
          value={form.standing}
          onValueChange={(standing) => view.onChange({ ...form, standing })}
        />
        <Field label={t('dialog.note')}>
          {(control) => (
            <Textarea
              {...control}
              required
              maxLength={1000}
              rows={3}
              value={form.note}
              onChange={(event) => view.onChange({ ...form, note: event.target.value })}
            />
          )}
        </Field>
        <Field label={t('dialog.limit')}>
          {(control) => (
            <Textarea
              {...control}
              required
              maxLength={500}
              rows={2}
              value={form.limit}
              onChange={(event) => view.onChange({ ...form, limit: event.target.value })}
            />
          )}
        </Field>
        <DialogFooter
          cancel={
            <Button type="button" onClick={() => openId && view.onOpenChange(openId, false)} disabled={view.pending}>
              {t('dialog.cancel')}
            </Button>
          }
          main={
            <Button type="submit" variant="primary" disabled={view.pending || !view.ready}>
              {view.pending ? t('dialog.confirming') : t('dialog.confirm')}
            </Button>
          }
        >
          {view.failed && (
            <p role="alert" className="w-full text-meta font-bold text-err-text">
              {t('dialog.failed')}
            </p>
          )}
        </DialogFooter>
      </form>
    </Dialog>
  );
}
