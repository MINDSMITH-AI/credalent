'use client';

import { useTranslations } from '@credalent/i18n/react';
import { Breadcrumb, buttonClassName, Card, Chip, FormFooter, PageHeader } from '@credalent/ui';
import { IMPORT_HREF } from '../domain/catalogueImport.ts';
import {
  ArrowDownUp,
  Briefcase,
  ChevronRight,
  ClipboardCheck,
  Globe,
  History,
  Layers,
  ListChecks,
  Network,
  Pencil,
  Sparkles,
  Target,
  ToggleRight,
  type LucideIcon,
} from 'lucide-react';
import type { Route } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import type { EntryStatus, PackRow } from '../domain/catalogueEditor.ts';
import {
  competencyNewHref,
  HUB_CARDS,
  hubHref,
  jobTypeNewHref,
  masterDataHref,
  packEditHref,
  packNewHref,
  platformCompetencyNewHref,
  skillNewHref,
  skillReviewHref,
  type HubCard,
  type HubCounts,
  type MasterDataList,
} from '../domain/masterData.ts';
import { EntryStatusBadge } from './CatalogueEditor.tsx';

/*
 * The master data hub and the frame of every master data page, from the owner's mockups
 * docs/01-design/artboards/master-data/hub.png and skills-list.png (AIV-P1-683). Deviations:
 * - Competencies is new master data (AIV-P1-683), and an Owner also has Feature master and Countries and VAT, in place of
 *   Regions (owner, 29 Dec 2026, AIV-P1-770); a 3-column grid from xl, 2 from md, 1 below.
 * - Add <thing> sits in a footer bar fixed to the bottom of the window, not beside Version history (owner, 19 Dec 2026:
 *   add and the other actions go in one big footer); the header keeps secondary links only.
 * - Icon tiles take token tints (data and brand colours), not the mockup's exact hues; no raw hex (AGENTS.md 4).
 * - No breadcrumb on the hub and no line under a card's count (owner, 27 Dec 2026, AIV-P1-764).
 * - The Evaluations count is its runs ("1 entry" in the mockup counts the same thing).
 */

type FramePage = MasterDataList | 'versions' | 'review' | 'kit';

export const MASTER_DATA_ICONS: Record<FramePage | HubCard, LucideIcon> = {
  'job-types': Briefcase,
  competencies: Target,
  families: Network,
  'industry-packs': Layers,
  kit: Layers,
  skills: Sparkles,
  features: ToggleRight,
  countries: Globe,
  evaluations: ClipboardCheck,
  versions: History,
  review: ListChecks,
};

// Decorative tints from the tokens (the icon carries no meaning on its own; the card's title does). Violet only on
// Evaluations: they are the assistant's eval, the one thing violet marks.
const TINTS: Record<HubCard, string> = {
  'job-types': 'bg-brand-subtle text-brand-text',
  competencies: 'bg-data-amber/15 text-data-amber',
  skills: 'bg-info-bg text-info-text',
  'industry-packs': 'bg-data-blue/15 text-data-blue',
  features: 'bg-brand-subtle text-brand-text',
  countries: 'bg-data-teal/15 text-data-teal',
  evaluations: 'bg-data-violet/15 text-data-violet',
};

/**
 * The one breadcrumb of every master data page below the hub, lists and editors alike: `trail` (Master data / …) / the
 * page. It starts at the menu's section, as every console breadcrumb (AIV-P1-764). The page itself is text, not a link.
 */
export function MasterDataBreadcrumb({
  trail = [],
  current,
}: {
  trail?: { href: string; label: string }[];
  current: string;
}) {
  const tb = useTranslations('breadcrumb');
  return (
    <Breadcrumb
      label={tb('label')}
      items={[
        ...trail.map((c) => (
          <Link key={c.href} href={c.href as Route}>
            {c.label}
          </Link>
        )),
        <span key="current" className="font-bold text-text">
          {current}
        </span>,
      ]}
    />
  );
}

/** "Version history", the secondary link every master data header carries. */
export function VersionHistoryLink() {
  const t = useTranslations('ops.catalogue');
  return (
    <Link href="/ops/master-data/versions" className={buttonClassName('secondary')}>
      <History aria-hidden="true" className="size-4" />
      {t('historyLink')}
    </Link>
  );
}

/**
 * A master data page's header: breadcrumb (Master data / …), the title with its icon, and its secondary
 * links. No line under the title saying what the list is (owner, 27 Dec 2026, AIV-P1-763); `subtitle` is a record's own
 * facts (a kit's status). `trail` is what sits between Master data and the page itself.
 */
export function MasterDataHeader({
  page,
  title,
  subtitle,
  actions,
  trail = [],
}: {
  page: FramePage;
  title: string;
  subtitle?: ReactNode;
  actions?: ReactNode;
  trail?: { href: string; label: string }[];
}) {
  const t = useTranslations('ops');
  const Icon = MASTER_DATA_ICONS[page];
  return (
    <PageHeader
      breadcrumb={
        <MasterDataBreadcrumb
          trail={[{ href: '/ops/master-data', label: t('catalogue.title') }, ...trail]}
          current={title}
        />
      }
      title={
        <span className="flex items-center gap-3">
          <Icon aria-hidden="true" className="size-6 shrink-0" strokeWidth={1.75} />
          {title}
        </span>
      }
      description={subtitle && <span className="block ps-9 text-body text-text-2">{subtitle}</span>}
      actions={
        <>
          {actions}
          {page !== 'versions' && <VersionHistoryLink />}
        </>
      }
    />
  );
}

/** The footer bar fixed to the bottom of the window, holding the page's one primary action (owner, 19 Dec 2026). */
export function MasterDataFooter({ children }: { children: ReactNode }) {
  return <FormFooter>{children}</FormFooter>;
}

/** The footer's Add link: the page's one primary. */
export function AddLink({ href, label }: { href: string; label: string }) {
  return (
    <Link href={href as Route} className={buttonClassName('primary')}>
      {label}
    </Link>
  );
}

type Addable = 'job-types' | 'competencies' | 'skills' | 'industry-packs' | 'kit';

/**
 * A list page's frame: its header with the list's secondary link (Job families, Review proposed, Edit kit), the list,
 * and the footer bar with its Add (the page's one primary). `pack` is the kit a kit page shows.
 */
export function MasterListFrame({
  list,
  pack,
  pendingSkills,
  readOnly = false,
  children,
}: {
  list: MasterDataList | 'kit';
  pack?: PackRow | undefined;
  pendingSkills: number;
  /** The role may only read master data: no Add and no Edit kit, whose pages answer 403 (ADR-029 point 6). */
  readOnly?: boolean;
  children: ReactNode;
}) {
  const t = useTranslations('ops.catalogue');
  const kits = { href: masterDataHref('industry-packs'), label: t('lists.names.industry-packs') };
  const open = pack !== undefined && pack.status !== 'archived';
  const adds: Record<Addable, string | undefined> = {
    'job-types': jobTypeNewHref,
    competencies: platformCompetencyNewHref,
    skills: skillNewHref,
    'industry-packs': packNewHref,
    kit: pack && open ? competencyNewHref(pack.key) : undefined,
  };
  const addKey = list in adds ? (list as Addable) : undefined;
  const add = readOnly ? undefined : addKey && adds[addKey];
  const secondary =
    list === 'job-types' ? (
      <Link href={masterDataHref('families') as Route} className={buttonClassName('secondary')}>
        <Network aria-hidden="true" className="size-4" />
        {t('lists.names.families')}
      </Link>
    ) : list === 'skills' && pendingSkills > 0 ? (
      <Link href={skillReviewHref as Route} className={buttonClassName('secondary')}>
        <ListChecks aria-hidden="true" className="size-4" />
        {t('list.review', { count: pendingSkills })}
      </Link>
    ) : list === 'kit' && pack && open && !readOnly ? (
      <Link href={packEditHref(pack.key) as Route} className={buttonClassName('secondary')}>
        <Pencil aria-hidden="true" className="size-4" />
        {t('editor.editPack')}
      </Link>
    ) : undefined;
  return (
    <>
      {list === 'kit' ? (
        pack && (
          <MasterDataHeader
            page="kit"
            title={pack.label}
            trail={[kits]}
            subtitle={<EntryStatusBadge status={pack.status} />}
            actions={secondary}
          />
        )
      ) : (
        <MasterDataHeader page={list} title={t(`lists.names.${list}`)} actions={secondary} />
      )}
      {children}
      {addKey && add && (
        <MasterDataFooter>
          <AddLink href={add} label={t(`list.add.${addKey}`)} />
        </MasterDataFooter>
      )}
    </>
  );
}

/**
 * An editor's header, from the owner's mockups docs/01-design/artboards/master-data/edit-*.png (AIV-P1-683): the
 * breadcrumb, "Edit job type" or "Add a job type", the entry's name with its status and the published version on one
 * line, and Version history at the top right. `trail` sits between Master data and the entry; `record` is absent while
 * adding. Deviation: the breadcrumb is the one every master data page has (Master data / …), with no ←.
 */
export function EditorHeader({
  title,
  trail,
  record,
}: {
  title: string;
  trail: { href: string; label: string }[];
  record?: { name: string; status: EntryStatus; version: number } | undefined;
}) {
  const t = useTranslations('ops');
  return (
    <PageHeader
      breadcrumb={
        <MasterDataBreadcrumb
          trail={[{ href: '/ops/master-data', label: t('catalogue.title') }, ...trail]}
          current={record?.name ?? title}
        />
      }
      title={title}
      description={
        record && (
          <span className="flex flex-wrap items-center gap-3 text-body text-text-2">
            <span className="text-text">{record.name}</span>
            <EntryStatusBadge status={record.status} />
            <span aria-hidden="true">{'|'}</span>
            {t('catalogue.editor.version', { version: record.version })}
          </span>
        )
      }
      actions={<VersionHistoryLink />}
    />
  );
}

/** The hub at /ops/master-data: one card per list, the whole card a link named by its title. */
export function MasterDataHub({
  counts,
  pendingSkills,
  readOnly = false,
}: {
  counts: HubCounts;
  pendingSkills: number;
  /** The role may only read master data: no link to the import page, which answers 403. */
  readOnly?: boolean;
}) {
  const t = useTranslations('ops');
  const count = (card: HubCard) =>
    card === 'industry-packs'
      ? t('catalogue.hub.kits', { kits: counts['industry-packs'], competencies: counts.kitCompetencies })
      : t('catalogue.hub.entries', { count: counts[card] ?? 0 });
  return (
    <>
      <PageHeader
        title={t('catalogue.title')}
        actions={
          <span className="flex flex-wrap gap-3">
            {!readOnly && (
              <Link href={IMPORT_HREF as Route} className={buttonClassName('secondary')}>
                <ArrowDownUp aria-hidden="true" className="size-4" />
                {t('catalogue.importExport.title')}
              </Link>
            )}
            <VersionHistoryLink />
          </span>
        }
      />
      <ul className="grid gap-6 md:grid-cols-2 xl:grid-cols-3">
        {HUB_CARDS.filter((card) => counts[card] !== undefined).map((card) => {
          const Icon = MASTER_DATA_ICONS[card];
          return (
            <Card
              key={card}
              as="li"
              className="relative transition-[border-color,background-color] duration-motion ease-case hover:border-brand hover:bg-surface-subtle has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-focus motion-reduce:transition-none"
              contentClassName="flex h-full flex-col gap-5"
            >
              <div className="flex gap-5">
                <span
                  aria-hidden="true"
                  className={`grid size-16 shrink-0 place-items-center rounded-card ${TINTS[card]}`}
                >
                  <Icon className="size-8" strokeWidth={1.75} />
                </span>
                <div className="flex min-w-0 flex-col gap-2">
                  <h2 className="font-display text-section text-text">
                    {/* The stretched link: its ::after covers the card, so the whole card opens the list. */}
                    <Link
                      href={hubHref(card) as Route}
                      className="outline-none after:absolute after:inset-0 after:content-['']"
                    >
                      {card === 'features' || card === 'countries'
                        ? t(`${card}.title`)
                        : t(`catalogue.lists.names.${card}`)}
                    </Link>
                  </h2>
                  <p className="text-card text-text">{count(card)}</p>
                  {card === 'skills' && pendingSkills > 0 && (
                    <Chip tone="info" icon={<ListChecks aria-hidden="true" />} className="self-start">
                      {t('catalogue.hub.toReview', { count: pendingSkills })}
                    </Chip>
                  )}
                </div>
              </div>
              <span
                aria-hidden="true"
                className="mt-auto flex items-center justify-end gap-1 border-t border-border pt-4 text-label text-action-text"
              >
                {t('catalogue.hub.manage')}
                <ChevronRight className="size-5" />
              </span>
            </Card>
          );
        })}
      </ul>
    </>
  );
}
