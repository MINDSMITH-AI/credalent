import { useFormatter, useTimeZone, useTranslations, zoneLabel } from '@credalent/i18n/react';
import { ButtonRow, Button, Card, Field, Note, Textarea } from '@credalent/ui';
import { MessageCircle, Send } from 'lucide-react';
import type { QuestionModel } from '../domain/notifications.ts';

// Stable, so it runs once: the box takes focus because the candidate asked for it.
const focusOnOpen = (box: HTMLTextAreaElement | null) => box?.focus();

/** "Need help?" (AIV-P2-194). */
export function QuestionBox({ model }: { model: QuestionModel }) {
  const t = useTranslations('candidate.notifications.help');
  const format = useFormatter();
  const zone = zoneLabel(useTimeZone());
  const time =
    model.retryAt &&
    format.dateTime(model.retryAt, { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
  return (
    <Card as="section" level={2} title={t('title')} contentClassName="flex flex-col gap-3">
      <p>{t('body')}</p>
      <output className="block empty:hidden">{model.sent && <Note tone="ok" lead={t('sent')} />}</output>
      {model.text === null ? (
        <Button variant="secondary" className="self-start" onClick={model.onOpen}>
          <MessageCircle aria-hidden="true" className="size-4" />
          {t('ask')}
        </Button>
      ) : (
        <form
          noValidate
          className="flex flex-col gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            model.onSend();
          }}
        >
          <Field label={t('label')} error={model.error && t(`error.${model.error}`, { time: time ?? '', zone })}>
            {(control) => (
              <Textarea
                {...control}
                ref={focusOnOpen}
                rows={3}
                placeholder={t('placeholder')}
                value={model.text ?? ''}
                onChange={(event) => model.onChange(event.target.value)}
              />
            )}
          </Field>
          <ButtonRow
            cancel={
              <Button type="button" variant="ghost" onClick={model.onCancel} disabled={model.pending}>
                {t('cancel')}
              </Button>
            }
            main={
              <Button type="submit" disabled={model.pending}>
                <Send aria-hidden="true" className="size-4" />
                {t('send')}
              </Button>
            }
          />
        </form>
      )}
    </Card>
  );
}
