import { useTranslations } from '@credalent/i18n/react';
import { ArrowDownIcon, ArrowUpIcon, Button, CheckIcon, IconRadioGroup, Input, Label } from '@credalent/ui';
import { useEffect, useRef, useId, type ReactNode } from 'react';
import {
  needsReason,
  REASON_MAX,
  VIEWS,
  type CalibrateCard as Card,
  type CardState,
  type View,
} from '../domain/calibrate.ts';

const ICONS: Record<View, ReactNode> = {
  agree: <CheckIcon />,
  higher: <ArrowUpIcon />,
  lower: <ArrowDownIcon />,
};

/**
 * One of the six (Calibrate artboard): rank, "name · backed score N", the ranking's one-line reason, and the radio
 * group with the required reason field for higher or lower. Deviations: icon-only radios with tooltips, and the chosen
 * view in words under the summary (owner's word, 10 Dec 2026); the summary is text, not the ranking's link to the profile.
 */
export function CalibrateCard({
  card,
  state,
  focusReason,
  onChoose,
  onReason,
  onLeave,
  onRetry,
}: {
  card: Card;
  state: CardState;
  focusReason: { candidateId: string } | null;
  onChoose: (view: View, focus: boolean) => void;
  onReason: (text: string) => void;
  onLeave: () => void;
  onRetry: () => void;
}) {
  const t = useTranslations('calibrate');
  const tp = useTranslations('proficiency');
  const name = card.name ?? t('unnamed');
  const reasonId = useId();
  const errorId = useId();
  const input = useRef<HTMLInputElement>(null);
  const arrow = useRef(false);
  const row = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (focusReason) input.current?.focus();
  }, [focusReason]);
  const { view } = state;
  // select: higher or lower, in the field's label and error
  const direction = view === 'higher' ? 'higher' : 'lower';
  // "Your view" states what the server holds: not a choice still waiting for its required reason (AIV-P1-488).
  const stored = state.status === 'saved' || (view === card.view && state.text === card.text);
  return (
    <li ref={row} className="flex flex-wrap items-center gap-x-5 gap-y-2.5 border-t border-border px-5 py-4">
      <span className="w-7 font-bold text-text-2 tabular-nums">{t('rank', { rank: card.rank })}</span>
      <div className="min-w-0 flex-[1_1_16rem]">
        <p className="font-bold text-text">
          {name} <span className="font-normal text-text-2 tabular-nums">{t('score', { score: card.backedScore })}</span>
        </p>
        {card.reason && (
          <p className="text-meta text-text-2">
            {t(card.reason.claim ? 'reason.claim' : 'reason.backed', {
              competency: card.reason.competency,
              level: tp('level', { level: card.reason.level }),
            })}
          </p>
        )}
        {view && stored && (
          <p className="mt-1 inline-flex items-center gap-1.5 text-meta font-bold text-text">
            <span aria-hidden="true">{ICONS[view]}</span>
            {t('yourView', { view: t(`views.${view}`) })}
          </p>
        )}
      </div>
      <IconRadioGroup
        legend={t('group', { name })}
        value={view ?? ''}
        options={VIEWS.map((v) => ({ value: v, label: ICONS[v], word: t(`views.${v}`) }))}
        onValueChange={(chosen) => {
          const keepFocus = arrow.current;
          arrow.current = false;
          onChoose(chosen as View, !keepFocus);
        }}
        onOptionKeyDown={(key) => {
          arrow.current = key.startsWith('Arrow');
        }}
        // Focus moving on inside the card (to its reason field, or to another radio) is not leaving it.
        onOptionBlur={(to) => !(to instanceof Node && row.current?.contains(to)) && onLeave()}
      />
      {needsReason(view) && (
        <div className="flex flex-[1_1_100%] flex-col gap-1.5">
          <Label htmlFor={reasonId}>{t('reasonLabel', { name, direction })}</Label>
          <Input
            ref={input}
            id={reasonId}
            value={state.text}
            maxLength={REASON_MAX}
            aria-invalid={state.status === 'needsReason' || undefined}
            aria-describedby={state.status === 'needsReason' ? errorId : undefined}
            onChange={(event) => onReason(event.target.value)}
            onBlur={onLeave}
          />
          {state.status === 'needsReason' && (
            <p id={errorId} className="text-meta text-err-text">
              {t('reasonLabel', { name, direction })}
            </p>
          )}
        </div>
      )}
      <div className="flex flex-[1_1_100%] flex-wrap items-center gap-2">
        {state.status === 'failed' && (
          <>
            <p role="alert" className="text-meta text-err-text">
              {t('failed')}
            </p>
            <Button size="compact" onClick={onRetry}>
              {t('retry')}
            </Button>
          </>
        )}
        <output className="text-meta text-text-2">{state.status === 'saved' ? t('saved') : ''}</output>
      </div>
    </li>
  );
}
