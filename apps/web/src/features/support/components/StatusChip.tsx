import { useTranslations } from '@credalent/i18n/react';
import { Chip, type ChipTone } from '@credalent/ui';
import { Archive, Check, Inbox, Reply, Wrench, type LucideIcon } from 'lucide-react';
import type { Standing } from '../domain/help.ts';

const looks: Record<Standing, { tone: ChipTone; Icon: LucideIcon }> = {
  received: { tone: 'info', Icon: Inbox },
  working: { tone: 'neutral', Icon: Wrench },
  waiting: { tone: 'warn', Icon: Reply },
  fixed: { tone: 'ok', Icon: Check },
  closed: { tone: 'neutral', Icon: Archive },
};

export function StatusChip({ standing }: { standing: Standing }) {
  const t = useTranslations('help.status');
  const { tone, Icon } = looks[standing];
  return (
    <Chip tone={tone} icon={<Icon aria-hidden="true" />}>
      {t(standing)}
    </Chip>
  );
}
