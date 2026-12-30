'use client';

// AIV-P2-055: the live task panel on the Interview scorecard. The Interview artboard (Interview.dc.html) draws the
// guide's live task as text only; this panel is not drawn. Layout choices, each a deviation until the canvas draws it:
// - one "Live task" card in the scorecard's panel slot (above the competency cards, as the meeting summary), not a
//   control inside each competency card: each task names the competency it probes ("Probes …") and "Rate it under …";
// - the guide's tasks are listed with "Reveal task", and "Pick from library" lists the library's; either opens the
//   shared inline preview card (PreviewBanner) with exactly what the candidate will see, where the title, the AI-use
//   policy and the minutes can be changed; "Reveal and copy link" is its one primary button, "Save to library" (guide
//   tasks only) in its "More actions" menu, and "Nothing is sent until you choose Reveal and copy link." its footer;
// - the link is copied and also shown in a read-only field, to copy by hand where the browser refuses;
// - each revealed task reads its status in words ("Not opened yet", "Open · 3 min in", "Answered in 8 min 40 s"), in
//   ink, with no status colour; the answer is shown in a monospace block for code, with the AI use the candidate described;
// - AIV-P2-056: "Make a variant for this candidate" is in the preview card's "More actions" menu; once drafted the card
//   shows the original and the variant side by side (two columns from the medium breakpoint, stacked below it), the
//   variant with its quote of the original and the evidence it probes, "Use this variant" as the one primary button and
//   "Make another" and "Use the original" (back to the original's preview) in the menu;
// - AIV-P2-102: on the live page the intro is the artboard's "Optional. <name> asked for extra time: challenges run 50%
//   longer." without the name (the page names nobody), and a candidate who did not agree to live tasks gets
//   "The candidate did not agree to live tasks.", and one with no answer "… has not been asked about live tasks yet, or has
//   not answered." (AIV-P1-784), in place of the controls (a task goes to the page only on a yes). On the live page (mode `send`) the card is "Live challenges": "Send to candidate" is the preview card's
//   one primary button and nothing is copied; the preview also takes the options of a multiple-choice warm-up, one per
//   line, and a warm-up's answer reads "Warm-up · not counted";
// - AIV-P2-103: InterviewLive.dc.html draws "Explain your own code" as one card per file; here it is a button of the
//   panel's list (the files are read when asked for) that lists the lines the evidence cites in the candidate's own files, each with its
//   competency and question; its preview shows the lines as the candidate will see them, with no variant, library or
//   warm-up controls, since the lines and the question are the candidate's own evidence;
// - "Write a task" (AIV-P1-784) opens the same preview card with the competency and the task to write: neither the guide
//   nor the library may have one, and an interviewer is never stuck; its words are the interviewer's, checked by the server;
// - an AI-allowed task shows "AI use allowed for this task. Using it is not a mark against the candidate." and the AI
//   helper's trail as it is sent: each prompt and reply under its time from opening, in ink, with no status colour.
import { useTranslations } from '@credalent/i18n/react';
import {
  Button,
  Card,
  IconButton,
  Input,
  Label,
  Menu,
  PreviewBanner,
  SegmentedControl,
  Select,
  Textarea,
  type MenuItem,
} from '@credalent/ui';
import { BookmarkPlus, Ellipsis, RefreshCw, Shuffle, Undo2 } from 'lucide-react';
import { useId } from 'react';
import { CodeLabel, OwnCode } from './OwnCode.tsx';
import { AI_POLICIES, MINUTES_MAX, MINUTES_MIN, SCENARIO_MAX, TITLE_MAX } from '@credalent/interviews';
import {
  minSec,
  parseOptions,
  previewSchema,
  type AiPolicy,
  type LiveTaskModel,
  type LiveTaskView,
} from '../domain/liveTask.ts';

const icon = (Icon: typeof Shuffle) => <Icon aria-hidden="true" className="size-4" />;

export function LiveTaskPanel({ model }: { model: LiveTaskModel }) {
  const t = useTranslations('liveTask');
  const policy = useTranslations('liveTaskPage.aiPolicy');
  const titleId = useId();
  const optionsId = useId();
  const minutesId = useId();
  const linkId = useId();
  const headingId = useId();
  const libraryId = useId();
  const ownCodeId = useId();
  const ownForId = useId();
  const ownTextId = useId();
  const nameOf = (competencyId: string) => model.competencies.find((c) => c.competencyId === competencyId)?.name ?? '';
  const guideTasks = model.competencies.filter((c) => c.guideTask);
  const { preview } = model;
  const own = preview?.source.kind === 'own';
  const send = model.mode === 'send';
  // A task goes to the candidate's page only on a yes to live tasks (AIV-P2-102).
  const refused = send && model.sendTo.tasks !== 'agreed';
  const warmUp = parseOptions(model.optionsText) !== undefined;
  const others: MenuItem[] = model.variant
    ? [
        { id: 'another', label: t('makeAnother'), icon: icon(RefreshCw), onSelect: () => void model.onVariant() },
        { id: 'original', label: t('useOriginal'), icon: icon(Undo2), onSelect: model.onOriginal },
      ]
    : !preview || preview.code || preview.source.kind === 'own'
      ? []
      : [
          ...(preview.source.kind === 'guide'
            ? [
                {
                  id: 'library',
                  label: t('saveToLibrary'),
                  icon: icon(BookmarkPlus),
                  disabled: model.saved,
                  onSelect: () => void model.onSaveToLibrary(),
                },
              ]
            : []),
          { id: 'variant', label: t('makeVariant'), icon: icon(Shuffle), onSelect: () => void model.onVariant() },
        ];
  return (
    <Card>
      <section aria-labelledby={headingId} className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <h2 id={headingId} className="font-display text-section text-text">
            {t(send ? 'send.title' : 'title')}
          </h2>
          <p className="max-w-[72ch] text-body text-text-2">{t(send ? 'send.intro' : 'intro')}</p>
          {send && !refused && model.sendTo.longer && (
            <p className="max-w-[72ch] text-body text-text-2">{t('send.longer')}</p>
          )}
          {refused && (
            <p className="text-body font-bold">
              {t(model.sendTo.tasks === 'declined' ? 'errors.no_task_consent' : 'errors.task_consent_unanswered')}
            </p>
          )}
        </div>
        {!preview && model.canReveal && !refused && (
          <ul className="flex flex-col gap-2">
            {guideTasks.map(({ competencyId, name }) => (
              <li key={competencyId} className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-body">{t('guideTask', { competency: name })}</span>
                <Button size="compact" disabled={model.busy} onClick={() => model.onReveal(competencyId)}>
                  {t(send ? 'send.preview' : 'reveal')}
                  <span className="sr-only">{`: ${name}`}</span>
                </Button>
              </li>
            ))}
            <li>
              <Button size="compact" disabled={model.busy} onClick={() => void model.onPick()}>
                {t('pick')}
              </Button>
            </li>
            {model.competencies.some((c) => !c.other) && (
              <li>
                <Button size="compact" disabled={model.busy} onClick={model.onWrite}>
                  {t('own.open')}
                </Button>
              </li>
            )}
            <li>
              <Button size="compact" disabled={model.busy} onClick={() => void model.onOwnCode()}>
                {t('ownCode.title')}
              </Button>
            </li>
          </ul>
        )}
        {!preview && model.library && (
          <section aria-labelledby={libraryId} className="flex flex-col gap-2">
            <h3 id={libraryId} className="text-body font-bold">
              {t('libraryTitle')}
            </h3>
            {model.library.length === 0 ? (
              <p className="text-meta text-text-2">{t('libraryEmpty')}</p>
            ) : (
              <ul className="flex flex-col gap-2">
                {model.library.map((task) => (
                  <li key={task.id} className="flex flex-wrap items-center justify-between gap-2">
                    <span className="flex flex-col text-body">
                      <span className="font-bold">{task.title}</span>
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
        {!preview && model.ownCode && (
          <section aria-labelledby={ownCodeId} className="flex flex-col gap-2">
            <h3 id={ownCodeId} className="text-body font-bold">
              {t('ownCode.listTitle')}
            </h3>
            {model.ownCode.length === 0 ? (
              <p className="text-meta text-text-2">{t('ownCode.empty')}</p>
            ) : (
              <ul className="flex flex-col gap-3">
                {model.ownCode.map((file) => (
                  <li
                    key={`${file.itemId}:${file.finding}`}
                    className="flex flex-wrap items-center justify-between gap-2"
                  >
                    <span className="flex min-w-0 flex-col text-body">
                      <span className="font-mono text-meta font-bold wrap-anywhere">
                        <CodeLabel code={file} />
                      </span>
                      <span>{file.question}</span>
                      <span className="text-meta text-text-2">
                        {t('probes', { competency: nameOf(file.competencyId) })}
                      </span>
                    </span>
                    <Button size="compact" onClick={() => model.onExplain(file, t('ownCode.title'))}>
                      {t('send.preview')}
                      <span className="sr-only">
                        {': '}
                        <CodeLabel code={file} />
                      </span>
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
            confirmLabel={model.variant ? t('useVariant') : t(send ? 'send.confirm' : 'revealAndCopy')}
            pendingLabel={model.variant ? t('useVariant') : t(send ? 'send.confirm' : 'revealAndCopy')}
            cancelLabel={t('cancel')}
            consequence={model.variant ? t('variantNote') : undefined}
            errorMessage={t(`errors.${model.error ?? 'failed'}`)}
            // A title, and 5 to 20 minutes: the server refuses anything else.
            confirmDisabled={
              // One action at a time (AIV-P1-733): a confirm pressed while another runs would be ignored and read as failed.
              model.busy ||
              !previewSchema.safeParse({
                title: preview.title,
                aiPolicy: preview.aiPolicy,
                minutes: preview.minutes,
                options: parseOptions(model.optionsText),
              }).success ||
              (own && !preview.scenario.trim())
            }
            onConfirm={model.onConfirm}
            onCancel={model.onCancel}
            // In a menu: the card is a narrow column, and four buttons take two rows of it (AIV-P1-724).
            secondaryAction={
              model.drafting ? (
                <Button disabled aria-busy>
                  {t('variantDrafting')}
                </Button>
              ) : (
                others.length > 0 && (
                  <Menu
                    trigger={
                      <IconButton
                        label={t('moreActions')}
                        icon={<Ellipsis aria-hidden="true" className="size-4" />}
                        disabled={model.busy}
                      />
                    }
                    items={others}
                  />
                )
              )
            }
          >
            <div className="flex flex-col gap-3">
              <div className="flex flex-col gap-2">
                <Label htmlFor={titleId}>{t('titleLabel')}</Label>
                <Input
                  id={titleId}
                  value={preview.title}
                  maxLength={TITLE_MAX}
                  onChange={(event) => model.onChange({ title: event.target.value })}
                />
              </div>
              {model.variant ? (
                <div className="grid gap-4 md:grid-cols-2">
                  <section aria-label={t('original')} className="flex flex-col gap-2">
                    <h3 className="text-body font-bold">{t('original')}</h3>
                    <p className="whitespace-pre-line">{preview.scenario}</p>
                  </section>
                  <section aria-label={t('variant')} className="flex flex-col gap-2">
                    <h3 className="text-body font-bold">{t('variant')}</h3>
                    <p className="whitespace-pre-line">{model.variant.scenario}</p>
                    <p className="text-meta text-text-2">{t('variantCites', { quote: model.variant.quote })}</p>
                    {model.variant.evidence.map((quote) => (
                      <p key={quote} className="text-meta text-text-2">
                        {t('variantEvidence', { quote })}
                      </p>
                    ))}
                  </section>
                </div>
              ) : own ? (
                <>
                  <div className="flex flex-col gap-2">
                    <Label htmlFor={ownForId}>{t('own.competency')}</Label>
                    <Select
                      id={ownForId}
                      value={preview.source.competencyId}
                      onChange={(event) => model.onChange({ competencyId: event.target.value })}
                    >
                      {model.competencies
                        .filter((c) => !c.other)
                        .map((c) => (
                          <option key={c.competencyId} value={c.competencyId}>
                            {c.name}
                          </option>
                        ))}
                    </Select>
                  </div>
                  <div className="flex flex-col gap-2">
                    <Label htmlFor={ownTextId}>{t('own.scenario')}</Label>
                    <Textarea
                      id={ownTextId}
                      rows={5}
                      maxLength={SCENARIO_MAX}
                      value={preview.scenario}
                      aria-describedby={`${ownTextId}-hint`}
                      onChange={(event) => model.onChange({ scenario: event.target.value })}
                    />
                    <p id={`${ownTextId}-hint`} className="text-meta text-text-2">
                      {t('own.hint')}
                    </p>
                  </div>
                </>
              ) : (
                <p className="max-w-[72ch] whitespace-pre-line">{preview.scenario}</p>
              )}
              {preview.code && <OwnCode code={preview.code} />}
              {/* A warm-up never has the AI helper: no policy to choose. */}
              {!warmUp && (
                <SegmentedControl
                  legend={t('policyLegend')}
                  options={AI_POLICIES.map((value) => ({ value, label: policy(value) }))}
                  value={preview.aiPolicy}
                  onValueChange={(value) => model.onChange({ aiPolicy: value as AiPolicy })}
                />
              )}
              <div className="flex flex-col gap-2">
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
              {!preview.code && (
                <div className="flex flex-col gap-2">
                  <Label htmlFor={optionsId}>{t('optionsLabel')}</Label>
                  <Textarea
                    id={optionsId}
                    rows={3}
                    value={model.optionsText}
                    onChange={(event) => model.onOptions(event.target.value)}
                    aria-describedby={`${optionsId}-hint`}
                  />
                  <p id={`${optionsId}-hint`} className="text-meta text-text-2">
                    {t('optionsHint')}
                  </p>
                </div>
              )}
              <p className="text-meta text-text-2">
                {t('probes', { competency: nameOf(preview.source.competencyId) })}
              </p>
              {/* Mounted empty, so a line that appears is announced. */}
              <output className="block text-meta text-text-2 empty:hidden">{model.saved && t('saved')}</output>
              <p role="alert" className="text-meta font-bold text-err-text empty:hidden">
                {(model.error === 'variant_failed' || model.error === 'variant_duplicate') &&
                  t(`errors.${model.error}`)}
              </p>
            </div>
          </PreviewBanner>
        )}
        {!preview && model.error && (
          <p role="alert" className="text-meta font-bold text-err-text">
            {t(`errors.${model.error}`)}
          </p>
        )}
        {/* Mounted empty, so the line is announced when a task is sent. */}
        <output className="block text-body font-bold empty:hidden">{model.sentNote && t('send.sent')}</output>
        {model.link && (
          <div className="flex flex-col gap-2">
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
      <h3 className="text-body font-bold">{task.title}</h3>
      <p className="text-meta text-text-2">{t('probes', { competency })}</p>
      {task.code && (
        <p className="font-mono text-meta wrap-anywhere">
          <CodeLabel code={task.code} />
        </p>
      )}
      {task.warmUp && <p className="text-meta font-bold">{t('warmUp')}</p>}
      <p className="text-body font-normal tabular-nums">
        {status}
        {task.extraMinutes > 0 && ` · ${t('extraGiven', { minutes: task.extraMinutes })}`}
      </p>
      {/* Mounted empty, so the candidate's request is announced when it arrives. */}
      <output className="block text-body font-bold empty:hidden">{task.timeRequested && t('requested')}</output>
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
      {task.aiPolicy === 'allowed_with_disclosure' && (
        <div className="flex flex-col gap-2">
          <p className="text-meta text-text-2">{t('aiAllowedNote')}</p>
          <h4 className="text-meta font-bold">{t('trailTitle', { count: task.prompts.length })}</h4>
          {task.prompts.length > 0 && (
            <ol className="flex flex-col gap-2">
              {task.prompts.map((turn, i) => (
                <li key={i} className="flex flex-col gap-1 text-body">
                  <span className="text-meta text-text-2 tabular-nums">{t('trailAt', minSec(turn.seconds))}</span>
                  <span className="whitespace-pre-line">
                    <strong className="font-bold">{t('trailPrompt')}</strong> {turn.prompt}
                  </span>
                  <span className="whitespace-pre-line">
                    <strong className="font-bold">{t('trailReply')}</strong> {turn.reply}
                  </span>
                </li>
              ))}
            </ol>
          )}
        </div>
      )}
      {task.answer !== null && (
        <div className="flex flex-col gap-2">
          <span className="text-meta font-bold">{t('answerLabel', { format: t(`format.${task.answerFormat}`) })}</span>
          {task.answer ? (
            <pre
              className={`rounded-control border border-border bg-surface-subtle p-3 break-words whitespace-pre-wrap ${task.answerFormat === 'code' ? 'font-mono text-meta leading-5' : 'font-sans text-body'}`}
            >
              {task.answer}
            </pre>
          ) : (
            <p className="text-meta text-text-2">{t('noAnswer')}</p>
          )}
          {task.aiPolicy === 'allowed_with_disclosure' && (
            <p className="text-body">
              <strong className="font-bold">{t('disclosureLabel')}</strong> {task.disclosure || t('noDisclosure')}
            </p>
          )}
          <p className="text-meta text-text-2">{t(task.warmUp ? 'warmUpNote' : 'rateNote', { competency })}</p>
        </div>
      )}
    </li>
  );
}
