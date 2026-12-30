'use client';
// AIV-P2-174: the job's linked Outlook folder, under the Add CVs cards. Deviation: no artboard draws it (R-Intake.dc.html
// shows upload and export only); it follows the API card beside it, and its copy and states are the ticket's.

import { useTranslations } from '@credalent/i18n/react';
import {
  Button,
  Card,
  Checkbox,
  Chip,
  Dialog,
  DialogFooter,
  Link as TextLink,
  PreviewConfirmCard,
  Select,
} from '@credalent/ui';
import { AlertTriangle, Check, Minus } from 'lucide-react';
import type { DisconnectView, JobOutlookView, LinkDialogView } from '../domain/outlook.ts';

const SETTINGS = '/app/settings#integrations';

export function OutlookFolderCard({
  view,
  jobTitle,
  dialog,
  stop,
}: {
  view: JobOutlookView;
  jobTitle: string;
  dialog: LinkDialogView;
  stop: DisconnectView;
}) {
  const t = useTranslations('outlook.folder');
  const tc = useTranslations('channels');
  const { link, connection } = view;
  // The owner's own connection says it at once; a colleague learns it from the last read.
  const problem = link && (link.mine && connection !== 'connected' ? 'reconnect' : link.problem);
  const chip = !link
    ? { tone: 'neutral' as const, icon: <Minus aria-hidden />, label: t('off') }
    : problem
      ? { tone: 'warn' as const, icon: <AlertTriangle aria-hidden />, label: t('stopped') }
      : { tone: 'ok' as const, icon: <Check aria-hidden />, label: t('linked') };
  return (
    <Card as="section" aria-labelledby="channel-outlook" contentClassName="flex flex-col items-start gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <h3 id="channel-outlook" className="text-card text-text">
          {t('title')}
        </h3>
        <Chip tone={chip.tone} icon={chip.icon}>
          {chip.label}
        </Chip>
      </div>
      <p className="text-meta text-text-2">{t('description')}</p>
      {link ? (
        <>
          <p className="text-meta text-text wrap-anywhere">
            {link.mine ? t('folderName', { name: link.folderName ?? '' }) : t('colleague')}
          </p>
          <output className="flex flex-col gap-1 text-meta text-text-2">
            {link.importing && !problem && <span>{t('importing', { done: link.processed, total: link.total })}</span>}
            <span>{t('added', { count: link.added })}</span>
            {link.listed > 0 && <span>{t('listed', { count: link.listed })}</span>}
          </output>
          {problem && (
            <div role="alert" className="flex items-start gap-2 text-meta text-warn-text">
              <AlertTriangle aria-hidden className="size-4 shrink-0" />
              <div className="flex flex-col gap-1">
                <p className="font-bold">{t(problem === 'reconnect' ? 'notImporting' : `problem.${problem}`)}</p>
                {link.lastChecked && <p>{t('lastChecked', { when: link.lastChecked })}</p>}
                {problem === 'reconnect' && link.mine && <TextLink href={SETTINGS}>{t('toSettings')}</TextLink>}
              </div>
            </div>
          )}
          <Button onClick={() => stop.onOpenChange(true)}>{t('stop')}</Button>
          <PreviewConfirmCard
            title={t('stopTitle')}
            open={stop.open}
            onOpenChange={stop.onOpenChange}
            closeLabel={tc('close')}
            consequence={t('stopConsequence')}
            confirmLabel={t('stop')}
            pendingLabel={t('stopping')}
            cancelLabel={tc('cancel')}
            errorMessage={t('problem.failed')}
            onConfirm={stop.onConfirm}
            onCancel={() => {}}
          />
        </>
      ) : connection === 'connected' ? (
        <Button onClick={() => dialog.onOpenChange(true)}>{t('link')}</Button>
      ) : (
        <TextLink href={SETTINGS}>{t(connection === 'none' ? 'connectFirst' : 'problem.reconnect')}</TextLink>
      )}
      <Dialog
        title={t('dialogTitle')}
        closeLabel={tc('close')}
        closeDisabled={dialog.pending}
        open={dialog.open}
        onOpenChange={dialog.onOpenChange}
      >
        <form
          noValidate
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            dialog.onImport();
          }}
        >
          {dialog.folders ? (
            <div className="flex flex-col gap-1">
              <label htmlFor="outlook-folder" className="text-meta font-bold text-text">
                {t('choose')}
              </label>
              <Select
                id="outlook-folder"
                value={dialog.folderId}
                onChange={(event) => dialog.onFolderChange(event.target.value)}
              >
                <option value="">{t('choosePlaceholder')}</option>
                {dialog.folders.map((folder) => (
                  <option key={folder.id} value={folder.id}>
                    {folder.path}
                  </option>
                ))}
              </Select>
            </div>
          ) : (
            !dialog.problem && <p className="text-meta text-text-2">{t('loading')}</p>
          )}
          <output className="flex flex-col gap-2 text-meta text-text">
            {dialog.folderId && !dialog.preview && !dialog.problem && <span>{t('counting')}</span>}
            {dialog.preview && (
              <span className="font-bold">
                {dialog.preview.emails === 0 ? t('empty') : t('count', { count: dialog.preview.emails })}
              </span>
            )}
            {dialog.preview && dialog.preview.emails > dialog.preview.dailyCap && (
              <span>{t('overCap', { cap: dialog.preview.dailyCap })}</span>
            )}
          </output>
          {dialog.preview && (
            <Checkbox
              label={tc('rightToProcess.v1', { title: jobTitle })}
              checked={dialog.confirmed}
              onChange={(event) => dialog.onConfirmedChange(event.target.checked)}
            />
          )}
          <DialogFooter
            cancel={
              <Button variant="ghost" disabled={dialog.pending} onClick={() => dialog.onOpenChange(false)}>
                {tc('cancel')}
              </Button>
            }
            main={
              <Button
                type="submit"
                variant="primary"
                disabled={!dialog.preview || !dialog.confirmed}
                aria-busy={dialog.pending || undefined}
              >
                {dialog.pending ? t('importingNow') : t('import')}
              </Button>
            }
          >
            {dialog.problem && (
              <p role="alert" className="w-full text-meta font-bold text-err-text">
                {t(`problem.${dialog.problem}`)}
              </p>
            )}
          </DialogFooter>
        </form>
      </Dialog>
    </Card>
  );
}
