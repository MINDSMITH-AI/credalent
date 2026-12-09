import { useTranslations } from '@credalent/i18n/react';
import type { ReactNode } from 'react';

// AIV-P2-027, AIV-P1-326: "Needs a human decision" on the Main artboard (docs/01-design/artboards/Main.dc.html).
// Deviation: its items are My desk's own cards (passed in as `children`), not a list of its own, so Value lists exactly
// what the desk lists; with nothing waiting it says so, which the artboard does not draw.

export function DecisionsNeeded({ empty, children }: { empty: boolean; children: ReactNode }) {
  const t = useTranslations('value.decisions');
  return (
    <section aria-labelledby="decisions-title" className="flex min-w-0 flex-col gap-3 lg:col-span-5">
      <div className="flex flex-col gap-1">
        <h2 id="decisions-title" className="font-display text-section text-text">
          {t('title')}
        </h2>
        <p className="text-body text-text-2">{t('lead')}</p>
      </div>
      {empty ? <p className="text-body text-text-2">{t('none')}</p> : children}
    </section>
  );
}
