import { useTranslations } from '@credalent/i18n/react';
import { ButtonRow, Button, Card, Select } from '@credalent/ui';
import { useEffect, useRef } from 'react';
import type { HandOverCard as HandOverData, HandOverInput } from '../domain/members.ts';

export type HandOverCardProps = {
  card: HandOverData;
  /** The owner opened "Choose a new owner". */
  choosing: boolean;
  onChoosing: (open: boolean) => void;
  /** The admin picked in the list: the first one until the owner picks another, or once the one picked is gone. */
  selected: string;
  onSelect: (userId: string) => void;
  pending: boolean;
  /** The last step did not go through; nothing was changed. */
  failed: boolean;
  onSend: (input: HandOverInput) => void;
};

/**
 * "Hand over the workspace" (AIV-P2-206, R-Roles artboard): the owner chooses an admin and asks them; nothing changes
 * until that admin says yes, and the old owner can undo it for 7 days. Deviations from the artboard, which draws only
 * the owner choosing: the waiting, ended, asked-admin and undo states (the ticket's Gherkin), the new owner waiting out
 * the old owner's undo, "no admin to ask", and the failure line. It sits under "Side by side" on the Roles page (AIV-P2-208).
 */
export function HandOverCard({
  card,
  choosing,
  onChoosing,
  selected,
  onSelect,
  pending,
  failed,
  onSend,
}: HandOverCardProps) {
  const t = useTranslations('members.handOver');
  const { step, person } = card;
  const name = { name: person ?? t('someone') };
  const chosen = card.admins.find((a) => a.value === selected);
  const mayChoose = step === 'choose' || step === 'ended';
  // "Choose a new owner" leaves the page when pressed: the keyboard goes on to the list it opened.
  const chooser = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (choosing) chooser.current?.querySelector<HTMLElement>('[role="combobox"]')?.focus();
  }, [choosing]);
  return (
    <Card className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <h2 className="font-display text-section text-text">{t('title')}</h2>
          <p className="text-text-2">{t('lead', { owner: card.owner })}</p>
        </div>
        {mayChoose && !choosing && (
          <Button onClick={() => onChoosing(true)} disabled={pending}>
            {t('choose')}
          </Button>
        )}
      </div>
      {step === 'ended' && <p className="text-text">{t('ended', name)}</p>}
      {mayChoose && choosing && card.admins.length === 0 && <p className="text-text-2">{t('noAdmins')}</p>}
      {mayChoose && choosing && chosen && (
        <div ref={chooser} className="flex flex-wrap items-center gap-3 border-t border-border pt-4">
          <Select
            aria-label={t('newOwner')}
            value={selected}
            onChange={(event) => onSelect(event.target.value)}
            className="w-65"
          >
            {card.admins.map((admin) => (
              <option key={admin.value} value={admin.value}>
                {t('option', { name: admin.label })}
              </option>
            ))}
          </Select>
          <span className="min-w-45 flex-1 text-meta text-text-2">{t('consequence')}</span>
          <ButtonRow
            className="ms-auto"
            cancel={
              <Button variant="ghost" onClick={() => onChoosing(false)}>
                {t('cancel')}
              </Button>
            }
            main={
              <Button
                variant="primary"
                disabled={pending}
                onClick={() => onSend({ intent: 'ask', userId: chosen.value })}
              >
                {t('ask', { name: chosen.label })}
              </Button>
            }
          />
        </div>
      )}
      {step === 'asked' && (
        <div className="flex flex-wrap items-center gap-3 border-t border-border pt-4">
          <p className="min-w-45 flex-1 text-text">{t('asked', name)}</p>
          <Button disabled={pending} onClick={() => onSend({ intent: 'end' })}>
            {t('takeBack')}
          </Button>
        </div>
      )}
      {step === 'accept' && (
        <div className="flex flex-wrap items-center gap-3 border-t border-border pt-4">
          <p className="min-w-45 flex-1 text-text">{t('askedYou', name)}</p>
          <ButtonRow
            className="ms-auto"
            cancel={
              <Button variant="ghost" disabled={pending} onClick={() => onSend({ intent: 'end' })}>
                {t('decline')}
              </Button>
            }
            main={
              <Button variant="primary" disabled={pending} onClick={() => onSend({ intent: 'accept' })}>
                {t('accept')}
              </Button>
            }
          />
        </div>
      )}
      {step === 'undo' && card.undoEnds && (
        <div className="flex flex-wrap items-center gap-3 border-t border-border pt-4">
          <p className="min-w-45 flex-1 text-text">{t('undoUntil', { ...name, date: new Date(card.undoEnds) })}</p>
          <ButtonRow
            className="ms-auto"
            secondary={
              <Button variant="ghost" disabled={pending} onClick={() => onSend({ intent: 'end' })}>
                {t('giveUp')}
              </Button>
            }
            main={
              <Button disabled={pending} onClick={() => onSend({ intent: 'undo' })}>
                {t('undo')}
              </Button>
            }
          />
        </div>
      )}
      {step === 'wait' && card.undoEnds && (
        <p className="border-t border-border pt-4 text-text">
          {t('waitUndo', { ...name, date: new Date(card.undoEnds) })}
        </p>
      )}
      {failed && (
        <p role="alert" className="text-body text-err-text">
          {t('failed')}
        </p>
      )}
    </Card>
  );
}
