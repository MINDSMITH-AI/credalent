'use client';

import { useTimeZone, useTranslations, zoneLabel } from '@credalent/i18n/react';
import { Button, Card, Dialog, DialogFooter, Empty, IconButton, Label, Pager, Textarea } from '@credalent/ui';
import { Trash2 } from 'lucide-react';
import { useId } from 'react';
import { NOTES_PAGE, type NotesView } from '../domain/notes.ts';

// AIV-P1-208: "Notes" on the candidate evidence profile. The Candidate artboard (docs/01-design/artboards/Candidate.dc.html)
// draws no notes panel; this ticket adds it. Deviations, each for this ticket or a rule:
// - a full-width card below "Why" and "Ask in the interview", in the style of that card (the shared Card, the
//   section heading and 14 px body);
// - "Add note" is a secondary button: the profile keeps its one primary action (DESIGN.md);
// - each note's time is in the workspace's time zone, named, as the Audit trail writes it;
// - "Delete" asks first in the shared Dialog; the dialog's Delete is its one primary button.

export function NotesPanel({ view }: { view: NotesView }) {
  const t = useTranslations('candidateProfile.notes');
  const tHistory = useTranslations('candidateProfile.history');
  const tp = useTranslations('pager');
  const timeZone = useTimeZone();
  const id = useId();
  const pages = Math.max(1, Math.ceil(view.notes.length / NOTES_PAGE));
  const page = Math.min(view.page, pages - 1);
  return (
    <Card>
      <section aria-labelledby="notes" className="flex flex-col gap-4">
        <h2 id="notes" tabIndex={-1} className="scroll-mt-6 font-display text-section text-text">
          {t('title')}
        </h2>
        <form
          className="flex flex-col gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            view.onAdd();
          }}
        >
          <Label htmlFor={`${id}-body`}>{t('label')}</Label>
          <Textarea
            id={`${id}-body`}
            rows={3}
            required
            // The browser keeps no copy: a note about a candidate is not kept in its form history (AGENTS.md 1.2).
            autoComplete="off"
            value={view.draft}
            aria-invalid={view.tooLong || undefined}
            aria-describedby={view.tooLong ? `${id}-limit` : undefined}
            onChange={(event) => view.onDraftChange(event.target.value)}
          />
          {view.tooLong && (
            <p id={`${id}-limit`} className="text-meta font-bold text-err-text">
              {t('tooLong')}
            </p>
          )}
          {view.failed && (
            <p role="alert" className="text-meta font-bold text-err-text">
              {t('failed')}
            </p>
          )}
          <div>
            <Button type="submit" disabled={view.pending}>
              {t('add')}
            </Button>
          </div>
        </form>
        {view.notes.length === 0 ? (
          <Empty level={3} title={t('empty')} />
        ) : (
          <>
            <ol aria-label={t('listLabel')} className="flex flex-col">
              {view.notes.slice(page * NOTES_PAGE, (page + 1) * NOTES_PAGE).map((note) => (
                <li
                  key={note.id}
                  className="flex flex-col gap-1 border-border not-first:mt-3 not-first:border-t not-first:pt-3"
                >
                  <span id={`${id}-${note.id}`} className="text-body font-bold text-text">
                    {note.authorName ?? t('byUnknown')}{' '}
                    <span className="font-normal text-text-2 tabular-nums">
                      {tHistory('atTime', { at: new Date(note.at), timeZone: zoneLabel(timeZone) })}
                    </span>
                  </span>
                  <p className="text-body whitespace-pre-wrap text-text">{note.body}</p>
                  {note.mine && (
                    <div>
                      <Dialog
                        open={view.confirming === note.id}
                        onOpenChange={(open) => view.onConfirmChange(open ? note.id : null)}
                        title={t('deleteTitle')}
                        description={t('deleteBody')}
                        closeLabel={t('close')}
                        closeDisabled={view.pending}
                        trigger={
                          <IconButton
                            label={t('delete')}
                            aria-describedby={`${id}-${note.id}`}
                            icon={<Trash2 aria-hidden="true" className="size-4" />}
                          />
                        }
                      >
                        <DialogFooter
                          cancel={
                            <Button type="button" onClick={() => view.onConfirmChange(null)} disabled={view.pending}>
                              {t('cancel')}
                            </Button>
                          }
                          main={
                            <Button type="button" variant="primary" onClick={view.onDelete} disabled={view.pending}>
                              {t('confirmDelete')}
                            </Button>
                          }
                        />
                      </Dialog>
                    </div>
                  )}
                </li>
              ))}
            </ol>
            {view.notes.length > NOTES_PAGE && (
              <Pager
                page={page}
                pages={pages}
                onPage={view.onPage}
                summary={tp('summary', {
                  from: page * NOTES_PAGE + 1,
                  to: Math.min(view.notes.length, (page + 1) * NOTES_PAGE),
                  total: view.notes.length,
                })}
                label={t('pages')}
                previousLabel={tp('previous')}
                nextLabel={tp('next')}
                status={tp('status', { page: page + 1, pages })}
              />
            )}
          </>
        )}
      </section>
    </Card>
  );
}
