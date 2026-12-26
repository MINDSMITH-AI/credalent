// The "act now" banner on every recruiter page (AIV-P2-190), as A-NotifyNew.dc.html previews it.
import { useTranslations } from '@credalent/i18n/react';
import { buttonClassName, IconButton, Note } from '@credalent/ui';
import { X } from 'lucide-react';
import type { Route } from 'next';
import Link from 'next/link';
import type { BannerView } from '../domain/notifications.ts';

type Props = { banner: BannerView; onOpen: () => void; onDismiss: () => void };

export function Banner({ banner, onOpen, onDismiss }: Props) {
  const t = useTranslations('bell');
  return (
    <Note as="output" tone="warn" lead={banner.title} className="mb-4 items-center">
      <span className="flex flex-wrap items-center gap-3">
        <span className="min-w-0 flex-1 break-words">{banner.body}</span>
        <Link href={banner.action.href as Route} className={buttonClassName('secondary')} onClick={onOpen}>
          {banner.action.label}
        </Link>
        <IconButton
          variant="ghost"
          label={t('dismiss')}
          icon={<X aria-hidden="true" className="size-4" />}
          onClick={onDismiss}
        />
      </span>
    </Note>
  );
}
