'use client';
// AIV-P2-172: the job's API switch with its standing right-to-process confirmation (AIV-P2-167), under the Add CVs
// cards. Deviation: no artboard draws it (R-Intake.dc.html shows upload and export only); it follows their card, and its
// copy and states are the tickets'. No artboard draws the plan lock either (ADR-023 point 5).

import { useTranslations } from '@credalent/i18n/react';
import {
  Button,
  Card,
  Checkbox,
  Chip,
  Dialog,
  DialogFooter,
  Link as TextLink,
  LockedButton,
  LockedMore,
  PreviewConfirmCard,
} from '@credalent/ui';
import { Check, Minus } from 'lucide-react';
import type { ChannelsController } from '../domain/channels.ts';

export function ApiChannelCard({ view, jobTitle }: { view: ChannelsController; jobTitle: string }) {
  const t = useTranslations('channels');
  const tc = useTranslations('channels.api');
  const tl = useTranslations('featureLock');
  return (
    <Card as="section" aria-labelledby="channel-api" contentClassName="flex flex-col items-start gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <h3 id="channel-api" className="text-card text-text">
          {tc('title')}
        </h3>
        <Chip tone={view.apiOn ? 'ok' : 'neutral'} icon={view.apiOn ? <Check aria-hidden /> : <Minus aria-hidden />}>
          {view.apiOn ? tc('on') : tc('off')}
        </Chip>
      </div>
      <p className="text-meta text-text-2">{tc('description')}</p>
      {view.apiOn && (
        <p className="flex flex-wrap items-center gap-2 text-meta text-text-2">
          <span>{tc('jobId')}</span>
          <code dir="ltr" className="font-mono text-text wrap-anywhere">
            {view.jobId}
          </code>
          <Button size="compact" onClick={view.onCopyJobId}>
            {tc('copy')}
          </Button>
          <output>{view.copied === null ? '' : view.copied ? tc('copied') : tc('copyFailed')}</output>
        </p>
      )}
      {/* On already, from before the plan lost it: the calls are refused, and it can still be turned off. */}
      {view.apiOn && view.apiLocked && (
        <div className="text-meta text-text-2">
          <p>{tl('reason')}</p>
          <LockedMore />
        </div>
      )}
      <div className="flex flex-wrap items-center gap-4">
        {view.apiOn ? (
          <Button onClick={() => view.onTurnOffOpenChange(true)}>{tc('turnOff')}</Button>
        ) : view.apiLocked ? (
          <LockedButton reason={tl('reason')}>{tc('turnOn')}</LockedButton>
        ) : (
          <Button onClick={() => view.onTurnOnOpenChange(true)}>{tc('turnOn')}</Button>
        )}
        <TextLink href="/developers/api">{tc('howTo')}</TextLink>
      </div>
      <Dialog
        title={tc('turnOnTitle')}
        closeLabel={t('close')}
        closeDisabled={view.pending}
        open={view.turnOnOpen}
        onOpenChange={view.onTurnOnOpenChange}
      >
        <form
          noValidate
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            view.onTurnOn();
          }}
        >
          <Checkbox
            label={t('rightToProcess.v1', { title: jobTitle })}
            checked={view.confirmed}
            onChange={(event) => view.onConfirmedChange(event.target.checked)}
          />
          <DialogFooter
            cancel={
              <Button variant="ghost" disabled={view.pending} onClick={() => view.onTurnOnOpenChange(false)}>
                {t('cancel')}
              </Button>
            }
            main={
              <Button type="submit" variant="primary" disabled={!view.confirmed} aria-busy={view.pending || undefined}>
                {view.pending ? tc('turningOn') : tc('turnOn')}
              </Button>
            }
          >
            {view.failed && (
              <p role="alert" className="w-full text-meta font-bold text-err-text">
                {tc('failed')}
              </p>
            )}
            {!view.confirmed && <p className="w-full text-meta text-text-2">{tc('confirmHint')}</p>}
          </DialogFooter>
        </form>
      </Dialog>
      <PreviewConfirmCard
        title={tc('turnOffTitle')}
        open={view.turnOffOpen}
        onOpenChange={view.onTurnOffOpenChange}
        closeLabel={t('close')}
        consequence={tc('turnOffConsequence')}
        confirmLabel={tc('turnOff')}
        pendingLabel={tc('turningOff')}
        cancelLabel={t('cancel')}
        errorMessage={tc('failed')}
        onConfirm={view.onConfirmTurnOff}
        onCancel={() => {}}
      />
    </Card>
  );
}
