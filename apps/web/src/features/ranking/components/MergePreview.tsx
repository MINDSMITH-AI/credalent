'use client';

import { useTranslations } from '@credalent/i18n/react';
import { Card, Chip } from '@credalent/ui';
import { basisKey, differences, type MergeSide, type PossibleDuplicate } from '../domain/duplicates.ts';

/** What merging two records combines, side by side (AIV-P1-475): the ranking's and the spreadsheet import's preview. */
export function MergePreview({ of }: { of: Pick<PossibleDuplicate, 'reasons' | 'survivor' | 'merged'> }) {
  const t = useTranslations('ranking.duplicates');
  const different = differences(of);
  return (
    <>
      {of.reasons.length > 0 && <p className="font-bold">{t('basis', { basis: basisKey(of.reasons) })}</p>}
      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <Side heading={t('stays', { name: of.survivor.name })} side={of.survivor} different={different} />
        <Side heading={t('mergedIn', { name: of.merged.name })} side={of.merged} different={different} />
      </div>
      {(of.survivor.score || of.merged.score) && (
        <p className="mt-4 font-bold">{t('assessedAgain', { name: of.survivor.name })}</p>
      )}
      <p className="mt-4 font-bold">{t('nothingDeleted', { name: of.survivor.name })}</p>
    </>
  );
}

function Side({
  heading,
  side,
  different,
}: {
  heading: string;
  side: MergeSide;
  different: ReturnType<typeof differences>;
}) {
  const t = useTranslations('ranking.duplicates');
  const tStage = useTranslations('ranking.stages');
  const tSource = useTranslations('addApplicants.sources');
  const mark = (on: boolean) => on && <Chip>{t('different')}</Chip>;
  const values = (list: string[]) =>
    list.length === 0 ? <span className="text-text-2">{t('noneOnFile')}</span> : list.join(', ');
  return (
    <Card as="section" tone="inset" contentClassName="flex flex-col gap-2">
      <h3 className="text-body font-bold text-text">{heading}</h3>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-2 text-meta">
        <dt className="text-text-2">{t('fields.name')}</dt>
        <dd className="flex flex-wrap items-center gap-2 break-words">
          {side.name}
          {mark(different.name)}
        </dd>
        <dt className="text-text-2">{t('fields.emails')}</dt>
        <dd className="flex flex-wrap items-center gap-2 break-all">
          {values(side.emails)}
          {mark(different.emails)}
        </dd>
        <dt className="text-text-2">{t('fields.phones')}</dt>
        <dd className="flex flex-wrap items-center gap-2">
          {values(side.phones)}
          {mark(different.phones)}
        </dd>
        <dt className="text-text-2">{t('fields.score')}</dt>
        <dd>{side.score ? t('score', side.score) : t('noScore')}</dd>
        <dt className="text-text-2">{t('fields.files')}</dt>
        <dd>
          {side.files.length === 0 ? (
            <span className="text-text-2">{t('noneOnFile')}</span>
          ) : (
            <ul className="flex flex-col gap-1">
              {side.files.map((file) => (
                <li key={file.fileId}>
                  {/* The opaque id only: the route redirects to a 5-minute link, kept out of the address bar. */}
                  <a
                    href={`/api/files/${file.fileId}/link`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="break-all text-text underline underline-offset-3"
                  >
                    {file.name ?? t('file')}
                    <span className="sr-only"> {t('newTab')}</span>
                  </a>{' '}
                  <span className="text-text-2">{t('received', { date: file.receivedAt })}</span>
                </li>
              ))}
            </ul>
          )}
        </dd>
      </dl>
      {side.applications.length === 0 ? (
        <p className="text-meta text-text-2">{t('noApplications')}</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {side.applications.map((application, i) => (
            <li key={i} className="flex flex-col gap-1">
              <span>{application.job || t('noJob')}</span>
              <span className="text-meta text-text-2">
                {application.keepsStage
                  ? t('stageKept', { stage: tStage(application.stage), kept: tStage(application.keepsStage) })
                  : t('stage', { stage: tStage(application.stage) })}
              </span>
              <span className="flex flex-wrap gap-1">
                {application.sources.map((source) => (
                  <Chip key={source}>{tSource(source)}</Chip>
                ))}
              </span>
            </li>
          ))}
        </ul>
      )}
      <p className="text-meta text-text-2">{t('evidence', { count: side.evidenceSources })}</p>
    </Card>
  );
}
