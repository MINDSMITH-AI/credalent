'use client';

import { useTranslations } from '@credalent/i18n/react';
import { Card, Chip, SegmentedControl } from '@credalent/ui';
import { useState } from 'react';
import type { EmailPreviewState } from '../domain/emailPreview.ts';

// AIV-P1-551: the email a confirm sends, as its recipient gets it, inside the preview-confirm card. No artboard draws
// it. The HTML is the notifications module's own render of the same template and data, so the preview is the email;
// it is drawn in an iframe with `sandbox=""` (no scripts, forms, popups or same-origin access), as mail clients isolate
// it. Desktop is the layout's 600 px, Mobile its 375 px; the plain-text version sits in a disclosure.

const WIDTH = { desktop: 'w-[600px]', mobile: 'w-[375px]' } as const;

export function EmailPreview({ email, to }: { email: EmailPreviewState; to: readonly string[] }) {
  const t = useTranslations('decisionPack.emailPreview');
  const [size, setSize] = useState<keyof typeof WIDTH>('desktop');
  if (email.status === 'off') return null;
  if (email.status === 'loading') return <output className="block text-body text-text-2">{t('loading')}</output>;
  const { subject, html, text } = email.email;
  return (
    <section aria-label={t('label')} className="flex flex-col gap-3 rounded-card bg-surface-subtle p-4 text-body">
      <span className="flex flex-wrap items-center gap-2">
        <span className="text-meta font-bold text-text-2">{t('label')}</span>
        <Chip>{t('notSent')}</Chip>
      </span>
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-text">
        <dt className="text-text-2">{t('to')}</dt>
        <dd className="break-all">{to.join(', ')}</dd>
        <dt className="text-text-2">{t('subject')}</dt>
        <dd>{subject}</dd>
      </dl>
      {to.length > 1 && <p className="text-meta text-text-2">{t('eachRecipient')}</p>}
      <SegmentedControl
        legend={t('size')}
        options={[
          { value: 'desktop', label: t('desktop') },
          { value: 'mobile', label: t('mobile') },
        ]}
        value={size}
        onValueChange={(value) => setSize(value === 'mobile' ? 'mobile' : 'desktop')}
      />
      <Card flush>
        {/* The wide desktop email scrolls sideways in a narrow card: a focusable region, so the keyboard can scroll it. */}
        {/* oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- a sideways-scrolling region must take focus so the keyboard can scroll it (axe scrollable-region-focusable) */}
        <section tabIndex={0} aria-label={t('scroll')} className="max-w-full overflow-x-auto">
          <iframe
            title={t('frame', { subject })}
            sandbox=""
            srcDoc={html}
            className={`block h-[560px] max-w-none border-0 ${WIDTH[size]}`}
          />
        </section>
      </Card>
      <details>
        <summary className="cursor-pointer text-text">{t('plainText')}</summary>
        <pre className="mt-2 font-mono text-meta whitespace-pre-wrap text-text">{text}</pre>
      </details>
    </section>
  );
}
