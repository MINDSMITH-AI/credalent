import { useState } from 'react';
import type { BannerView } from '../domain/notifications.ts';
import { announceChange } from '../services/browser.ts';
import * as actions from '../services/notificationActions.ts';

/** The banner goes once it is used or put away; if that could not be saved it is back on the next full load. */
export function useBanner(banner: BannerView | null) {
  const [gone, setGone] = useState<string | null>(null);
  const close = (write: (id: string) => Promise<void>) => () => {
    if (!banner) return;
    setGone(banner.id);
    void write(banner.id).then(announceChange, () => {});
  };
  return {
    banner: banner && banner.id !== gone ? banner : null,
    onOpen: close(actions.markNotificationSeen),
    onDismiss: close(actions.dismissNotificationBanner),
  };
}
