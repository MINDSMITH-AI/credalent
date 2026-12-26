// A message's kind, with its own icon and word (status is never colour alone).
import { useTranslations } from '@credalent/i18n/react';
import type { NotificationKind } from '@credalent/notifications';
import { Chip, type ChipTone } from '@credalent/ui';
import { CircleAlert, Info, Zap, type LucideIcon } from 'lucide-react';

const KINDS: Record<NotificationKind, [LucideIcon, ChipTone]> = {
  good_to_know: [Info, 'info'],
  needs_you: [CircleAlert, 'warn'],
  act_now: [Zap, 'err'],
};

export function KindChip({ kind }: { kind: NotificationKind }) {
  const t = useTranslations('ops.messages.kind');
  const [Icon, tone] = KINDS[kind];
  return (
    <Chip tone={tone} icon={<Icon aria-hidden="true" />}>
      {t(kind)}
    </Chip>
  );
}
