import { Button, Card } from '@credalent/ui';
import { useTranslations } from '@credalent/i18n/react';
import { useState, type ReactNode } from 'react';
import { groupByJob, THIN_PER_JOB, thinGroupId, thinKey, type ThinRow } from '../domain/value.ts';

// AIV-P2-027: "Where evidence is thin" on the Main artboard (docs/01-design/artboards/Main.dc.html). Thin evidence is a
// gap to close, never a reason to reject (AGENTS.md 1.6). Deviations:
// - "Request evidence" opens the shared evidence request preview here, for the top-ranked candidates the
//   competency's real work does not back yet ("Not sent yet": nothing is sent until the recruiter confirms), where the
//   artboard links to a candidate's page (a competency backed for everyone ranked is not thin: nobody to ask);
// - AIV-P1-491: the rows sit under their job's title (open jobs only), {THIN_PER_JOB} each with "Show all", and a
//   summary line ("50 thin competencies across 3 jobs") links to the first job;
// - with nothing thin it says so; with the metrics unreadable it says that instead of listing nothing.

function Segments({ backed, of }: { backed: number; of: number }) {
  return (
    <span aria-hidden="true" className="flex gap-0.5">
      {Array.from({ length: of }, (_, i) => (
        <i
          key={i}
          className={i < backed ? 'block h-3 w-2 rounded-[2px] bg-text' : 'block h-3 w-2 rounded-[2px] bg-border'}
        />
      ))}
    </span>
  );
}

type Drafts = ReadonlyMap<string, ReactNode>;

function ThinGroup({ group, drafts }: { group: ReturnType<typeof groupByJob>[number]; drafts: Drafts }) {
  const t = useTranslations('value.thin');
  const [all, setAll] = useState(false);
  const shown = all ? group.rows : group.rows.slice(0, THIN_PER_JOB);
  const titleId = `${thinGroupId(group.jobId)}-title`;
  return (
    <section id={thinGroupId(group.jobId)} aria-labelledby={titleId} className="scroll-mt-4 border-t border-border">
      <h3 id={titleId} className="px-5 pt-4 text-body font-semibold text-text">
        {group.jobTitle}
      </h3>
      <ul>
        {shown.map((row) => (
          <li
            key={thinKey(row)}
            className="flex flex-wrap items-center gap-x-5 gap-y-3 border-t border-border px-5 py-4 first:border-t-0"
          >
            <div className="min-w-0 flex-[1_1_180px]">
              <div className="font-semibold">{row.name}</div>
              <div className="text-meta text-text-2">
                {t('detail', { job: row.jobTitle, weight: row.weightPercent })}
              </div>
            </div>
            <div className="flex items-center gap-2.5">
              <Segments backed={row.backed} of={row.of} />
              <span className="font-medium tabular-nums">{t('backed', { backed: row.backed, of: row.of })}</span>
            </div>
            {drafts.get(thinKey(row))}
          </li>
        ))}
      </ul>
      {group.rows.length > THIN_PER_JOB && (
        <div className="px-5 pb-4">
          <Button size="compact" aria-expanded={all} onClick={() => setAll(!all)}>
            {all ? t('showFewer') : t('showAll', { count: group.rows.length })}
          </Button>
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
      <div className="flex flex-col gap-0.5 px-5 pt-5 pb-3.5">
        <h2 id="thin-title" className="font-display text-section text-text">
          {t('title')}
        </h2>
      </div>
      {rows === null ? (
        <p role="alert" className="max-w-none border-t border-border px-5 py-4 text-body text-text-2">
          {tMetrics('error')}
        </p>
      ) : rows.length === 0 ? (
        <p className="max-w-none border-t border-border px-5 py-4 text-body text-text-2">{t('none')}</p>
      ) : (
        <>
          <p className="max-w-none px-5 pb-3.5 text-body text-text-2">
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
