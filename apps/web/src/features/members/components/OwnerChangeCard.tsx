import { useTranslations } from '@credalent/i18n/react';
import { Button, Card, Note } from '@credalent/ui';
import type { OwnerChangeNotice } from '../domain/members.ts';

export type OwnerChangeCardProps = {
  /** Null once it was stopped, and when none waits. */
  change: OwnerChangeNotice | null;
  /** The owner stopped it in this visit. */
  stopped: boolean;
  pending: boolean;
  /** The stop did not go through; the change still waits. */
  failed: boolean;
  onStop: () => void;
};

/**
 * "Stop this change" (AIV-P2-205): shown above "Hand over the workspace" on the Roles page, only to the owner whom two
 * people at Credalent agreed to replace, with who would become the owner and the day until which it can be stopped.
 * No artboard draws it (R-Roles draws the hand-over only): it follows HandOverCard. The button is not the page's
 * primary one, which is the hand-over's "Ask" while that is open (one primary button per view).
 */
export function OwnerChangeCard({ change, stopped, pending, failed, onStop }: OwnerChangeCardProps) {
  const t = useTranslations('members.ownerChange');
  // A later change that names them is shown again, also in the visit in which they stopped the first.
  if (stopped && !change)
    return (
      <Note as="output" tone="ok" lead={t('stoppedLead')}>
        {t('stopped')}
      </Note>
    );
  if (!change) return null;
  const values = { name: change.to ?? t('someone'), date: new Date(change.applyAt) };
  return (
    <Card className="flex flex-col gap-3.5">
      <div className="flex min-w-0 flex-col gap-0.5">
        <h2 className="font-display text-section text-text">{t('title')}</h2>
        <p className="text-text-2">{t('lead', values)}</p>
      </div>
      <div className="flex flex-wrap items-center gap-3 border-t border-border pt-3.5">
        <p className="min-w-45 flex-1 text-text">{t('until', values)}</p>
        <Button disabled={pending} onClick={onStop}>
          {pending ? t('stopping') : t('stop')}
        </Button>
      </div>
      {failed && (
        <p role="alert" className="text-body text-err-text">
          {t('failed')}
        </p>
      )}
    </Card>
  );
}
