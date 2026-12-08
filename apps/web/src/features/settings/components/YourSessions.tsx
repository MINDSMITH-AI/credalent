import { useTranslations } from '@credalent/i18n/react';
import { Button, Card } from '@credalent/ui';

/**
 * Members and roles > "Your sessions" (AIV-P1-398): sign out of Credalent in every browser at once, for a lost laptop
 * or a shared computer. Not on the artboard; a secondary button, as the section's primary is "Invite member".
 */
export function YourSessions({ onSignOutEverywhere }: { onSignOutEverywhere: () => Promise<void> }) {
  const t = useTranslations('settings.sessions');
  return (
    <Card>
      <form action={onSignOutEverywhere} className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-0.5">
          <h3 className="text-body font-semibold text-text">{t('title')}</h3>
          <p className="text-meta text-text-2">{t('help')}</p>
        </div>
        <Button type="submit" variant="secondary">
          {t('signOutEverywhere')}
        </Button>
      </form>
    </Card>
  );
}
