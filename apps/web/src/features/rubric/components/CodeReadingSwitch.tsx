'use client';

// Deviation AIV-P1-194: the R-Rubric artboard has no code reading switch. It is one card under the scoring guide, shown
// only where a competency has code anchors and only to those who edit the guide; a secondary button, so the view keeps
// one primary.
import { useTranslations } from '@credalent/i18n/react';
import { Button, Card, Note } from '@credalent/ui';

export function CodeReadingSwitch({
  view,
}: {
  view: { on: boolean; pending: boolean; failed: boolean; onToggle(): void };
}) {
  const t = useTranslations('codeReadingSwitch');
  return (
    <Card as="section" level={2} title={t('title')} contentClassName="flex flex-col items-start gap-3">
      <p className="max-w-[72ch] text-body text-text-2">{t(view.on ? 'on' : 'off')}</p>
      <Button onClick={view.onToggle} disabled={view.pending}>
        {t(view.on ? 'turnOff' : 'turnOn')}
      </Button>
      {view.failed && (
        <div role="alert">
          <Note>{t('failed')}</Note>
        </div>
      )}
    </Card>
  );
}
