'use client';

// Deviation AIV-P2-116: no reference form is drawn on CandidateNew. Repeating claims use a page under DESIGN.md Forms.
import { REFERENCE_ROLES, REFERENCE_ANSWERS, REFERENCE_LEVELS, REFERENCE_ORIGINS } from '@credalent/evidence';
import { useTranslations } from '@credalent/i18n/react';
import { Breadcrumb, Button, Card, Field, FormFooter, Input, PageHeader, Select, Textarea } from '@credalent/ui';
import { Trash2 } from 'lucide-react';
import type { Route } from 'next';
import Link from 'next/link';
import { LeaveDialog } from '@/features/forms';
import { profileHref } from '../domain/profile.ts';
import type { ReferenceFormData, ReferenceFormView } from '../domain/references.ts';

export function ReferenceForm({ data, view }: { data: ReferenceFormData; view: ReferenceFormView }) {
  const t = useTranslations('references');
  const tForm = useTranslations('forms');
  const { errors, register, fields, isSubmitting, guard } = view;
  const choose = <option value="">{t('choose')}</option>;
  const maxMonth = data.today.slice(0, 7);
  return (
    <>
      <PageHeader
        title={t('record')}
        breadcrumb={
          <Breadcrumb
            label={t('breadcrumb')}
            items={[
              <Link key="all" href="/app/candidates">
                {t('candidates')}
              </Link>,
              // profileHref builds the path from opaque ids, which typed routes cannot check.
              <Link key="one" href={profileHref(data.candidateId, data.jobId) as Route}>
                {data.name ?? t('unnamed')}
              </Link>,
              t('record'),
            ]}
          />
        }
      />
      {data.options.length === 0 ? (
        <div className="flex flex-col items-start gap-5">
          <p>{t('empty')}</p>
          <Button onClick={view.onCancel}>{t('cancel')}</Button>
        </div>
      ) : (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void view.onSubmit();
          }}
          noValidate
          className="flex max-w-200 flex-col gap-6"
        >
          <Card as="section" level={2} title={t('who')} contentClassName="grid gap-5 sm:grid-cols-2">
            <p className="text-body text-text-2 sm:col-span-2">{t('guide')}</p>
            <Field label={t('calledOn')} error={errors.calledOn && t('errors.called_on')}>
              {(control) => (
                <Input {...control} {...register('calledOn')} type="date" max={data.today} className="max-w-48" />
              )}
            </Field>
            <Field label={t('origin')} error={errors.origin && t('errors.origin')}>
              {(control) => (
                <Select {...control} {...register('origin')}>
                  {choose}
                  {REFERENCE_ORIGINS.map((o) => (
                    <option key={o} value={o}>
                      {t(`origins.${o}`)}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field label={t('calledRole')} error={errors.calledRole && t('errors.reference_role')}>
              {(control) => (
                <Select {...control} {...register('calledRole')}>
                  {choose}
                  {REFERENCE_ROLES.map((r) => (
                    <option key={r} value={r}>
                      {t(`roles.${r}`)}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field label={t('relativeLevel')} error={errors.relativeLevel && t('errors.relativeLevel')}>
              {(control) => (
                <Select {...control} {...register('relativeLevel')}>
                  {choose}
                  {REFERENCE_LEVELS.map((s) => (
                    <option key={s} value={s}>
                      {t(`relativeLevels.${s}`)}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field
              label={t('overlapFrom')}
              error={
                errors.overlapFrom &&
                t(errors.overlapFrom.message === 'overlap_order' ? 'errors.overlap_order' : 'errors.month')
              }
            >
              {(control) => (
                <Input {...control} {...register('overlapFrom')} type="month" max={maxMonth} className="max-w-48" />
              )}
            </Field>
            <Field
              label={t('overlapTo')}
              error={
                errors.overlapTo &&
                t(errors.overlapTo.message === 'overlap_future' ? 'errors.overlap_future' : 'errors.month')
              }
            >
              {(control) => (
                <Input
                  {...control}
                  {...register('overlapTo', { onChange: view.onOverlapToChange })}
                  type="month"
                  max={maxMonth}
                  className="max-w-48"
                />
              )}
            </Field>
          </Card>
          <Card as="section" level={2} title={t('claims')} contentClassName="flex flex-col gap-5">
            <p className="text-body text-text-2">{t('claimGuide')}</p>
            {fields.map(({ id }, i) => {
              const err = errors.claims?.[i];
              const claim = t('claim', { n: i + 1 });
              return (
                <fieldset key={id} className="flex min-w-0 flex-col gap-5 border-t border-border pt-5">
                  <legend className="sr-only">{claim}</legend>
                  <Field label={claim} error={err?.itemId && t('errors.reference_claim')}>
                    {(control) => (
                      <Select {...control} {...register(`claims.${i}.itemId`, { onChange: view.onClaimChosen })}>
                        {choose}
                        {data.options.map((o) => (
                          <option key={o.id} value={o.id}>
                            {o.source}
                            {' · '}
                            {o.excerpt}
                          </option>
                        ))}
                      </Select>
                    )}
                  </Field>
                  <Field label={t('answer')} error={err?.answer && t('errors.answer')}>
                    {(control) => (
                      <Select {...control} {...register(`claims.${i}.answer`)}>
                        {choose}
                        {REFERENCE_ANSWERS.map((a) => (
                          <option value={a} key={a}>
                            {t(`answers.${a}`)}
                          </option>
                        ))}
                      </Select>
                    )}
                  </Field>
                  <Field label={t('notes')} error={err?.notes && t('errors.notes')}>
                    {(control) => (
                      <Textarea
                        {...control}
                        {...register(`claims.${i}.notes`)}
                        rows={3}
                        maxLength={2000}
                        className="resize-y"
                      />
                    )}
                  </Field>
                  {fields.length > 1 && (
                    <Button size="iconOnly" aria-label={t('remove', { n: i + 1 })} onClick={() => view.remove(i)}>
                      <Trash2 aria-hidden="true" className="size-4" />
                    </Button>
                  )}
                </fieldset>
              );
            })}
            {fields.length < Math.min(100, data.options.length) && (
              <Button className="self-start" onClick={view.onAdd}>
                {t('add')}
              </Button>
            )}
          </Card>
          <FormFooter
            unsaved={view.isDirty ? t('unsaved') : undefined}
            error={
              errors.claims?.root || errors.claims?.message
                ? t('errors.duplicate')
                : view.failure
                  ? t(`errors.${view.failure}`)
                  : undefined
            }
            cancel={
              <Button variant="ghost" onClick={view.onCancel} disabled={isSubmitting}>
                {t('cancel')}
              </Button>
            }
            main={
              <Button variant="primary" type="submit" disabled={isSubmitting}>
                {isSubmitting ? t('saving') : tForm('save')}
              </Button>
            }
          />
          <LeaveDialog open={guard.asking} onKeepEditing={guard.onKeepEditing} onDiscard={guard.onDiscard} />
        </form>
      )}
    </>
  );
}
