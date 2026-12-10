'use client';

// AIV-P2-055: the live task panel on the Interview scorecard. The Interview artboard (Interview.dc.html) draws the
// guide's live task as text only; this panel is not drawn. Layout choices, each a deviation until the canvas draws it:
// - one "Live task" card in the scorecard's panel slot (above the competency cards, as the meeting summary), not a
//   control inside each competency card: each task names the competency it probes ("Probes …") and "Rate it under …";
// - the guide's tasks are listed with "Reveal task", and "Pick from library" lists the library's; either opens the
//   shared inline preview card (PreviewBanner) with exactly what the candidate will see, where the title, the AI-use
//   policy and the minutes can be changed; "Reveal and copy link" is its one primary button, "Save to library" (guide
//   tasks only) a secondary one, and "Nothing is sent until you choose Reveal and copy link." its footer;
// - the link is copied and also shown in a read-only field, to copy by hand where the browser refuses;
// - each revealed task reads its status in words ("Not opened yet", "Open · 3 min in", "Answered in 8 min 40 s"), in
//   ink, with no status colour; the answer is shown in a monospace block for code, with the AI use the candidate described.
import { useTranslations } from '@credalent/i18n/react';
import { Button, Card, Input, Label, PreviewBanner, SegmentedControl } from '@credalent/ui';
import { useId } from 'react';
import { MINUTES_MAX, MINUTES_MIN, TITLE_MAX } from '@credalent/interviews';
import { minSec, previewSchema, type AiPolicy, type LiveTaskModel, type LiveTaskView } from '../domain/liveTask.ts';

const POLICIES: readonly AiPolicy[] = ['allowed_with_disclosure', 'not_allowed'];

export function LiveTaskPanel({ model }: { model: LiveTaskModel }) {
  const t = useTranslations('liveTask');
  const policy = useTranslations('liveTaskPage.aiPolicy');
  const titleId = useId();
  const minutesId = useId();
  const linkId = useId();
  const nameOf = (competencyId: string) => model.competencies.find((c) => c.competencyId === competencyId)?.name ?? '';
  const guideTasks = model.competencies.filter((c) => c.guideTask);
  const { preview } = model;
  return (
    <Card>
      <section aria-labelledby="live-task" className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <h2 id="live-task" className="font-display text-section text-text">
            {t('title')}
          </h2>
          <p className="max-w-[72ch] text-body text-text-2">{t('intro')}</p>
        </div>
        {!preview && model.canReveal && (
          <ul className="flex flex-col gap-2">
            {guideTasks.map(({ competencyId, name }) => (
              <li key={competencyId} className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-body">{t('guideTask', { competency: name })}</span>
                <Button size="compact" disabled={model.busy} onClick={() => model.onReveal(competencyId)}>
                  {t('reveal')}
                  <span className="sr-only">{`: ${name}`}</span>
                </Button>
              </li>
            ))}
            <li>
              <Button size="compact" disabled={model.busy} onClick={() => void model.onPick()}>
                {t('pick')}
              </Button>
            </li>
          </ul>
        )}
        {!preview && model.library && (
          <section aria-labelledby="task-library" className="flex flex-col gap-2">
            <h3 id="task-library" className="text-body font-semibold">
              {t('libraryTitle')}
            </h3>
            {model.library.length === 0 ? (
              <p className="text-meta text-text-2">{t('libraryEmpty')}</p>
            ) : (
              <ul className="flex flex-col gap-2">
                {model.library.map((task) => (
                  <li key={task.id} className="flex flex-wrap items-center justify-between gap-2">
                    <span className="flex flex-col text-body">
                      <span className="font-semibold">{task.title}</span>
                      <span className="text-meta text-text-2">
                        {t('probes', { competency: nameOf(task.competencyId) })}
                      </span>
                    </span>
                    <Button size="compact" onClick={() => model.onUse(task)}>
                      {t('useTask', { title: task.title })}
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}
        {preview && (
          <PreviewBanner
            title={t('previewTitle')}
            confirmLabel={t('revealAndCopy')}
            pendingLabel={t('revealAndCopy')}
            cancelLabel={t('cancel')}
            footer={t('previewNote')}
            errorMessage={t(`errors.${model.error ?? 'failed'}`)}
            // A title, and 5 to 20 minutes: the server refuses anything else.
            confirmDisabled={
              !previewSchema.safeParse({ title: preview.title, aiPolicy: preview.aiPolicy, minutes: preview.minutes })
                .success
            }
            onConfirm={model.onConfirm}
            onCancel={model.onCancel}
            {...(preview.source.kind === 'guide' && {
              secondaryAction: (
                <Button disabled={model.saved || model.busy} onClick={() => void model.onSaveToLibrary()}>
                  {t('saveToLibrary')}
                </Button>
              ),
            })}
          >
            <div className="flex flex-col gap-3">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor={titleId}>{t('titleLabel')}</Label>
                <Input
                  id={titleId}
                  value={preview.title}
                  maxLength={TITLE_MAX}
                  onChange={(event) => model.onChange({ title: event.target.value })}
                />
              </div>
              <p className="max-w-[72ch] whitespace-pre-line">{preview.scenario}</p>
              <SegmentedControl
                legend={t('policyLegend')}
                options={POLICIES.map((value) => ({ value, label: policy(value) }))}
                value={preview.aiPolicy}
                onValueChange={(value) => model.onChange({ aiPolicy: value as AiPolicy })}
              />
              <div className="flex flex-col gap-1.5">
                <Label htmlFor={minutesId}>{t('minutesLabel')}</Label>
                <Input
                  id={minutesId}
                  type="number"
                  className="w-28"
                  min={MINUTES_MIN}
                  max={MINUTES_MAX}
                  value={preview.minutes}
                  onChange={(event) => model.onChange({ minutes: Number(event.target.value) })}
                />
              </div>
              <p className="text-meta text-text-2">
                {t('probes', { competency: nameOf(preview.source.competencyId) })}
              </p>
              {/* Mounted empty, so a line that appears is announced. */}
              <output className="block text-meta text-text-2 empty:hidden">{model.saved && t('saved')}</output>
            </div>
          </PreviewBanner>
        )}
        {!preview && model.error && (
          <p role="alert" className="text-meta font-semibold text-err-text">
            {t(`errors.${model.error}`)}
          </p>
        )}
        {model.link && (
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={linkId}>{t('copyLabel')}</Label>
            <Input id={linkId} readOnly value={model.link.url} onFocus={(event) => event.target.select()} />
            {model.link.copied && <output className="block text-meta text-text-2">{t('copied')}</output>}
          </div>
        )}
        {model.tasks.length > 0 && (
          <ul className="flex flex-col gap-3">
            {model.tasks.map((task) => (
              <Task key={task.id} task={task} competency={nameOf(task.competencyId)} model={model} />
            ))}
          </ul>
        )}
      </section>
    </Card>
  );
}

function Task({ task, competency, model }: { task: LiveTaskView; competency: string; model: LiveTaskModel }) {
  const t = useTranslations('liveTask');
  const open = task.status === 'revealed' || task.status === 'opened';
  const time = minSec(task.seconds ?? 0);
  const status =
    task.status === 'revealed'
      ? t('status.revealed')
      : task.status === 'opened'
        ? t('status.opened', { minutes: time.minutes })
        : task.status === 'submitted'
          ? t('status.submitted', time)
          : task.seconds === null
            ? t('status.closed')
            : t('status.closedAnswered', time);
  return (
    <li className="flex flex-col gap-2 border-t border-border pt-3">
      <h3 className="text-body font-semibold">{task.title}</h3>
      <p className="text-meta text-text-2">{t('probes', { competency })}</p>
      <p className="text-body font-medium tabular-nums">
        {status}
        {task.extraMinutes > 0 && ` · ${t('extraGiven', { minutes: task.extraMinutes })}`}
      </p>
      {/* Mounted empty, so the candidate's request is announced when it arrives. */}
      <output className="block text-body font-semibold empty:hidden">{task.timeRequested && t('requested')}</output>
      {open && (
        <div className="flex flex-wrap gap-2">
          <Button size="compact" disabled={model.busy} onClick={() => void model.onExtend(task.id)}>
            {t('giveTime')}
          </Button>
          <Button size="compact" disabled={model.busy} onClick={() => void model.onClose(task.id)}>
            {t('close')}
          </Button>
        </div>
      )}
      {task.answer !== null && (
        <div className="flex flex-col gap-1.5">
          <span className="text-meta font-semibold">
            {t('answerLabel', { format: t(`format.${task.answerFormat}`) })}
          </span>
          {task.answer ? (
            <pre
              className={`rounded-control border border-border bg-surface-subtle p-3 break-words whitespace-pre-wrap ${task.answerFormat === 'code' ? 'font-mono text-[13px] leading-5' : 'font-sans text-body'}`}
            >
              {task.answer}
            </pre>
          ) : (
            <p className="text-meta text-text-2">{t('noAnswer')}</p>
          )}
          {task.aiPolicy === 'allowed_with_disclosure' && (
            <p className="text-body">
              <strong className="font-semibold">{t('disclosureLabel')}</strong> {task.disclosure || t('noDisclosure')}
            </p>
          )}
          <p className="text-meta text-text-2">{t('rateNote', { competency })}</p>
        </div>
      )}
    </li>
  );
}
