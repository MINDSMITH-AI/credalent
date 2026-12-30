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
    <Note
      as="output"
      tone="warn"
      lead={banner.title}
      className="relative mb-4 pe-14"
      action={
        <>
          <Link href={banner.action.href as Route} className={buttonClassName('secondary')} onClick={onOpen}>
            {banner.action.label}
          </Link>
          {/* Always in the corner, wherever the words and the link wrap to. */}
          <IconButton
            variant="ghost"
            className="absolute end-1.5 top-3"
            label={t('dismiss')}
            icon={<X aria-hidden="true" className="size-4" />}
            onClick={onDismiss}
          />
        </>
      }
    >
      <span className="block text-text">{banner.body}</span>
    </Note>
  );
}
