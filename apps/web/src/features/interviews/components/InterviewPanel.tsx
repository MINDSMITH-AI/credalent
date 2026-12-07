'use client';
// AIV-P1-305: the chosen interview in a side panel, with the list's own actions (ActionCell, RowAction) and nothing rebuilt.
import { useTranslations } from '@credalent/i18n/react';
import { Dialog, buttonClassName } from '@credalent/ui';
import { use } from 'react';
import type { CalendarView } from '../domain/calendar.ts';
import type { InterviewRow } from '../domain/interviews.ts';
import { ActionCell, RowActions, StatusChip } from './InterviewsList.tsx';

type PanelProps = { view: Pick<CalendarView, 'selected' | 'onClose' | 'onLeave' | 'onCloseFocus'> };

export function InterviewPanel({ view: { selected: entry, onClose, onLeave, onCloseFocus } }: PanelProps) {
  const t = useTranslations('interviews');
  const actions = use(RowActions);
  const { onMeetingLink, onPanel, onSchedule, planNext } = actions;
  const first = entry?.rows[0];
  return (
    <Dialog
      side
      open={entry !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      onCloseAutoFocus={onCloseFocus}
      title={
        first
          ? t('calendar.panelTitle', {
              round: first.roundName ?? t('roundNumber', { n: first.round }),
              name: first.candidate ?? t('unnamed'),
            })
          : ''
      }
      description={first && t('when.at', { at: new Date(entry?.start ?? '') })}
      closeLabel={t('calendar.panelClose')}
    >
      {entry && first && (
        <RowActions
          value={{
            ...actions,
            // An action that opens a dialog closes the panel first, so two dialogs never stack.
            onMeetingLink: onMeetingLink && ((row) => onLeave(() => onMeetingLink(row))),
            onSchedule: onSchedule && ((row) => onLeave(() => onSchedule(row))),
            onPanel: onPanel && ((row, mode) => onLeave(() => onPanel(row, mode))),
          }}
        >
          <div className="flex flex-col gap-4">
            <p className="text-body font-semibold">{first.job}</p>
            {entry.rows.map((row) => (
              <section
                key={row.id}
                aria-label={row.interviewer ?? t('you')}
                className="flex flex-col gap-2 border-t border-border pt-3"
              >
                <p className="flex flex-wrap items-center gap-2">
                  <span>{row.interviewer ?? t('you')}</span>
                  <StatusChip status={row.status} />
                </p>
                <Call row={row} />
                <ActionCell row={row} />
                {/* Said here too: the page's own line is behind the panel. Mounted first, so its text is announced. */}
                <output className="text-meta text-text-2">
                  {planNext?.outcome && planNext.interviewId === row.id && t(`planNextOutcome.${planNext.outcome}`)}
                </output>
              </section>
            ))}
          </div>
        </RowActions>
      )}
    </Dialog>
  );
}

/** The call: a join link in a new window for who may read it, else only which tool is saved (AIV-P1-197). */
function Call({ row }: { row: InterviewRow }) {
  const t = useTranslations();
  if (!row.meetingTool) return null;
  const tool = t(`interviews.meetingTool.${row.meetingTool}`);
  if (!row.meetingUrl) return <p className="text-meta text-text-2">{t('scorecard.linkSaved', { tool })}</p>;
  return (
    <a
      href={row.meetingUrl}
      target="_blank"
      rel="noopener noreferrer"
      className={`${buttonClassName('secondary')} self-start`}
    >
      {t('scorecard.live.join', { tool })}
      <span className="sr-only"> {t('scorecard.live.newWindow')}</span>
    </a>
  );
}
