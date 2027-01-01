'use client';
// Deviation (AIV-P1-165 §15): copy follows the plain-words pass ("scoring guide", "evidence score", provenance in
// plain words, "N of 100"), not the artboard's terms.

import { useTranslations } from '@credalent/i18n/react';
import {
  Button,
  buttonClassName,
  CardRadioGroup,
  Checkbox,
  Dialog,
  DialogClose,
  DialogFooter,
  FilePicker,
  SuccessBanner,
  TabRadioGroup,
  UploadIcon,
} from '@credalent/ui';
import { Briefcase, Check, CircleCheck, Mail, Plus, Table2, Upload, Users } from 'lucide-react';
import type { Route } from 'next';
import Link from 'next/link';
import { useId, type ComponentProps, type ReactNode } from 'react';
import { CvFileRow, errorIcon } from './CvFileRow.tsx';
import {
  RIGHT_TO_PROCESS_KEY,
  SOURCE_OPTIONS,
  type AddApplicantsResult,
  type CheckCvsResult,
  type CvRow,
  type SheetPick,
  type summariseCheck,
  type UploadSource,
} from '../domain/addApplicants.ts';
import type { LeftOut, PickRefusal } from '../domain/pickCvs.ts';

// A folder can leave out thousands: the rest are counted, not drawn.
const LEFT_OUT_SHOWN = 100;

// AIV-P1-019, AIV-P1-165: "Add CVs", built from the owner's mock of 20 Dec 2026 (the standard file-import dialog):
// title and job, "Application source" cards, "CV files | CSV / Excel", the drop zone, "Review files", the confirmation,
// and a footer with the ready count, Cancel and "Add N CVs". Deviations from the mock:
// - the second line of a file is what the check knows before adding: a name only for someone already in Credalent, as a
//   CV is read only after it is added under the confirmation (AIV-P1-104), so a new file reads "New candidate", not a
//   detected name;
// - the confirmation keeps its stored wording (RIGHT_TO_PROCESS_KEY, versioned: each batch records the key);
// - the dialog keeps the one shared width (owner, 7 Dec 2026), narrower than the mock;
// - "CSV / Excel" uploads here; matching the columns and checking the rows stay on the sheet's own page, whose table
//   needs the width. Source cards and the confirmation belong to CVs only: a sheet's source is "Spreadsheet" and it is
//   confirmed on that page. The switch is held while a CV waits to be added, or a sheet is on its way, with a line why;
// - AIV-P1-111: an uploading file has its own bar; "Remove" takes a ready or refused file off the list and focus moves
//   to the next one, or to the list; past the list's limit, one line says how many were left out;
// - AIV-P2-166: the mock has no zip or folder: the picker takes a .zip, a "Choose a folder" button sits under the
//   limits, one line says why a zip or folder was refused, and "Left out" lists its files that are not CVs;
// - a file that passed the upload check reads "Uploaded", not "Ready": nothing has read it yet (AIV-P1-776);
// - after a save, with nothing new waiting, the one primary button is "Go to ranking".

export type AddApplicantsDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** '' until the recruiter chooses: there is no default source. */
  source: string;
  onSourceChange: (source: string) => void;
  accept: string;
  onSelectCvs: (files: File[]) => void;
  rows: CvRow[];
  /** How many files of the last pick were left out by `max`. */
  over: number;
  /** The most CVs that may wait on the list. */
  max: number;
  onSelectFolder: (reading: Promise<{ file: File; path: string }[]>) => void;
  /** Files of a zip or folder that are not CVs to upload (AIV-P2-166). */
  leftOut: LeftOut[];
  pickErrors: PickRefusal[];
  /** A zip or folder is being read. */
  opening: boolean;
  readyCount: number;
  /** Rows not yet added, and those of them that could not be used, for the status line (AIV-P1-111). */
  unsavedCount: number;
  failedCount: number;
  /** The check before adding over the rows not yet added (AIV-P1-102). */
  check: ReturnType<typeof summariseCheck>;
  /** Some ready CV is still being checked: it cannot be added yet. */
  checking: boolean;
  checkError: Exclude<CheckCvsResult, { ok: true }>['error'] | null;
  /** Takes a ready or refused row off the list. */
  onRemove: (key: string) => void;
  /** Sends again a row whose upload did not finish; the other rows stay as they are (AIV-P1-267). */
  onRetry: (key: string) => void;
  /** The job's title, named in the confirmation line. */
  jobTitle: string;
  confirmed: boolean;
  onConfirmedChange: (confirmed: boolean) => void;
  canSubmit: boolean;
  pending: boolean;
  result: AddApplicantsResult | null;
  /** The save threw; the CVs and source stay. A key under `access`. */
  failure: 'saveFailed' | 'saveForbidden' | null;
  onSubmit: () => void;
  /** Set once a save added CVs and nothing new waits: "Go to ranking" becomes the primary button. */
  rankingHref: string | null;
  /** "CV files" or "CSV / Excel" (AIV-P1-103); the switch is drawn only with `sheet`. */
  mode: 'cv' | 'sheet';
  onModeChange: (mode: string) => void;
  /** Left out on the CV upload link's page (AIV-P1-231), which adds CVs only. */
  sheet?: SheetPick | undefined;
  /**
   * The button that opens the dialog; by default "Add CVs" with the Rubric artboard's upload arrow. Null: none, the page
   * opens it with the files already chosen (Add CVs in Simple mode, AIV-P1-267), and says where focus returns.
   */
  trigger?: ReactNode;
  onCloseAutoFocus?: ComponentProps<typeof Dialog>['onCloseAutoFocus'];
};

const SOURCE_ICONS: Record<UploadSource, ReactNode> = {
  linkedin: <LinkedInIcon />,
  referral: <Users aria-hidden="true" className="size-7" />,
  email: <Mail aria-hidden="true" className="size-7" />,
  whatsapp: <WhatsAppIcon />,
  careers_page: <Briefcase aria-hidden="true" className="size-7 text-action-text" />,
};

export function AddApplicantsDialog(props: AddApplicantsDialogProps) {
  const t = useTranslations('addApplicants');
  const tf = useTranslations('files');
  const ta = useTranslations('access');
  const ts = useTranslations('sheetImport');
  const tc = useTranslations();
  const hintId = useId();
  const reviewId = useId();
  const heldId = useId();
  const leftOutId = useId();
  const { result, rows, sheet } = props;
  const sheetMode = props.mode === 'sheet' && sheet !== undefined;
  const refusal = result && !result.ok ? result.error : props.checkError;
  // A CV upload's refusal belongs to the CV tab.
  const error = sheetMode
    ? null
    : props.failure
      ? ta(props.failure)
      : refusal
        ? refusal === 'jobNotFound' ||
          refusal === 'confirmationRequired' ||
          refusal === 'alreadyAdded' ||
          refusal === 'linkExpired'
          ? t(refusal)
          : tf(refusal)
        : null;
  const { check, pickErrors } = props;
  const pickError =
    pickErrors
      .map(({ name, error: code }) => {
        const why = t(`pickErrors.${code}`, { max: props.max });
        // With several zips in one pick, each line says which.
        return pickErrors.length > 1 ? t('pickErrorNamed', { name, why }) : why;
      })
      .join(' ') || null;
  // Beside the button, as the box and the source can be scrolled out of view (AIV-P1-782).
  const hint = props.checking
    ? t('checkingHint')
    : !props.source
      ? t('sourceHint')
      : !props.confirmed
        ? t('confirmHint')
        : null;
  const allReady = props.unsavedCount > 0 && props.readyCount === props.unsavedCount;
  const added = rows.some((r) => r.added);
  // Leaving for the sheet would discard CVs not yet added, and a sheet on its way takes the page over: the switch waits.
  const switchHeld =
    props.opening ||
    props.unsavedCount > props.failedCount ||
    (sheet !== undefined && (sheet.pending || sheet.upload.phase === 'uploading' || sheet.upload.phase === 'checking'));
  return (
    <Dialog
      open={props.open}
      onOpenChange={props.onOpenChange}
      title={t('title')}
      description={props.jobTitle}
      closeLabel={t('close')}
      trigger={
        props.trigger === undefined ? (
          <Button>
            <UploadIcon />
            {t('open')}
          </Button>
        ) : (
          props.trigger
        )
      }
      {...(props.onCloseAutoFocus && { onCloseAutoFocus: props.onCloseAutoFocus })}
    >
      <form
        noValidate
        className="flex flex-col gap-5"
        onSubmit={(event) => {
          event.preventDefault();
          if (!sheetMode) props.onSubmit();
        }}
      >
        {!sheetMode && (
          <CardRadioGroup
            legend={t('source')}
            name="source"
            required
            options={SOURCE_OPTIONS.map((value) => ({
              value,
              label: (
                <>
                  {SOURCE_ICONS[value]}
                  <span>{t(`sources.${value}`)}</span>
                  <span
                    data-tick
                    aria-hidden="true"
                    className="absolute end-2 top-2 hidden size-5 place-items-center rounded-full bg-action text-on-action"
                  >
                    <Check className="size-3.5" />
                  </span>
                </>
              ),
            }))}
            value={props.source}
            onValueChange={props.onSourceChange}
          />
        )}
        <div className="flex flex-col items-start gap-3">
          <h3 className="text-card font-bold text-text">{t('upload')}</h3>
          {sheet && (
            <TabRadioGroup
              legend={t('mode.label')}
              disabled={switchHeld}
              {...(switchHeld && !sheetMode && { 'aria-describedby': heldId })}
              options={[
                {
                  value: 'cv',
                  label: (
                    <>
                      <Upload aria-hidden="true" className="size-4" />
                      {t('mode.cv')}
                    </>
                  ),
                },
                {
                  value: 'sheet',
                  label: (
                    <>
                      <Table2 aria-hidden="true" className="size-4" />
                      {t('mode.sheet')}
                    </>
                  ),
                },
              ]}
              value={props.mode}
              onValueChange={props.onModeChange}
            />
          )}
          {sheet && switchHeld && !sheetMode && (
            <p id={heldId} className="text-meta text-text-2">
              {t('mode.held')}
            </p>
          )}
          <div className="w-full">
            {sheetMode ? (
              <FilePicker
                key="sheet"
                zone
                dropText={t('sheetDrop')}
                label={t('choose')}
                hint={t('sheetLimits')}
                accept={sheet.accept}
                onSelect={(files) => files[0] && sheet.onSelectFile(files[0])}
                disabled={sheet.upload.phase === 'uploading' || sheet.upload.phase === 'checking' || sheet.pending}
                progress={sheet.upload.phase === 'uploading' ? sheet.upload.percent : null}
                status={
                  sheet.upload.phase === 'uploading'
                    ? tf('uploading', { percent: sheet.upload.percent })
                    : sheet.upload.phase === 'checking' || sheet.pending
                      ? ts('checking')
                      : null
                }
                error={
                  sheet.upload.phase === 'error' ? tf(sheet.upload.message) : sheet.error && ts(`errors.${sheet.error}`)
                }
              />
            ) : (
              <FilePicker
                key="cv"
                zone
                dropText={t('drop')}
                label={t('choose')}
                hint={t('limits', { max: props.max })}
                accept={props.accept}
                multiple
                onSelect={props.onSelectCvs}
                folder={{ label: t('chooseFolder'), onSelect: props.onSelectFolder }}
                status={props.opening ? t('opening') : null}
                error={pickError}
                disabled={props.pending}
              />
            )}
          </div>
        </div>
        {!sheetMode && rows.length > 0 && (
          <section aria-labelledby={reviewId} className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center gap-3">
              <h3 id={reviewId} className="text-card font-bold text-text">
                {t('review')}
              </h3>
              {/* <output> carries the status role: the count is announced, not every percent of every row. */}
              <output className={`flex items-center gap-2 text-body ${allReady ? 'text-ok-text' : 'text-text-2'}`}>
                {props.unsavedCount > 0 && (
                  <>
                    {allReady && <CircleCheck aria-hidden="true" className="size-5" />}
                    {/* With only refused files left after a save, "0 of 2 uploaded" read as a failed save (AIV-P1-801). */}
                    {props.failedCount === props.unsavedCount
                      ? t('onlyFailed', { count: props.failedCount })
                      : t('status', { ready: props.readyCount, total: props.unsavedCount, failed: props.failedCount })}
                  </>
                )}
              </output>
            </div>
            <ul
              tabIndex={-1}
              aria-label={t('files', { count: rows.length })}
              // No scroll box of its own: the dialog scrolls, and it holds focusable controls (axe scrollable-region-focusable).
              className="flex flex-col gap-2 text-body text-text"
            >
              {rows.map((row) => {
                const failed = row.upload.phase === 'error';
                return (
                  <CvFileRow
                    key={row.key}
                    row={row}
                    repeat={check.repeats.has(row.key)}
                    onRetry={
                      row.upload.phase === 'error' && row.upload.message === 'failed' && !row.added
                        ? () => props.onRetry(row.key)
                        : undefined
                    }
                    onRemove={
                      (failed || row.upload.phase === 'done') && !row.added && !props.pending
                        ? (event) => {
                            // Focus goes to the next Remove button, or to the list; with the last row gone, to the dialog (AIV-P1-111).
                            const list = event.currentTarget.closest('ul');
                            const all = [...(list?.querySelectorAll<HTMLElement>('[data-remove]') ?? [])];
                            const next =
                              all[all.indexOf(event.currentTarget) + 1] ??
                              (rows.length > 1 ? list : event.currentTarget.closest<HTMLElement>('[role="dialog"]'));
                            props.onRemove(row.key);
                            next?.focus();
                          }
                        : undefined
                    }
                  />
                );
              })}
            </ul>
            {(check.files > 0 || props.checking) && <CheckSummary check={check} checking={props.checking} />}
          </section>
        )}
        {!sheetMode && props.leftOut.length > 0 && (
          <section aria-labelledby={leftOutId} className="flex flex-col gap-1">
            <h3 id={leftOutId} className="text-card font-bold text-text">
              {t('leftOut', { count: props.leftOut.length })}
            </h3>
            <ul className="flex flex-col gap-1 text-meta text-text">
              {props.leftOut.slice(0, LEFT_OUT_SHOWN).map((file, i) => (
                // Names repeat across folders, and the list only grows.
                <li key={i} className="flex flex-wrap gap-x-2">
                  <span className="min-w-0 break-all font-bold">{file.name}</span>
                  <span className="text-text-2">{t(`leftOutReason.${file.reason}`)}</span>
                </li>
              ))}
            </ul>
            {props.leftOut.length > LEFT_OUT_SHOWN && (
              <p className="text-meta text-text-2">
                {t('leftOutMore', { count: props.leftOut.length - LEFT_OUT_SHOWN })}
              </p>
            )}
          </section>
        )}
        {!sheetMode && props.over > 0 && (
          <p role="alert" className="flex items-center gap-2 text-meta font-bold text-err-text">
            {errorIcon}
            {t('over', { count: props.over, max: props.max })}
          </p>
        )}
        {!sheetMode && (
          <Checkbox
            checked={props.confirmed}
            onChange={(event) => props.onConfirmedChange(event.target.checked)}
            disabled={props.pending}
            label={tc(RIGHT_TO_PROCESS_KEY, { title: props.jobTitle })}
          />
        )}
        <DialogFooter
          start={
            !sheetMode &&
            !props.rankingHref && (
              <div className="flex flex-col">
                {/* Not while a CV is still checked: it is not ready yet (AIV-P1-801). */}
                {props.readyCount > 0 && !props.checking && (
                  <p className="text-body font-bold text-text">{t('readyToAdd', { count: props.readyCount })}</p>
                )}
                {hint && (
                  <p id={hintId} className="text-meta text-text-2">
                    {hint}
                  </p>
                )}
              </div>
            )
          }
          cancel={
            <DialogClose asChild>
              <Button disabled={props.pending}>{added ? t('done') : t('cancel')}</Button>
            </DialogClose>
          }
          main={
            sheetMode ? null : props.rankingHref ? (
              <DialogClose asChild>
                <Link href={props.rankingHref as Route} className={buttonClassName('primary')}>
                  {t('goToRanking')}
                </Link>
              </DialogClose>
            ) : (
              <Button
                type="submit"
                variant="primary"
                disabled={!props.canSubmit}
                aria-busy={props.pending || undefined}
                aria-describedby={hint ? hintId : undefined}
              >
                <Plus aria-hidden="true" className="size-4" />
                {/* No number until every CV is checked: a part of the count contradicted the ready one (AIV-P1-801). */}
                {t('submit', { count: props.checking ? 0 : check.adds })}
              </Button>
            )
          }
        >
          <div className={`flex w-full flex-col gap-2 ${error || result?.ok ? '' : '-mb-2'}`}>
            {error && (
              <p role="alert" className="flex items-center gap-2 text-meta font-bold text-err-text">
                {errorIcon}
                {error}
              </p>
            )}
            <SuccessBanner>
              {result?.ok &&
                t('added', { count: result.applications.filter((a) => a.created).length, title: props.jobTitle })}
            </SuccessBanner>
          </div>
        </DialogFooter>
      </form>
    </Dialog>
  );
}

function LinkedInIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="size-7 fill-action-text">
      <path d="M4 2h16a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2Zm1.2 7.6V19h3V9.6h-3Zm1.5-4.7a1.75 1.75 0 1 0 0 3.5 1.75 1.75 0 0 0 0-3.5ZM10 9.600V19h3v-4.8c0-1.3.6-2.1 1.7-2.1s1.5.7 1.5 2.1V19h3v-5.6c0-2.7-1.4-4-3.400-4-1.4 0-2.300.700-2.800 1.500V9.600h-3Z" />
    </svg>
  );
}

function WhatsAppIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className="size-7 text-ok-text"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinejoin="round"
    >
      <path d="M3 21l1.6-4.8A9 9 0 1 1 7.800 19.400L3 21Z" />
      <path d="M8.5 8.5c0 4 3 7 7 7l1-1.800-2.300-1.100-.9 1c-1.200-.500-2.400-1.700-2.900-2.900l1-.9-1.100-2.300-1.800 1Z" />
    </svg>
  );
}

/** The check's summary line (AIV-P1-102), or that it is still checking. */
export function CheckSummary({ check, checking }: { check: ReturnType<typeof summariseCheck>; checking: boolean }) {
  const t = useTranslations('addApplicants.check');
  return (
    <p className="text-meta text-text-2">
      {checking
        ? t('checking')
        : t('summary', { people: check.people, merged: check.merged, submitted: check.submitted })}
    </p>
  );
}
