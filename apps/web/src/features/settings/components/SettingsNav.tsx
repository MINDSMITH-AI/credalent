import { useTranslations } from '@credalent/i18n/react';
import type { SettingsSectionId } from '../domain/settings.ts';

// No colour transition: the marked link moves as the page scrolls, and a fade in flight reads as low contrast to axe.
const link =
  'flex min-h-10 items-center rounded-control px-3.5 text-body font-semibold text-text-2 pointer-coarse:min-h-11 ' +
  'hover:bg-surface-subtle hover:text-text ' +
  'aria-[current=true]:bg-action aria-[current=true]:text-on-action';

/** "Settings sections" (AIV-P1-108): a link to each section on the page, the one in view marked `aria-current`. */
export function SettingsNav({ sections, current }: { sections: readonly SettingsSectionId[]; current: string }) {
  const t = useTranslations('settings');
  return (
    <nav aria-label={t('sections')} className="flex min-w-45 flex-[0_1_220px] flex-col gap-0.5 xl:sticky xl:top-6">
      {sections.map((id) => (
        <a key={id} href={`#${id}`} aria-current={id === current || undefined} className={link}>
          {t(`nav.${id}`)}
        </a>
      ))}
    </nav>
  );
}
