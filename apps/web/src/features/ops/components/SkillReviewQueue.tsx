'use client';

import { useTranslations } from '@credalent/i18n/react';
import {
  Button,
  buttonClassName,
  Card,
  Chip,
  Dialog,
  DialogFooter,
  Empty,
  Field,
  Select,
  Textarea,
} from '@credalent/ui';
import type { Route } from 'next';
import Link from 'next/link';
import type { FormEvent } from 'react';
import { skillApproveHref } from '../domain/masterData.ts';
import type { ReviewView } from '../domain/skillReview.ts';
import { RefusalText } from './CatalogueFormParts.tsx';

/*
 * The skills review queue (AIV-P1-558): every proposal the assistant made from a job description, with the excerpt it
 * rests on and the nearest existing skills. Nothing here is a skill until an operator approves it. Approve opens the Add
 * skill form on the proposal (a skill needs five level descriptions, so a page, not a dialog); Merge and Reject are two
 * short fields each, so dialogs by the Forms rule. No artboard draws this page yet.
 */

/** A refusal in words; a proposal already decided is the queue's own line, not "no longer in the draft". */
function Refusal({ view }: { view: ReviewView }) {
  const t = useTranslations('ops.catalogue.review');
  const error = view.error;
  if (!error) return null;
  return error.error === 'not_found' ? t('gone') : <RefusalText error={error} />;
}

function DecisionDialog({ view }: { view: ReviewView }) {
  const t = useTranslations('ops.catalogue.review');
  const { dialog } = view;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    void view.onSave();
  };
  const reasonRefused = view.error?.field === 'reason';
  const keyRefused = view.error?.error === 'invalid' && view.error.field === 'key';
  return (
    <Dialog
      open={dialog !== null}
      onOpenChange={(open) => !open && view.onClose()}
      title={dialog ? t(`${dialog.kind}.title`, { name: dialog.name }) : ''}
      closeLabel={t('close')}
    >
      {dialog && (
        <form noValidate className="flex flex-col gap-5" onSubmit={submit}>
          {dialog.kind === 'merge' && (
            <Field label={t('merge.into')} help={t('merge.help')} error={keyRefused ? t('merge.choose') : undefined}>
              {(control) => (
                <Select
                  {...control}
                  value={dialog.skillKey}
                  onChange={(event) => view.onChange({ skillKey: event.target.value })}
                >
                  <option value="" disabled>
                    {t('merge.pick')}
                  </option>
                  {view.targets.map((target) => (
                    <option key={target.key} value={target.key}>
                      {target.name}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          )}
          <Field label={t('reason')} help={t('reasonHint')} error={reasonRefused ? t('reasonProblem') : undefined}>
            {(control) => (
              <Textarea
                {...control}
                rows={3}
                maxLength={500}
                value={dialog.reason}
                onChange={(event) => view.onChange({ reason: event.target.value })}
              />
            )}
          </Field>
          <DialogFooter>
            {view.error && !reasonRefused && !keyRefused && (
              <div role="alert" className="w-full text-body font-bold text-err-text">
                <Refusal view={view} />
              </div>
            )}
            <Button onClick={view.onClose}>{t('cancel')}</Button>
            <Button type="submit" variant="primary" disabled={view.pending}>
              {view.pending ? t('saving') : t(`${dialog.kind}.save`)}
            </Button>
          </DialogFooter>
        </form>
      )}
    </Dialog>
  );
}

/** The pending proposals, each a card with its three decisions. */
export function SkillReviewQueue({ view }: { view: ReviewView }) {
  const t = useTranslations('ops.catalogue.review');
  const tc = useTranslations('ops.catalogue.skills.form.categories');
  return (
    <div className="flex flex-col gap-4">
      {view.rows.length === 0 && (
        <Card flush>
          <Empty level={2} title={t('empty')} />
        </Card>
      )}
      {/* shortcut: every pending proposal is listed; page it (shared Pager, 50) when the queue outgrows a screen. */}
      <ul className="flex flex-col gap-4">
        {view.rows.map((row) => (
          <li key={row.id}>
            <Card as="article" level={2} title={row.name} contentClassName="flex flex-col gap-4">
              {row.excerpt && (
                <div className="flex flex-col gap-1">
                  <p className="text-label text-text">{t('excerpt')}</p>
                  <blockquote className="text-body text-text-2">{row.excerpt}</blockquote>
                </div>
              )}
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-label text-text">{t('nearest')}</span>
                {row.nearest.length ? (
                  row.nearest.map((n) => <Chip key={n.key}>{n.name}</Chip>)
                ) : (
                  <span className="text-body text-text-2">{t('noNearest')}</span>
                )}
                {row.categoryGuess && <Chip>{t('guess', { category: tc(row.categoryGuess) })}</Chip>}
              </div>
              <div className="flex flex-wrap gap-2">
                <Link href={skillApproveHref(row.id) as Route} className={buttonClassName('secondary')}>
                  {t('approve.action', { name: row.name })}
                </Link>
                <Button onClick={() => view.onOpen('merge', row)}>{t('merge.action', { name: row.name })}</Button>
                <Button variant="destructive" onClick={() => view.onOpen('reject', row)}>
                  {t('reject.action', { name: row.name })}
                </Button>
              </div>
            </Card>
          </li>
        ))}
      </ul>
      <DecisionDialog view={view} />
    </div>
  );
}
