'use client';

import { useTranslations } from '@credalent/i18n/react';
import { Card, SegmentedControl } from '@credalent/ui';
import type { MessageView } from '../domain/message.ts';

/**
 * "Preview" with "Preview as": the person's own email from the real template, as its plain text in the product's type
 * (the pack's "Email the results" preview does the same), under who it is from and its subject.
 */
export function MessagePreview({ view, sender, workspace }: { view: MessageView; sender: string; workspace: string }) {
  const t = useTranslations('messageCandidates');
  const { preview, people, shown } = view;
  return (
    <section
      aria-labelledby="preview"
      className="flex flex-col gap-3 lg:sticky lg:top-[calc(var(--sticky-offset)+1rem)]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="preview" className="text-section text-text">
          {t('preview.title')}
        </h2>
        {/* shortcut: one segment per person wraps into rows for a large selection (up to 50); use a select above a
            handful if recruiters message many at once. */}
        {people.length > 1 && shown && (
          <SegmentedControl
            legend={t('preview.as')}
            options={people.map((p) => ({ value: p.applicationId, label: p.name ?? t('unnamed') }))}
            value={shown.applicationId}
            onValueChange={view.onPreviewAs}
          />
        )}
      </div>
      <Card>
        <div className="flex flex-col gap-3">
          <p className="text-meta text-text-2">
            <strong className="text-text">{t('preview.from', { sender, workspace })}</strong>
            <br />
            {preview.status === 'ready' && t('preview.subject', { subject: preview.subject })}
          </p>
          {preview.status === 'ready' ? (
            <p className="border-t border-border pt-3 text-body whitespace-pre-wrap text-text [overflow-wrap:anywhere]">
              {preview.text}
            </p>
          ) : (
            // Only the preview's state is announced, never the email's text at every pause in typing.
            <output className="text-body text-text-2">{t(`preview.${preview.status}`)}</output>
          )}
        </div>
      </Card>
    </section>
  );
}
