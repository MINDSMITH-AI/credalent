import { useTranslations } from '@credalent/i18n/react';
import { ASSIGNABLE_ROLES } from '@credalent/workspaces';
import { Card } from '@credalent/ui';

/**
 * "What each role can do" (AIV-P1-108, Settings artboard), worded to what the workspaces module allows: recruiters
 * approve rubrics (ADR-014) and record decisions (AIV-P1-217). The owner is not listed yet: no workspace has one until
 * the release that gives each its owner (ADR-029 point 10).
 */
export function RoleGuide() {
  const t = useTranslations('members');
  return (
    <Card>
      <h2 className="pb-4 font-display text-section text-text">{t('roleGuide.title')}</h2>
      <dl>
        {ASSIGNABLE_ROLES.map((role) => (
          <div key={role} className="flex flex-wrap gap-x-5 gap-y-1 border-t border-border py-3">
            <dt className="flex-[0_0_160px] font-bold text-text">{t(`roles.${role}`)}</dt>
            <dd className="flex-[1_1_300px] text-text-2">{t(`roleGuide.${role}`)}</dd>
          </div>
        ))}
      </dl>
    </Card>
  );
}
