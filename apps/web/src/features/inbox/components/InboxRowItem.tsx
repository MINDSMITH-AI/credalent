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
  EvidenceHighlight,
  Mix,
  Note,
  PeopleIcon,
  ProvenanceTag,
  StatusBadge,
  Tile,
  type MixProps,
} from '@credalent/ui';
import type { Route } from 'next';
import Link from 'next/link';
import { profileHref } from '@/features/evidence-profile/domain/profile.ts';
import { reviewsAnswer, type InboxRow } from '../domain/inbox.ts';

const BADGE = { backed: 'supported', claim: 'needsValidation', none: 'informational' } as const;

const initials = (name: string | null) =>
  (name ?? '')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word.charAt(0).toUpperCase())
    .join('');

/** One person: the Expandable row of R-Inbox (checkbox, initials, name and sources, Mix, flags, one action, details). */
export function InboxRowItem({
  row,
  selected,
  onSelect,
  onRequest,
  keyLabels,
}: {
  row: InboxRow;
  /** Null: no bulk bar, so no checkbox. */
  selected: boolean | null;
  onSelect: (selected: boolean) => void;
  onRequest: ((row: InboxRow) => void) | undefined;
  /** Only the first Mix of the page carries the legend. */
  keyLabels?: MixProps['keyLabels'];
}) {
  const t = useTranslations('inbox');
  const ts = useTranslations('addApplicants.sources');
  const name = row.name ?? t('bulk.unnamed');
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
          <Tile>{row.name ? initials(row.name) : <PeopleIcon />}</Tile>
        </>
      }
      title={name}
      meta={
        <>
          <span>
            {t('metaLine', {
              sources: row.sources.map((source) => ts(source)).join(t('listSeparator')),
              job: row.jobTitle,
              jobs: row.jobs,
            })}
          </span>
          <span className="mt-2 flex flex-wrap items-center gap-x-6 gap-y-2">
            <Bar row={row} keyLabels={keyLabels} />
            <Flags row={row} />
          </span>
        </>
      }
      action={<NextStep row={row} name={name} onRequest={onRequest} />}
    >
      <Details row={row} />
    </Accordion>
  );
}

function Bar({ row, keyLabels }: { row: InboxRow; keyLabels: MixProps['keyLabels'] | undefined }) {
  const t = useTranslations('inbox');
  const { firstPass } = row;
  if (firstPass.status !== 'done') return <Chip>{t(`firstPass.${firstPass.status}`)}</Chip>;
  const count = (status: string) => firstPass.mustHaves.filter((m) => m.status === status).length;
  const [backed, claim, unknown] = [count('backed'), count('claim'), count('none')];
  return (
    <span className="w-40 max-w-full">
      <Mix
        backed={backed}
        claim={claim}
        unknown={unknown}
        label={t('mix.label', { backed, claim, unknown })}
        keyLabels={keyLabels}
        unavailableLabel={t('mix.unavailable')}
      />
    </span>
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
    </>
  );
}

function NextStep({
  row,
  name,
  onRequest,
}: {
  row: InboxRow;
  name: string;
  onRequest: ((row: InboxRow) => void) | undefined;
}) {
  const t = useTranslations('inbox');
  if (row.firstPass.status !== 'done') return null;
  const review = reviewsAnswer(row);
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
      href={`${profileHref(row.personId, row.jobId)}${review ? '#answers' : ''}` as Route}
      className={buttonClassName('secondary')}
    >
      {review ? t('answered') : t(`nextSteps.${row.firstPass.nextStep}`)}
    </Link>
  );
}

/** The must-haves in words and what the first pass rests on; a claim is never drawn as backed (AGENTS.md 1.6). */
function Details({ row }: { row: InboxRow }) {
  const t = useTranslations();
  const { firstPass } = row;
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
    return <p>{row.sameCv ? t('inbox.restsOn.sameCv', { count: row.jobs }) : t('inbox.restsOn.cvOnly')}</p>;
  // A line on CV text alone is a claim: labelled so, never the highlighter (AGENTS.md 1.6, DESIGN.md).
  if (restsOn.claim)
    return (
      <p>
        <ProvenanceTag provenance="claim" label={t('evidence.provenance.claim')} /> {restsOn.text}
      </p>
    );
  const cited = restsOn.citations.find(({ quote }) => quote !== '' && restsOn.text.includes(quote));
  if (!cited) return <p>{restsOn.text}</p>;
  const start = restsOn.text.indexOf(cited.quote);
  return (
    <p>
      <EvidenceHighlight
        text={restsOn.text}
        citations={[{ start, end: start + cited.quote.length, sourceId: cited.itemId }]}
        markLabel={t('inbox.restsOn.markLabel')}
        source={t('inbox.restsOn.source')}
      />
    </p>
  );
}
