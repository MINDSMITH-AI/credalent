'use client';
// AIV-P1-551: the pack's compact overview, from the approved agency reference's Recruiter view ("Decision pack · Draft ·
// 5 of 10 assessed · No active links", "Edit client note", the preview beside it). One card: the pack's name, the
// prepared line, who it is for, how many candidates and how many decided, the pack's status, the workspace's branding
// chip, the actions, and the note with how it reads. Deviations, each with its reason:
// - the actions are secondary: the view's one primary button stays "Record decisions", the decision a person makes
//   (AGENTS.md 1.5), so "Preview the client view", "Share pack" and "Email the results" sit in the shared ActionsMenu;
// - "Share pack" and "Email the results" open their existing previews (ShareWithClient, EmailResults), not a new flow;
// - no export or audit link here: the pack has no export of its own, and the job header already offers the audit trail;
// - no job status: the job header above shows it;
// - the branding chip shows the agency's tile and name only, never its colour on the recruiter page (ADR-016); an admin's
//   chip links to Settings, where branding is saved;
// - the note's preview is plain text in Credalent's type, not the client page's layout: "Preview the client view" shows
//   that.

import { useTranslations } from '@credalent/i18n/react';
import {
  Accordion,
  ActionsMenu,
  BrandScope,
  BrandTile,
  Card,
  CheckIcon,
  Chip,
  ClockIcon,
  buttonClassName,
} from '@credalent/ui';
import type { Route } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import type { BrandingView } from '@/features/branding';
import { initials } from '@/features/shell/domain/shell.ts';
import { packHref } from '@/features/ranking/domain/pack.ts';
import type { NoteView, PackPage } from '../domain/pack.ts';
import { PackNote } from './PackFacts.tsx';

export function PackHeader({
  pack,
  branding,
  note,
  actions,
}: {
  pack: PackPage;
  branding: BrandingView | undefined;
  /** The note editor, for a reader who may prepare the pack. */
  note: NoteView | undefined;
  /** Comparison, share and results triggers, after "Preview the client view". */
  actions: ReactNode;
}) {
  const t = useTranslations('decisionPack');
  // Recorded decisions only: a choice not yet recorded is nobody's decision (AGENTS.md 1.5).
  const decided = pack.members.filter((m) => m.decision).length;
  return (
    <Card contentClassName="flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <h2 id="pack-title" className="font-display text-section text-text">
            {/* A pack already named for its job says it once. */}
            {pack.name.endsWith(pack.job) ? pack.name : t('title', { name: pack.name, job: pack.job })}
          </h2>
          <p className="text-meta text-text-2">
            {pack.rubricVersion === null
              ? t('prepared', { date: pack.preparedAt })
              : t('preparedOn', { date: pack.preparedAt, version: pack.rubricVersion })}
          </p>
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-meta text-text-2">
            {pack.client && <span>{t('preparedFor', { client: pack.client })}</span>}
            <span className="tabular-nums">{t('header.candidates', { count: pack.members.length })}</span>
            <span className="tabular-nums">{t('header.progress', { decided, count: pack.members.length })}</span>
            {pack.decided ? (
              <Chip tone="ok" icon={<CheckIcon className="size-3.5" />}>
                {t('header.decided', { date: pack.decided.at })}
              </Chip>
            ) : (
              <Chip icon={<ClockIcon className="size-3.5" />}>{t('header.open')}</Chip>
            )}
          </p>
        </div>
        {branding && <BrandChip branding={branding} editable={pack.mayBrand === true} />}
      </div>
      <p className="text-body text-text-2">{t('youDecide')}</p>
      <ActionsMenu label={t('header.actions')} className="md:justify-start">
        {/* packHref builds the path from opaque ids, which typed routes cannot check. */}
        <Link href={`${packHref(pack.jobId, pack.packId)}/preview` as Route} className={buttonClassName('secondary')}>
          {t('openPreview')}
        </Link>
        {actions}
      </ActionsMenu>
      {pack.mayPrepare && note && <NotePreview view={note} agency={pack.client !== null} />}
    </Card>
  );
}

/** The workspace's tile and name; for an admin, a link to Settings > Branding. */
function BrandChip({ branding, editable }: { branding: BrandingView; editable: boolean }) {
  const t = useTranslations();
  const chip = 'inline-flex min-h-11 items-center gap-2 rounded-control border border-border px-2 text-meta text-text';
  const content = (
    <BrandScope color={branding.brandColor} onColor={branding.onBrand} className="contents">
      <BrandTile
        size="sm"
        label={t('branding.logo.alt', { name: branding.name })}
        initials={initials(branding.name)}
        logoSrc={branding.logoSrc}
        accent={branding.accent}
        brand={!!branding.brandColor}
      />
      <span className="font-bold">{t('decisionPack.header.brand', { name: branding.name })}</span>
    </BrandScope>
  );
  return editable ? (
    <Link href="/app/settings#branding" className={`${chip} hover:bg-surface-subtle`}>
      {content}
    </Link>
  ) : (
    <span className={chip}>{content}</span>
  );
}

/** The note as the reader of the pack will see it, live as it is typed, with its editor behind "Edit note". */
function NotePreview({ view, agency }: { view: NoteView; agency: boolean }) {
  const t = useTranslations('decisionPack.header');
  return (
    <Card tone="inset" contentClassName="flex flex-col gap-2">
      <span className="text-meta font-bold text-text-2">{t('notePreview', { agency: agency ? 'yes' : 'no' })}</span>
      <p className="text-body whitespace-pre-line text-text">{view.note.trim() || t('noteEmpty')}</p>
      <Accordion title={t('editNote')}>
        <PackNote view={view} />
      </Accordion>
    </Card>
  );
}
