'use client';

import { useTranslations } from '@credalent/i18n/react';
import { ButtonRow, Button, Card, Field, FieldError, FilePicker, Textarea, buttonClassName } from '@credalent/ui';
import { Download } from 'lucide-react';
import {
  EXPORT_SCOPES,
  exportHref,
  importCounts,
  type ImportRefusal,
  type ImportStep,
} from '../domain/catalogueImport.ts';
import type { FileGroup } from '@credalent/jobs';
import { CatalogueDiff } from './CatalogueDiff.tsx';
import { RefusalText } from './CatalogueFormParts.tsx';

/*
 * Import and export of the platform catalogue (AIV-P1-567). No artboard draws this page (the ticket names the library
 * board, which the master data redesign of AIV-P1-683 replaced); it follows the master data pages: cards, one primary
 * button (Import, shown only with a preview), the shared file picker and the version history's diff list.
 */

/** Why a file was refused, in words; a refused definition gets the rule's own message, as the editor words it. */
function Refusal({ refusal }: { refusal: ImportRefusal }) {
  const t = useTranslations('ops.catalogue');
  const groupName = (group: FileGroup) =>
    t(`editor.diff.groups.${group === 'competencies' ? 'platformCompetencies' : group}`);
  return (
    <div role="alert">
      <FieldError id="catalogue-import-error">
        {refusal.error === 'refused' ? (
          <>
            {t('importExport.errors.refused', {
              entry: refusal.entry,
              group: groupName(refusal.group),
            })}{' '}
            {refusal.code === 'invalid' ? (
              t('importExport.errors.badField', { field: refusal.detail ?? 'none' })
            ) : (
              <RefusalText
                error={{
                  ok: false,
                  error: refusal.code === 'stale' ? 'failed' : refusal.code,
                  ...(refusal.blockedBy && { blockedBy: refusal.blockedBy }),
                }}
              />
            )}
          </>
        ) : refusal.error === 'invalid' ? (
          refusal.group === null ? (
            t('importExport.errors.invalid', { field: refusal.field })
          ) : (
            t('importExport.errors.invalidEntry', {
              group: groupName(refusal.group),
              number: refusal.number ?? 0,
              field: refusal.field || 'none',
            })
          )
        ) : (
          t(`importExport.errors.${refusal.error}`)
        )}
      </FieldError>
    </div>
  );
}

export function CatalogueImport({
  version,
  state,
  reason,
  onReason,
  checking,
  importing,
  onSelect,
  onConfirm,
  onCancel,
  asks = false,
}: {
  /** The import only asks a second person (the operator's role may not publish alone). */
  asks?: boolean;
  /** The published catalogue version an export carries. */
  version: number;
  state: ImportStep;
  reason: string;
  onReason: (reason: string) => void;
  checking: boolean;
  importing: boolean;
  onSelect: (files: File[]) => void;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const t = useTranslations('ops.catalogue.importExport');
  const ta = useTranslations('ops.secondPerson.ask');
  const counts = state.step === 'preview' ? importCounts(state.changes) : null;
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Card as="section" contentClassName="flex flex-col gap-4">
        <h2 className="font-display text-section text-text">{t('export.title')}</h2>
        <p className="text-body text-text-2">{t('export.lead', { version })}</p>
        <ul className="flex flex-wrap gap-3">
          {EXPORT_SCOPES.map((scope) => (
            <li key={scope}>
              <a href={exportHref(scope)} download className={buttonClassName('secondary')}>
                <Download aria-hidden="true" className="size-4" />
                {t(`export.scopes.${scope}`)}
              </a>
            </li>
          ))}
        </ul>
      </Card>

      <Card as="section" contentClassName="flex flex-col gap-4">
        <h2 className="font-display text-section text-text">{t('import.title')}</h2>
        {state.step === 'done' ? (
          <>
            <output className="text-body text-text">
              {'waiting' in state.result
                ? t('import.waiting')
                : t('import.done', { version: state.result.version, ...state.result.counts })}
            </output>
            <div>
              <Button onClick={onCancel}>{t('import.another')}</Button>
            </div>
          </>
        ) : state.step === 'empty' ? (
          <>
            <p className="text-body text-text-2">{t('import.empty')}</p>
            <FilePicker
              label={t('import.pick')}
              hint={t('import.hint')}
              accept="application/json,.json"
              onSelect={onSelect}
              disabled={checking}
              status={checking ? t('import.checking') : null}
            />
            {state.refusal && !checking && <Refusal refusal={state.refusal} />}
          </>
        ) : (
          <>
            <h3 className="text-card text-text">{t('preview.title', { name: state.file.name })}</h3>
            {state.changes.length === 0 ? (
              <p className="text-body text-text">{t('preview.none')}</p>
            ) : (
              <>
                <p className="text-body text-text">{t('preview.counts', { version: state.version, ...counts })}</p>
                <CatalogueDiff changes={state.changes} />
                <Field
                  label={t('reason.label')}
                  help={t('reason.hint')}
                  {...(state.refusal?.error === 'reason' && { error: t('errors.reason') })}
                >
                  {(field) => (
                    <Textarea {...field} value={reason} onChange={(event) => onReason(event.target.value)} rows={3} />
                  )}
                </Field>
              </>
            )}
            {state.refusal && state.refusal.error !== 'reason' && <Refusal refusal={state.refusal} />}
            <ButtonRow
              cancel={
                <Button onClick={onCancel} disabled={importing}>
                  {t('import.cancel')}
                </Button>
              }
              main={
                state.changes.length > 0 && (
                  <Button variant="primary" onClick={onConfirm} disabled={importing}>
                    {asks
                      ? importing
                        ? ta('asking')
                        : ta('import')
                      : importing
                        ? t('import.importing')
                        : t('import.confirm')}
                  </Button>
                )
              }
            />
          </>
        )}
      </Card>
    </div>
  );
}
