'use client';
// AIV-P1-354: the workspace's work week, a row in the Hiring defaults card in the pattern of the Integrations row
// (title and line on the start side, the action on the end side, a rule above). "Change" opens the shared preview-confirm
// card with the week and a required reason. Deviations:
// - the Settings artboard (docs/01-design/artboards/Settings.dc.html) draws no work-week row: its copy is the ticket's,
//   until the canvas draws it;
// - a recruiter sees the week read-only with a line saying only an admin changes it, and no button: only an admin holds
//   `workspace.settings`.

import { useTranslations } from '@credalent/i18n/react';
import { Button, Label, PreviewConfirmCard, Select, Textarea } from '@credalent/ui';
import { useId } from 'react';
import { WORK_WEEK_REASON_MAX, WORK_WEEKS, type WorkWeek, type WorkWeekView } from '../domain/workWeek.ts';

const note = 'text-meta text-text-2';

export function WorkWeekRow({ view, canEdit, workspace }: { view: WorkWeekView; canEdit: boolean; workspace: string }) {
  const t = useTranslations('settings.workWeek');
  const weekId = useId();
  const reasonId = useId();
  const errorId = useId();
  return (
    <div className="flex flex-wrap items-center gap-x-6 gap-y-2.5 border-t border-border py-4">
      <div className="flex min-w-0 flex-[1_1_280px] flex-col gap-0.5">
        <h3 className="text-body font-semibold text-text">{t('name')}</h3>
        <p className={note}>{t('description')}</p>
        {!canEdit && <p className={note}>{t('readOnly')}</p>}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <span className="text-body font-semibold text-text" data-testid="work-week">
          {t(`week.${view.saved}`)}
        </span>
        {canEdit && (
          <PreviewConfirmCard
            title={t('preview', { workspace })}
            trigger={<Button size="compact">{t('change')}</Button>}
            open={view.open}
            onOpenChange={view.onOpenChange}
            closeLabel={t('close')}
            consequence={t('consequence', { workspace })}
            confirmLabel={t('confirm')}
            pendingLabel={t('pending')}
            cancelLabel={t('cancel')}
            footer={t('footer')}
            errorMessage={t('failed')}
            onConfirm={view.onConfirm}
            onCancel={() => {}}
          >
            <div className="flex flex-col gap-3">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor={weekId}>{t('choice')}</Label>
                <Select
                  id={weekId}
                  value={view.draft}
                  onChange={(event) => view.onDraftChange(event.target.value as WorkWeek)}
                >
                  {WORK_WEEKS.map((week) => (
                    <option key={week} value={week}>
                      {t(`week.${week}`)}
                    </option>
                  ))}
                </Select>
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor={reasonId}>{t('reason')}</Label>
                <Textarea
                  id={reasonId}
                  required
                  rows={3}
                  maxLength={WORK_WEEK_REASON_MAX}
                  aria-invalid={view.reasonError || undefined}
                  aria-describedby={view.reasonError ? errorId : undefined}
                  value={view.reason}
                  onChange={(event) => view.onReasonChange(event.target.value)}
                />
                {view.reasonError && (
                  <span id={errorId} role="alert" className="text-meta text-err-text">
                    {t('reasonRequired')}
                  </span>
                )}
              </div>
            </div>
          </PreviewConfirmCard>
        )}
      </div>
    </div>
  );
}
