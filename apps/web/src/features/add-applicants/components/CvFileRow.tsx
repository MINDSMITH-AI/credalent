'use client';

import { useTranslations } from '@credalent/i18n/react';
import { Button, Card, Chip, ClockIcon, type ChipTone } from '@credalent/ui';
import { CircleCheck, CircleAlert, Link2, RotateCw, X } from 'lucide-react';
import type { MouseEvent, ReactNode } from 'react';
import type { CvRow } from '../domain/addApplicants.ts';

/** Status colour always travels with an icon and words (DESIGN.md). */
export const errorIcon = <CircleAlert aria-hidden="true" className="size-4 shrink-0" />;

/** The file's type as its badge: PDF, DOC, or whatever else was picked and refused. */
const fileBadge = (name: string) =>
  /\.docx?$/i.test(name) ? 'DOC' : (/\.([a-z0-9]{1,4})$/i.exec(name)?.[1]?.toUpperCase() ?? 'FILE');

const stateOf = ({ upload, added }: CvRow) =>
  added ?? (upload.phase === 'checking' && upload.slow ? 'slow' : upload.phase);

const TONES: Partial<Record<ReturnType<typeof stateOf>, ChipTone>> = {
  done: 'ok',
  created: 'ok',
  sourceAdded: 'ok',
  error: 'err',
};

/**
 * One file of the Add CVs list: its type, name, what the check found, its state, and Retry and Remove where they apply.
 * A CV of someone already in the workspace gets a note under it (AIV-P1-102): a warning, never a block.
 */
export function CvFileRow({
  row,
  repeat,
  onRetry,
  onRemove,
}: {
  row: CvRow;
  /** A CV of a person listed above (summariseCheck's `repeats`). */
  repeat: boolean;
  onRetry?: (() => void) | undefined;
  onRemove?: ((event: MouseEvent<HTMLButtonElement>) => void) | undefined;
}) {
  const t = useTranslations('addApplicants');
  const tf = useTranslations('files');
  const { name, upload, added } = row;
  const check = added ? undefined : row.check;
  const state = stateOf(row);
  const tone = TONES[state] ?? 'neutral';
  const failed = upload.phase === 'error' && !added;
  const detail =
    failed && upload.phase === 'error'
      ? upload.message === 'empty'
        ? t('emptyFile')
        : tf(upload.message)
      : check
        ? repeat ||
          (check.known &&
            !check.byEmail &&
            !check.onJob &&
            !check.offJob &&
            check.alsoIn.length === 0 &&
            !check.submitted)
          ? [check.name, t('check.duplicate')].filter(Boolean).join(' · ')
          : check.name
            ? t('check.onRecord', { name: check.name })
            : check.known
              ? t('check.known')
              : t('check.new')
        : null;
  return (
    <li className="flex flex-col gap-2">
      <Card tone="inset" contentClassName="flex flex-wrap items-center gap-3">
        <span
          aria-hidden="true"
          className="grid h-11 w-9 shrink-0 place-items-center rounded-tag bg-err-bg text-chip text-err-text"
        >
          {fileBadge(name)}
        </span>
        <span className="min-w-0 flex-1 basis-40">
          <span className="block break-all font-bold">{name}</span>
          {detail && <span className={`block text-meta ${failed ? 'text-err-text' : 'text-text-2'}`}>{detail}</span>}
        </span>
        <Chip
          tone={tone}
          icon={tone === 'ok' ? <CircleCheck aria-hidden="true" /> : tone === 'err' ? errorIcon : <ClockIcon />}
        >
          {upload.phase === 'uploading' && !added
            ? t('state.uploading', { percent: upload.percent })
            : t(`state.${state === 'uploading' ? 'idle' : state}`)}
        </Chip>
        {/* No tooltip (IconButton): inside a dialog its unmount on blur sends Tab back to the dialog. */}
        {onRetry && (
          <Button variant="ghost" size="iconOnly" aria-label={t('retry', { name })} onClick={onRetry}>
            <RotateCw aria-hidden="true" className="size-4" />
          </Button>
        )}
        {onRemove && (
          <Button data-remove variant="ghost" size="iconOnly" aria-label={t('remove', { name })} onClick={onRemove}>
            <X aria-hidden="true" className="size-4" />
          </Button>
        )}
      </Card>
      {upload.phase === 'uploading' && !added && (
        <progress aria-hidden="true" value={upload.percent} max={100} className="h-1 w-full accent-action" />
      )}
      {check?.onJob && (
        <Note title={t('check.onJob')}>{t(check.byEmail ? 'check.onJobByEmail' : 'check.onJobDetail')}</Note>
      )}
      {check?.offJob && (
        <Note warn title={t(`check.offJob.${check.offJob}`)}>
          {t(`check.offJobDetail.${check.offJob}`)}
        </Note>
      )}
      {check && !repeat && check.alsoIn.length > 0 && (
        <Note title={t('check.existing')}>
          {t('check.alsoIn', { title: check.alsoIn.join(', ') })} {t('check.crossJob')}
        </Note>
      )}
      {check?.submitted && (
        <Note warn title={t('check.submittedTitle')}>
          {t('check.submitted', { client: check.submitted.client, at: check.submitted.at })}
        </Note>
      )}
    </li>
  );
}

function Note({ title, warn = false, children }: { title: string; warn?: boolean; children: ReactNode }) {
  return (
    <Card tone={warn ? 'warn' : 'info'} contentClassName="flex items-center gap-3">
      <span className="shrink-0 [&>svg]:size-5">{warn ? <ClockIcon /> : <Link2 aria-hidden="true" />}</span>
      <span className="min-w-0">
        <span className="block font-bold">{title}</span>
        <span className="block text-meta">{children}</span>
      </span>
    </Card>
  );
}
