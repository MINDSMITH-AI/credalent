'use client';

import { useTranslations } from '@credalent/i18n/react';
import {
  Accordion,
  ArchiveIcon,
  Button,
  buttonClassName,
  Checkbox,
  Chip,
  ClockIcon,
  Mix,
  Note,
  PeopleIcon,
  ProvenanceTag,
  StatusBadge,
  ValueBasis,
  Avatar,
} from '@credalent/ui';
import { TriangleAlert } from 'lucide-react';
import type { Route } from 'next';
import Link from 'next/link';
import type { CvRetryView } from '@/features/evidence-profile/domain/cvStatus.ts';
import { profileHref } from '@/features/evidence-profile/domain/profile.ts';
import { encodeOrigin } from '@/features/interviews/domain/origin.ts';
import { RequestStatusChip } from '@/features/evidence-requests';
import { messageHref } from '@/features/message-candidates/domain/message.ts';
import { mentionedCount, reviewsAnswer, type InboxRow } from '../domain/inbox.ts';

// The profile's breadcrumb leads back to the Inbox when it was opened from here (AIV-P1-E23).
const FROM_INBOX = encodeOrigin({ kind: 'inbox' });
const BADGE = { backed: 'supported', claim: 'needsValidation', none: 'informational' } as const;

/** One person: the Expandable row of R-Inbox (checkbox, initials, name and sources, Mix, flags, one action, details). */
export function InboxRowItem({
  row,
  selected,
  onSelect,
  onRequest,
  onAssess,
  retry,
}: {
  row: InboxRow;
  /** Null: no bulk bar, so no checkbox. */
  selected: boolean | null;
  onSelect: (selected: boolean) => void;
  onRequest: ((row: InboxRow) => void) | undefined;
  /** "Assess fully" (AIV-P2-161, and on a first pass that suggests it): opens the bulk preview for them alone. */
  onAssess: ((row: InboxRow) => void) | undefined;
  /** "Try again" on a CV that failed to read; absent for roles that may not retry: no button. */
  retry: CvRetryView | undefined;
}) {
  const t = useTranslations('inbox');
  const ts = useTranslations('addApplicants.sources');
  const tRank = useTranslations('ranking');
  // The ranking and the profile name the person the same way; what the file says of the job tells two apart (AIV-P1-800).
  const title = row.cv && 'title' in row.cv && row.cv.title;
  const name = title ? tRank('nameNotReadFile', { file: title }) : (row.name ?? t('bulk.unnamed'));
  return (
    <Accordion
      toggleLabel={t('showDetails', { name })}
      leading={
        <>
          {selected !== null && (
            <Checkbox
              label={<span className="sr-only">{t('bulk.selectRow', { name })}</span>}
              checked={selected}
              onChange={(event) => onSelect(event.currentTarget.checked)}
            />
          )}
          <Avatar name={row.name ?? ''} />
        </>
      }
      title={name}
      meta={
        <>
          <span className="block truncate">
            {t('metaLine', {
              sources: row.sources.map((source) => ts(source)).join(t('listSeparator')),
              job: row.jobTitle,
              jobs: row.applicationIds.length,
            })}
          </span>
          <span className="mt-2 flex min-h-7 flex-wrap items-center gap-x-6 gap-y-2">
            <Bar row={row} name={name} retry={retry} />
            <Flags row={row} />
          </span>
        </>
      }
      action={<NextStep row={row} name={name} onRequest={onRequest} onAssess={onAssess} />}
    >
      <Details row={row} />
    </Accordion>
  );
}

type BarProps = { row: InboxRow; name: string; retry: CvRetryView | undefined };
function Bar({ row, name, retry }: BarProps) {
  const t = useTranslations('inbox');
  const { firstPass } = row;
  if (firstPass.status !== 'done') return <CvBar row={row} name={name} retry={retry} />;
  const count = (status: string) => firstPass.mustHaves.filter((m) => m.status === status).length;
  const [backed, claim, unknown] = [count('backed'), count('claim'), count('none')];
  return (
    <span className="w-40 max-w-full">
      <Mix
        backed={backed}
        claim={claim}
        unknown={unknown}
        label={t('mix.label', { backed, claim, unknown })}
        unavailableLabel={t('mix.unavailable')}
      />
    </span>
  );
}

/** No first pass yet: what the CV says (AIV-P2-159), else why there is no first pass. */
function CvBar({ row, name, retry }: BarProps) {
  const t = useTranslations('inbox');
  const { cv, firstPass } = row;
  // AGENTS.md 1.7: a CV still being read or in need of a look has no number, and says why.
  if (cv?.status === 'reading')
    return (
      <>
        <Chip icon={<ClockIcon />}>{t('cv.reading')}</Chip>
        <ValueBasis basis="not-available" label={t('cv.basis')} />
      </>
    );
  if (cv?.status === 'needs_look' || cv?.status === 'not_read')
    return (
      <>
        <Chip tone="warn" icon={<TriangleAlert aria-hidden="true" className="size-4" />}>
          {t(cv.status === 'needs_look' && cv.unreadable ? 'cv.unreadable' : `cv.${cv.status}`)}
        </Chip>
        <ValueBasis basis="not-available" label={t('cv.basis')} />
        {cv.retrySourceId && retry && (
          <CvRetry sourceId={cv.retrySourceId} jobId={row.jobId} name={name} retry={retry} />
        )}
      </>
    );
  // Never `done` here (Bar), but the message keys need the type narrowed.
  if (!cv) return firstPass.status === 'done' ? null : <Chip>{t(`firstPass.${firstPass.status}`)}</Chip>;
  return (
    <Chip>
      {cv.mustHaves.every((m) => m.mention === 'cannot_tell')
        ? t('mention.cannot_tell')
        : t('cv.mentions', {
            mentioned: mentionedCount(row),
            total: cv.mustHaves.length,
            rest: cv.mustHaves.length - mentionedCount(row),
          })}
    </Chip>
  );
}

function CvRetry({
  sourceId,
  jobId,
  name,
  retry,
}: {
  sourceId: string;
  jobId: string;
  name: string;
  retry: CvRetryView;
}) {
  const t = useTranslations('inbox.cv');
  const target = { kind: 'cv', sourceId, jobId } as const;
  const problem = retry.problemFor(target);
  return (
    <>
      <Button
        variant="secondary"
        disabled={retry.pending}
        aria-label={t('retryFor', { name })}
        onClick={() => retry.onRetry(target)}
      >
        {t('retry')}
      </Button>
      {problem && <output className="text-meta text-text-2">{t(`retryProblem.${problem}`)}</output>}
    </>
  );
}

// AIV-P1-022: each flag is a chip with its icon and word, as the artboard draws them.
function Flags({ row }: { row: InboxRow }) {
  const t = useTranslations('inbox.flags');
  return (
    <>
      {row.jobs > 1 && (
        <Chip tone="info" icon={<PeopleIcon />}>
          {t('severalJobs', { count: row.jobs })}
        </Chip>
      )}
      {row.submittedAt && (
        <Chip tone="warn" icon={<ClockIcon />}>
          {t('submitted', { at: row.submittedAt })}
        </Chip>
      )}
      {row.wasArchivedAt && <Chip icon={<ArchiveIcon />}>{t('wasArchived', { at: row.wasArchivedAt })}</Chip>}
      {/* AIV-P2-163: the one request status chip, as the profile, Job Evidence and Results show it. */}
      {row.request && <RequestStatusChip state={row.request} />}
    </>
  );
}

function NextStep({
  row,
  name,
  onRequest,
  onAssess,
}: {
  row: InboxRow;
  name: string;
  onAssess: ((row: InboxRow) => void) | undefined;
  onRequest: ((row: InboxRow) => void) | undefined;
}) {
  const t = useTranslations('inbox');
  const review = reviewsAnswer(row);
  const tCv = useTranslations('evidence.cvStatus');
  // AIV-P1-776: nothing to assess in a file that could not be read. The link opens the message; a person sends it.
  if (row.cv?.status === 'needs_look' && row.cv.unreadable)
    return (
      <Link
        href={messageHref(row.jobId, { selected: [row.applicationId] }) as Route}
        aria-label={tCv('anotherCvFor', { name })}
        className={buttonClassName('secondary')}
      >
        {tCv('anotherCv')}
      </Link>
    );
  // A control named "Assess fully" opens that preview; it is never a link to somewhere else.
  if (row.firstPass.status !== 'done' || (onAssess && !review && row.firstPass.nextStep === 'assess_fully'))
    return onAssess ? (
      <Button aria-label={t('assessFor', { name })} onClick={() => onAssess(row)}>
        {t('nextSteps.assess_fully')}
      </Button>
    ) : null;
  // AIV-P1-466: asking for evidence opens its preview here; nothing is sent until the person confirms (AGENTS.md 1.5).
  if (onRequest && !review && row.firstPass.nextStep === 'request_evidence')
    return (
      <Button aria-label={t('requestFor', { name })} onClick={() => onRequest(row)}>
        {t('nextSteps.request_evidence')}
      </Button>
    );
  return (
    // profileHref builds the path from opaque ids, which typed routes cannot check.
    <Link
      href={`${profileHref(row.personId, row.jobId, FROM_INBOX)}${review ? '#answers' : ''}` as Route}
      className={buttonClassName('secondary')}
    >
      {review ? t('answered') : t(`nextSteps.${row.firstPass.nextStep}`)}
    </Link>
  );
}

/** The must-haves in words and what the first pass rests on; a claim is never drawn as backed (AGENTS.md 1.6). */
function Details({ row }: { row: InboxRow }) {
  const t = useTranslations();
  const { firstPass, cv } = row;
  if (cv?.status === 'mentions')
    return (
      <>
        <p className="text-eyebrow uppercase text-text-2">{t('inbox.mustHaves')}</p>
        <div className="flex flex-wrap gap-2">
          {cv.mustHaves.map(({ name, mention }) => (
            <StatusBadge
              key={name}
              // A mention is the person's claim: neither supported (AGENTS.md 1.6) nor a warning.
              status="informational"
              label={t('inbox.mustHave', { name, status: t(`inbox.mention.${mention}`) })}
            />
          ))}
        </div>
        <Note>{t('inbox.cv.claimNote')}</Note>
      </>
    );
  if (firstPass.status !== 'done') return null;
  return (
    <>
      <p className="text-eyebrow uppercase text-text-2">{t('inbox.mustHaves')}</p>
      <div className="flex flex-wrap gap-2">
        {firstPass.mustHaves.map(({ name, status }, i) => (
          // oxlint-disable-next-line react/no-array-index-key -- a fixed, ordered list of at most three
          <StatusBadge
            key={i}
            status={BADGE[status]}
            label={t('inbox.mustHave', {
              name: name ?? t('inbox.mustHaveNumber', { n: i + 1 }),
              status: t(`inbox.mustHaveStatus.${status}`),
            })}
          />
        ))}
      </div>
      <RestsOn row={row} />
      <Note>{t('inbox.firstPassOnly')}</Note>
    </>
  );
}

function RestsOn({ row }: { row: InboxRow }) {
  const t = useTranslations();
  if (row.firstPass.status !== 'done') return null;
  const { restsOn } = row.firstPass;
  if (restsOn === null) return <p className="text-text-2">{t('inbox.restsOn.unavailable')}</p>;
  if (restsOn.source === 'cv_only')
    return (
      <p>{row.sameCv ? t('inbox.restsOn.sameCv', { count: row.applicationIds.length }) : t('inbox.restsOn.cvOnly')}</p>
    );
  // A line on CV text alone is a claim: labelled so, never the highlighter (AGENTS.md 1.6, DESIGN.md).
  if (restsOn.claim)
    return (
      <p>
        <ProvenanceTag provenance="claim" label={t('evidence.provenance.claim')} /> {restsOn.text}
      </p>
    );
  // shortcut: the citation carries no source label, so the line is plain text, never a highlight with an invented source; carry the label into restsOn to highlight it again.
  return <p>{restsOn.text}</p>;
}
