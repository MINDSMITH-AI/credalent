'use client';

import { useTranslations } from '@credalent/i18n/react';
import { Button, Card, Field, Note, Select, Textarea } from '@credalent/ui';
import { Users } from 'lucide-react';
import type { OwnerCardView } from '../domain/company.ts';

/*
 * "Change the owner" beside a company's people, from docs/01-design/artboards/A-WorkspacePeople.dc.html (2.3,
 * AIV-P2-205). Deviations:
 * - A reason is asked for (at least 10 characters): the server keeps it as the audit note and the second person reads
 *   it. The artboard has no reason.
 * - After asking, the note names no second person ("A second person must agree."), where the artboard reads "Sami D
 *   must agree": any other operator Owner may, and the request is on the console home for all of them.
 * - A change two people already agreed to is shown with who becomes the owner and the day ("waiting"), in place of the
 *   form; and where no change can be asked for, the card says why in place of the form (no email leaves, no admin to
 *   choose, the workspace is not active, it has no owner, a hand-over can still be undone). The artboard draws neither.
 */
export function CompanyOwnerCard(view: OwnerCardView) {
  const t = useTranslations('ops.companyPeople.owner');
  const { card, error } = view;
  const state = card.waiting
    ? 'waiting'
    : card.unavailable
      ? 'unavailable'
      : card.asked || view.asked
        ? 'asked'
        : 'form';
  return (
    <Card id="owner" title={t('title')} level={2} contentClassName="flex flex-col gap-3.5">
      <p className="text-body text-text">{t('lead')}</p>
      {card.waiting && (
        <Note lead={t('waitingLead')}>
          {t('waiting', { name: card.waiting.to ?? t('someone'), date: card.waiting.applyAt })}
        </Note>
      )}
      {state === 'unavailable' && card.unavailable && (
        <Note tone="warn" lead={t('unavailableLead')}>
          {t(`unavailable.${card.unavailable}`)}
        </Note>
      )}
      {state === 'asked' && (
        <Note as="output" tone="ok" lead={t('askedLead')}>
          {card.askedFor && `${t('askedFor', { name: card.askedFor })} `}
          {t('asked', { days: card.waitDays })}
        </Note>
      )}
      {state === 'form' && (
        <>
          <Field label={t('newOwner')}>
            {(control) => (
              <Select {...control} value={view.toUserId} onChange={(e) => view.onChoose(e.target.value)}>
                {card.admins.map((admin) => (
                  <option key={admin.id} value={admin.id}>
                    {t('option', { name: admin.name })}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field
            label={t('reason')}
            help={t('reasonHelp')}
            {...(error === 'reason_required' && { error: t('errors.reason_required') })}
          >
            {(control) => (
              <Textarea {...control} rows={2} value={view.reason} onChange={(e) => view.onReason(e.target.value)} />
            )}
          </Field>
          <Button disabled={view.pending} onClick={view.onAsk}>
            <Users aria-hidden="true" className="size-4" />
            {view.pending ? t('asking') : t('ask')}
          </Button>
        </>
      )}
      {error && error !== 'reason_required' && (
        <p role="alert" className="text-body text-err-text">
          {t(`errors.${error}`)}
        </p>
      )}
    </Card>
  );
}
