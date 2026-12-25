'use client';

import { IntlProvider, useLocale } from '@credalent/i18n/react';
import type { ReactNode } from 'react';

/**
 * A page opened by a link has no signed-in workspace, so its layout sets the default zone: this shows its times in the
 * zone of the link's workspace (AIV-P1-449). Messages and formats come from the layout's provider.
 */
export function ZoneIntl({ timeZone, children }: { timeZone: string; children: ReactNode }) {
  return (
    <IntlProvider locale={useLocale()} timeZone={timeZone}>
      {children}
    </IntlProvider>
  );
}
