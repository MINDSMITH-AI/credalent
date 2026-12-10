import { useTranslations } from '@credalent/i18n/react';
import { ArrowDownIcon, ArrowUpIcon, Button, CheckIcon, Input, Label, Tooltip } from '@credalent/ui';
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
 * One radio of "Your view of <name>": icon only, its word in the shared Tooltip and the `aria-label` (owner's word,
 * 10 Dec 2026). A native radio, so arrow keys move and select, and the label draws the 40 px target and the focus ring.
 */
function ViewChoice({
  view,
  name,
  checked,
  onChoose,
  onKey,
}: {
  view: View;
  name: string;
  checked: boolean;
  onChoose: (view: View) => void;
  onKey: (arrow: boolean) => void;
}) {
  const t = useTranslations('calibrate.views');
  return (
    <Tooltip content={t(view)}>
      <label className="grid size-10 cursor-pointer place-items-center rounded-control border border-border-strong bg-surface text-text transition-colors duration-120 ease-case pointer-coarse:size-11 motion-reduce:transition-none hover:bg-surface-subtle has-checked:border-action has-checked:bg-action has-checked:text-on-action has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-focus">
        <input
          type="radio"
          name={name}
          value={view}
          checked={checked}
          aria-label={t(view)}
          className="sr-only"
          onKeyDown={(event) => onKey(event.key.startsWith('Arrow'))}
          onChange={() => onChoose(view)}
        />
        {ICONS[view]}
      </label>
    </Tooltip>
  );
}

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
  focusReason: unknown;
  onChoose: (view: View, focus: boolean) => void;
  onReason: (text: string) => void;
  onLeave: () => void;
  onRetry: () => void;
}) {
  const t = useTranslations('calibrate');
  const name = card.name ?? t('unnamed');
  const reasonId = useId();
  const errorId = useId();
  const input = useRef<HTMLInputElement>(null);
  const arrow = useRef(false);
  useEffect(() => {
    if (focusReason) input.current?.focus();
  }, [focusReason]);
  const { view } = state;
  // select: higher or lower, in the field's label and error
  const direction = view === 'higher' ? 'higher' : 'lower';
  return (
    <li className="flex flex-wrap items-center gap-x-5 gap-y-2.5 border-t border-border px-5 py-4">
      <span className="w-7 font-semibold text-text-2 tabular-nums">{t('rank', { rank: card.rank })}</span>
      <div className="min-w-0 flex-[1_1_16rem]">
        <p className="font-semibold text-text">
          {name} <span className="font-normal text-text-2 tabular-nums">{t('score', { score: card.backedScore })}</span>
        </p>
        {card.reason && (
          <p className="text-meta text-text-2">
            {t(card.reason.claim ? 'reason.claim' : 'reason.backed', {
              competency: card.reason.competency,
              level: card.reason.level,
            })}
          </p>
        )}
        {view && (
          <p className="mt-1 inline-flex items-center gap-1.5 text-meta font-semibold text-text">
            <span aria-hidden="true">{ICONS[view]}</span>
            {t('yourView', { view: t(`views.${view}`) })}
          </p>
        )}
      </div>
      <fieldset role="radiogroup" aria-label={t('group', { name })} className="flex min-w-0 gap-1.5">
        {VIEWS.map((v) => (
          <ViewChoice
            key={v}
            view={v}
            name={`view-${card.candidateId}`}
            checked={view === v}
            onKey={(isArrow) => {
              arrow.current = isArrow;
            }}
            onChoose={(chosen) => {
              const keepFocus = arrow.current;
              arrow.current = false;
              onChoose(chosen, !keepFocus);
            }}
          />
        ))}
      </fieldset>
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
              {t('needsReason', { name, direction })}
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
