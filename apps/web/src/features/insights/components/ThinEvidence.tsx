import { Card, CardHead, LevelMeter, Pager } from '@credalent/ui';
import { useTranslations } from '@credalent/i18n/react';
import { useState, type ReactNode } from 'react';
import { groupByJob, THIN_PER_JOB, thinGroupId, thinKey, type ThinRow } from '../domain/value.ts';

// AIV-P2-027: "Where evidence is thin" on the Main artboard (docs/01-design/artboards/Main.dc.html). Thin evidence is a
// gap to close, never a reason to reject (AGENTS.md 1.6). Deviations:
// - "Request evidence" opens the shared evidence request preview here, for the top-ranked candidates the
//   competency's real work does not back yet ("Not sent yet": nothing is sent until the recruiter confirms), where the
//   artboard links to a candidate's page (a competency backed for everyone ranked is not thin: nobody to ask);
// - AIV-P1-491: the rows sit under their job's title (open jobs only), {THIN_PER_JOB} a page with the shared Pager, and a
//   summary line ("50 thin competencies across 3 jobs") links to the first job;
// - with nothing thin it says so; with the metrics unreadable it says that instead of listing nothing.

type Drafts = ReadonlyMap<string, ReactNode>;

function ThinGroup({ group, drafts }: { group: ReturnType<typeof groupByJob>[number]; drafts: Drafts }) {
  const t = useTranslations('value.thin');
  const tp = useTranslations('pager');
  const [page, setPage] = useState(0);
  const pages = Math.ceil(group.rows.length / THIN_PER_JOB);
  const shown = group.rows.slice(page * THIN_PER_JOB, (page + 1) * THIN_PER_JOB);
  const titleId = `${thinGroupId(group.jobId)}-title`;
  return (
    <section id={thinGroupId(group.jobId)} aria-labelledby={titleId} className="scroll-mt-4 border-t border-border">
      <h3 id={titleId} className="px-6 pt-4 text-card text-text">
        {group.jobTitle}
      </h3>
      <ul>
        {shown.map((row) => (
          <li
            key={thinKey(row)}
            className="flex flex-wrap items-center gap-x-5 gap-y-3 border-t border-border px-6 py-4 first:border-t-0"
          >
            <div className="min-w-0 flex-[1_1_180px]">
              <div className="font-bold">{row.name}</div>
              <div className="text-meta text-text-2">
                {t('detail', { job: row.jobTitle, weight: row.weightPercent })}
              </div>
            </div>
            <LevelMeter level={row.backed} of={row.of} label={t('backed', { backed: row.backed, of: row.of })} />
            {drafts.get(thinKey(row))}
          </li>
        ))}
      </ul>
      {pages > 1 && (
        <div className="flex px-6 pb-4">
          <Pager
            page={page}
            pages={pages}
            onPage={setPage}
            summary={tp('summary', {
              from: page * THIN_PER_JOB + 1,
              to: Math.min(group.rows.length, (page + 1) * THIN_PER_JOB),
              total: group.rows.length,
            })}
            label={t('pages', { job: group.jobTitle })}
            previousLabel={tp('previous')}
            nextLabel={tp('next')}
            status={tp('status', { page: page + 1, pages })}
          />
        </div>
      )}
    </section>
  );
}

export function ThinEvidence({
  rows,
  drafts,
}: {
  /** Null when the metrics could not be read. */
  rows: ThinRow[] | null;
  /**
   * Each row's "Request evidence" button and, once opened, its preview (the evidence requests feature's own), by
   * `thinKey`.
   */
  drafts: Drafts;
}) {
  const t = useTranslations('value.thin');
  const tMetrics = useTranslations('value.supporting');
  const groups = groupByJob(rows ?? []);
  return (
    <Card
      as="section"
      flush
      id="thin-evidence"
      aria-labelledby="thin-title"
      className="min-w-0 scroll-mt-4 lg:col-span-7"
    >
      <CardHead id="thin-title" level={2} title={t('title')} className="pb-4" />
      {rows === null ? (
        <p role="alert" className="max-w-none border-t border-border px-6 py-4 text-body text-text-2">
          {tMetrics('error')}
        </p>
      ) : rows.length === 0 ? (
        <p className="max-w-none border-t border-border px-6 py-4 text-body text-text-2">{t('none')}</p>
      ) : (
        <>
          <p className="max-w-none px-6 pb-4 text-body text-text-2">
            <a href={`#${thinGroupId(groups[0]?.jobId ?? '')}`} className="font-bold text-action-text hover:underline">
              {t('summary', { count: rows.length, jobs: groups.length })}
            </a>
          </p>
          {groups.map((group) => (
            <ThinGroup key={group.jobId} group={group} drafts={drafts} />
          ))}
        </>
      )}
    </Card>
  );
}
