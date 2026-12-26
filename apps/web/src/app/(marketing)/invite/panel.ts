import type { getTranslations } from '@credalent/i18n';
import type { JoinPanel } from '@/features/join/components/JoinPage.tsx';
import { roleCan } from '@/features/join/domain/join.ts';

/** The ink panel for a role: "As a recruiter you can" and its lines; a role this page does not know gets no list. */
export function joinPanel(t: Awaited<ReturnType<typeof getTranslations>>, role: string, workspace: string): JoinPanel {
  const can = roleCan(role);
  return {
    label: t('join.panelLabel'),
    title: can ? t(`join.can.title.${can.role}`) : t('join.can.title.member', { workspace }),
    lines: can ? can.lines.map(({ line }) => t(`join.can.lines.${line}`)) : [],
    decide: t('join.can.decide'),
  };
}
