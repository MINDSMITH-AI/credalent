'use client';

import { useTranslations } from '@credalent/i18n/react';
import { PROFICIENCY_LEVELS } from '@credalent/jobs';
import { Card, Chip } from '@credalent/ui';
import type { CatalogueView } from '../domain/catalogue.ts';

type PackJobType = CatalogueView['domainPacks']['packs'][number]['jobTypes'][number];
type Entry = PackJobType['core'][number];

const summary =
  'flex min-h-11 cursor-pointer items-center gap-2 rounded-control px-2 font-bold text-text pointer-coarse:min-h-11';

/** One competency: what it means, the evidence that counts and its level guide. Always desirable. */
function CatalogueEntry({ entry }: { entry: Entry }) {
  const t = useTranslations('ops.catalogue');
  const tp = useTranslations('proficiency');
  return (
    <li className="flex flex-col gap-2 border-t border-border pt-3">
      <h4 className="text-body font-bold text-text">{entry.name}</h4>
      <p className="text-body text-text-2">{entry.meaning}</p>
      <p className="flex flex-wrap gap-2">
        <Chip>{t('desirable')}</Chip>
        <Chip>{t('levelNeeded', { level: tp('level', { level: entry.levelNeeded }) })}</Chip>
      </p>
      <dl className="grid gap-x-6 gap-y-1 sm:grid-cols-[max-content_1fr]">
        <dt className="text-meta font-bold text-text-2">{t('evidence')}</dt>
        <dd className="text-body text-text">{entry.evidence}</dd>
        {/* A version published before the five levels has no description for 2 and 4: those rows are left out. */}
        {PROFICIENCY_LEVELS.map((level) => {
          const description = entry.levels[level];
          return (
            description && (
              <div key={level} className="contents">
                <dt className="text-meta font-bold text-text-2">{tp('level', { level })}</dt>
                <dd className="text-body text-text">{description}</dd>
              </div>
            )
          );
        })}
        {(['indicators', 'negativeIndicators'] as const).map(
          (field) =>
            entry[field].length > 0 && (
              <div key={field} className="contents">
                <dt className="text-meta font-bold text-text-2">{t(field)}</dt>
                <dd className="text-body text-text">
                  <ul className="list-disc ps-5">
                    {entry[field].map((line) => (
                      <li key={line}>{line}</li>
                    ))}
                  </ul>
                  <span className="text-meta text-text-3">{t('guidance')}</span>
                </dd>
              </div>
            ),
        )}
      </dl>
    </li>
  );
}

function EntryGroup({ title, entries }: { title: string; entries: readonly Entry[] }) {
  if (!entries.length) return null;
  return (
    <section className="flex flex-col gap-2">
      <h3 className="text-meta font-bold text-text-2">{title}</h3>
      <ul className="flex flex-col gap-3">
        {entries.map((entry) => (
          <CatalogueEntry key={entry.name} entry={entry} />
        ))}
      </ul>
    </section>
  );
}

/**
 * The published job types and domain packs, read-only (AIV-P5-015), shown while no draft is open; changes are made in a
 * draft (AIV-P2-045, CatalogueEditor). Packs and job types expand with native disclosure, which the keyboard opens with
 * Enter or Space.
 */
export function Catalogue({ view }: { view: CatalogueView }) {
  const t = useTranslations();
  return (
    <div className="flex flex-col gap-6">
      <Card title={t('ops.catalogue.jobTypes', { version: view.jobTypes.version })} level={2}>
        <div className="overflow-x-auto">
          <table className="w-full text-start text-body">
            <thead className="text-meta text-text-2">
              <tr>
                <th scope="col" className="py-2 pe-4 text-start font-bold">
                  {t('ops.catalogue.columns.jobType')}
                </th>
                <th scope="col" className="py-2 pe-4 text-start font-bold">
                  {t('ops.catalogue.evidence')}
                </th>
                <th scope="col" className="py-2 text-start font-bold">
                  {t('ops.catalogue.columns.starters')}
                </th>
              </tr>
            </thead>
            <tbody>
              {view.jobTypes.entries.map((entry) => (
                <tr key={entry.key} className="border-t border-border align-top">
                  <th scope="row" className="py-2 pe-4 text-start font-bold text-text">
                    {entry.label}
                  </th>
                  <td className="py-2 pe-4 text-text-2">{entry.evidence}</td>
                  <td className="py-2 text-text">
                    <ul>
                      {entry.starterCompetencies.map((name) => (
                        <li key={name}>
                          {name}
                          {!entry.anchored.includes(name) && (
                            <span className="text-meta text-text-3">{` · ${t('ops.catalogue.noCodeAnchors')}`}</span>
                          )}
                        </li>
                      ))}
                    </ul>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Card title={t('ops.catalogue.domainPacks', { version: view.domainPacks.version })} level={2}>
        <ul className="flex flex-col gap-1">
          {view.domainPacks.packs.map((pack) => (
            <li key={pack.key}>
              <details className="rounded-control border border-border">
                <summary className={summary}>
                  {pack.label}
                  <span className="ms-auto text-meta font-normal text-text-2">
                    {t('ops.catalogue.packSummary', {
                      version: view.domainPacks.version,
                      count: pack.jobTypes.length,
                    })}
                  </span>
                </summary>
                <ul className="flex flex-col gap-1 p-2">
                  {pack.jobTypes.map((entry) => (
                    <li key={entry.jobType}>
                      <details>
                        <summary className={summary}>
                          {entry.label}
                          <span className="ms-auto text-meta font-normal text-text-2">
                            {t('ops.catalogue.competencies', { count: entry.count })}
                          </span>
                        </summary>
                        <div className="flex flex-col gap-4 px-2 pt-2 pb-4">
                          <EntryGroup title={t('ops.catalogue.core')} entries={entry.core} />
                          <EntryGroup title={t('ops.catalogue.more')} entries={entry.more} />
                        </div>
                      </details>
                    </li>
                  ))}
                </ul>
              </details>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
