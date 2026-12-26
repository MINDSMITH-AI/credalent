'use client';
// AIV-P1-198: "Microsoft Teams" on Your account. There is no artboard; it follows the Connected apps section beside it.
// Deviations, until the canvas draws it: the section is a card with one line of text and one button; "Disconnect" asks
// nothing first, because connecting again undoes it and the meetings already created stay.
import { useTranslations } from '@credalent/i18n/react';
import { Button, Card, Note } from '@credalent/ui';
import { useId, type ReactNode } from 'react';
import { useFormStatus } from 'react-dom';
import type { TeamsView } from '../domain/teams.ts';

function Submit({ children }: { children: ReactNode }) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" disabled={pending}>
      {children}
    </Button>
  );
}

export function TeamsSection({
  view,
  onConnect,
  onDisconnect,
}: {
  view: TeamsView;
  onConnect: () => Promise<void>;
  onDisconnect: () => Promise<void>;
}) {
  const t = useTranslations('teams');
  const id = useId();
  const { available, connection, outcome } = view;
  return (
    <section aria-labelledby={`${id}-title`} className="flex flex-col gap-3">
      <h2 id={`${id}-title`} className="font-display text-section text-text">
        {t('title')}
      </h2>
      {outcome && outcome !== 'connected' && !connection && (
        <div role="alert">
          <Note tone="warn" lead={t(`outcome.${outcome}`)} />
        </div>
      )}
      <Card contentClassName="flex flex-col items-start gap-3 text-body text-text-2">
        {connection ? (
          <>
            <p className="font-bold text-text">
              {connection.organisation
                ? t('connectedAs', { organisation: connection.organisation })
                : t('connectedNoName')}
            </p>
            <p>{t('removeHint')}</p>
          </>
        ) : (
          <p>{t(available ? 'purpose' : 'unavailable')}</p>
        )}
        {(connection || available) && (
          <form action={connection ? onDisconnect : onConnect}>
            <Submit>{t(connection ? 'disconnect' : 'connect')}</Submit>
          </form>
        )}
      </Card>
    </section>
  );
}
