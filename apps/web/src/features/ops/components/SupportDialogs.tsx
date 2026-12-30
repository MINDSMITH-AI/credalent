'use client';

// The support console's dialogs (AIV-P2-187, AIV-P2-188). The artboards draw their buttons only, so the dialogs are
// the shared Dialog with the shared fields.
import { useTranslations } from '@credalent/i18n/react';
import {
  Button,
  Dialog,
  DialogClose,
  DialogFooter,
  Field,
  Input,
  Select,
  Pager,
  RadioGroup,
  Textarea,
} from '@credalent/ui';
import { STUCK, SUBJECTS, type Stuck, type Subject } from '@credalent/support';
import type { AssignView, NewRequestView, SavedAnswer, SavedAnswersView, TeamMember } from '../domain/support.ts';
import { SupportError } from './SupportParts.tsx';

/** 10 saved answers a page, as every list. */
const PAGE = 10;

export function AssignDialog({ view, team, me }: { view: AssignView; team: TeamMember[]; me: string }) {
  const t = useTranslations('ops.support');
  const tc = useTranslations('ops.support.dialog');
  return (
    <Dialog
      title={t('assign.title', { number: view.target?.number ?? '' })}
      closeLabel={tc('close')}
      open={view.target !== null}
      onOpenChange={(open) => !open && view.onClose()}
    >
      <form
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          view.onConfirm();
        }}
      >
        <RadioGroup
          legend={t('assign.legend')}
          required
          value={view.assignee}
          onValueChange={view.onAssigneeChange}
          options={team.map((member) => ({
            value: member.id,
            label: t('assign.person', {
              name: member.id === me ? t('assign.self', { name: member.name }) : member.name,
              load: t('load', { count: member.open }),
            }),
          }))}
        />
        <DialogFooter
          cancel={
            <DialogClose asChild>
              <Button variant="secondary">{tc('cancel')}</Button>
            </DialogClose>
          }
          main={
            <Button variant="primary" type="submit" disabled={view.pending || !view.assignee}>
              {t('assign.confirm')}
            </Button>
          }
        >
          <SupportError error={view.error} />
        </DialogFooter>
      </form>
    </Dialog>
  );
}

export function SavedAnswersDialog({ view, answers }: { view: SavedAnswersView; answers: SavedAnswer[] }) {
  const t = useTranslations('ops.support.answers');
  const tForm = useTranslations('forms');
  const tc = useTranslations('ops.support.dialog');
  const tp = useTranslations('pager');
  const pages = Math.max(1, Math.ceil(answers.length / PAGE));
  const page = Math.min(view.page, pages - 1);
  const editing = answers.some((a) => a.id === view.form.id);
  return (
    <Dialog
      title={t('title')}
      description={t('description')}
      closeLabel={tc('close')}
      open={view.open}
      onOpenChange={view.onOpenChange}
    >
      {answers.length === 0 ? (
        <p className="text-meta text-text-2">{t('empty')}</p>
      ) : (
        <>
          <ul className="flex flex-col">
            {answers.slice(page * PAGE, (page + 1) * PAGE).map((answer) => (
              <li key={answer.id} className="flex items-center gap-2 border-t border-border py-2">
                <span className="min-w-0 flex-1 truncate text-body text-text">{answer.title}</span>
                <Button
                  variant="ghost"
                  aria-label={t('editNamed', { title: answer.title })}
                  onClick={() => view.onEdit(answer)}
                >
                  {t('edit')}
                </Button>
                <Button
                  variant="ghost"
                  disabled={view.pending}
                  aria-label={t('removeNamed', { title: answer.title })}
                  onClick={() => view.onRemove(answer.id)}
                >
                  {t('remove')}
                </Button>
              </li>
            ))}
          </ul>
          {pages > 1 && (
            <Pager
              page={page}
              pages={pages}
              onPage={view.onPage}
              label={tp('label')}
              previousLabel={tp('previous')}
              nextLabel={tp('next')}
              status={tp('status', { page: page + 1, pages })}
            />
          )}
        </>
      )}
      <form
        className="mt-4 flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          view.onSave();
        }}
      >
        <Field label={t('name')}>
          {(control) => (
            <Input
              {...control}
              required
              maxLength={100}
              value={view.form.title}
              onChange={(e) => view.onFormChange({ ...view.form, title: e.target.value })}
            />
          )}
        </Field>
        <Field label={t('text')} help={t('noPersonalData')}>
          {(control) => (
            <Textarea
              {...control}
              required
              rows={4}
              maxLength={5000}
              value={view.form.text}
              onChange={(e) => view.onFormChange({ ...view.form, text: e.target.value })}
            />
          )}
        </Field>
        <DialogFooter
          cancel={
            editing && (
              <Button variant="secondary" onClick={view.onCancelEdit}>
                {t('cancelEdit')}
              </Button>
            )
          }
          main={
            <Button variant="primary" type="submit" disabled={view.pending}>
              {editing ? tForm('save') : t('add')}
            </Button>
          }
        >
          <SupportError error={view.error} />
        </DialogFooter>
      </form>
    </Dialog>
  );
}

export function NewRequestDialog({ view }: { view: NewRequestView }) {
  const t = useTranslations('ops.support.new');
  const ts = useTranslations('ops.support');
  const tc = useTranslations('ops.support.dialog');
  const tForm = useTranslations('forms');
  const { form } = view;
  return (
    <Dialog title={t('title')} closeLabel={tc('close')} open={view.open} onOpenChange={view.onOpenChange}>
      {form && (
        <form
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            view.onSubmit();
          }}
        >
          <Field label={t('workspace')}>
            {(control) => (
              <Select
                {...control}
                required
                disabled={view.fixed}
                value={form.workspaceId}
                onChange={(e) => view.onChange({ workspaceId: e.target.value })}
              >
                <option value="">{view.workspaces ? t('choose') : t('loading')}</option>
                {view.workspaces?.map(({ id, name }) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label={t('member')} help={t('memberHint')}>
            {(control) => (
              <Input
                {...control}
                required
                type="email"
                autoComplete="off"
                maxLength={254}
                value={form.memberEmail}
                onChange={(e) => view.onChange({ memberEmail: e.target.value })}
              />
            )}
          </Field>
          <Field label={t('subject')}>
            {(control) => (
              <Select
                {...control}
                value={form.subject}
                onChange={(e) => view.onChange({ subject: e.target.value as Subject })}
              >
                {SUBJECTS.map((subject) => (
                  <option key={subject} value={subject}>
                    {ts(`subjects.${subject}`)}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label={t('stuck')}>
            {(control) => (
              <Select
                {...control}
                value={form.stuck}
                onChange={(e) => view.onChange({ stuck: e.target.value as Stuck })}
              >
                {STUCK.map((stuck) => (
                  <option key={stuck} value={stuck}>
                    {ts(`stuck.${stuck}`)}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label={t('requestTitle')}>
            {(control) => (
              <Input
                {...control}
                required
                maxLength={200}
                value={form.title}
                onChange={(e) => view.onChange({ title: e.target.value })}
              />
            )}
          </Field>
          <Field label={t('text')} help={t('noNames')}>
            {(control) => (
              <Textarea
                {...control}
                required
                rows={4}
                maxLength={5000}
                value={form.text}
                onChange={(e) => view.onChange({ text: e.target.value })}
              />
            )}
          </Field>
          <DialogFooter
            cancel={
              <DialogClose asChild>
                <Button variant="secondary">{tc('cancel')}</Button>
              </DialogClose>
            }
            main={
              <Button variant="primary" type="submit" disabled={view.pending}>
                {tForm('save')}
              </Button>
            }
          >
            <SupportError error={view.error} />
          </DialogFooter>
        </form>
      )}
    </Dialog>
  );
}
