import type { CheckStatus, CvCheck as Check, CvCheckResult, CvJobMatch } from '@credalent/candidate-accounts';
import { useTranslations } from '@credalent/i18n/react';
import {
  Accordion,
  Button,
  Card,
  Chip,
  FilePicker,
  Label,
  PageHeader,
  Select,
  ValueBasis,
  type ChipTone,
} from '@credalent/ui';
import { Check as PassIcon, Clock, X } from 'lucide-react';
import type { ReactNode } from 'react';
import { acceptFor } from '@/features/files/domain/files.ts';
import { CV_MAX_BYTES, type CvCheckModel } from '../domain/cvCheck.ts';

// The free CV check, ported from CCheck.dc.html: "Can software read it?" (AIV-P3-010) and the check against one job
// (AIV-P3-011). Deviations:
// - the job card holds a match aid, missing words and writing notes, not the drawn competency findings or their heading
//   "Does it show what … needs?": those need the AI match (#1638), and the intro says words, not "show";
// - no Plus band: its tailoring, "See an example" and "See Plus" are not built (AIV-P4-012, AIV-P1-095);
// - "Show all checks" under the four rows lists each check with Pass, Warn or Fail: the rows hide which fix applies;
// - the CV picker is the shared FilePicker with its chosen-file row, "Reading your CV…" and error lines, not drawn.

const words: Record<CheckStatus, { tone: ChipTone; icon: ReactNode }> = {
  pass: { tone: 'ok', icon: <PassIcon aria-hidden /> },
  warn: { tone: 'warn', icon: <Clock aria-hidden /> },
  fail: { tone: 'err', icon: <X aria-hidden /> },
};

const size = (bytes: number) =>
  bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;

const values = (check: Check) => ({ pages: check.params.pages?.join(', ') ?? '', count: check.params.count ?? 0 });

const line = 'flex items-start gap-3 border-t border-border py-3.5';

function Results({ result }: { result: CvCheckResult }) {
  const t = useTranslations('cvCheck');
  // Keys built from a check's id and status; cvCheck.test.ts proves every pair the checks can answer has its words.
  const say = t as unknown as ((key: string, values?: Record<string, string | number>) => string) & {
    has: (key: string) => boolean;
  };
  return (
    <Card as="section" aria-labelledby="readable" contentClassName="flex flex-col">
      <h2 id="readable" className="font-display text-section tracking-tight">
        {t('readable')}
      </h2>
      <output className="block pt-1 pb-3 text-meta text-text-2">
        {t('passed', { passed: result.passed, total: result.rows.length })}
      </output>
      <ul>
        {result.rows.map(({ id, fix }) => (
          <li key={id} className={line}>
            <Chip tone={fix ? 'warn' : 'ok'} icon={words[fix ? 'warn' : 'pass'].icon}>
              {t(fix ? 'fix' : 'status.pass')}
            </Chip>
            <span className="min-w-0 flex-1 text-text-2">
              {!fix
                ? say(`rows.${id}`)
                : say(say.has(`rowFix.${fix.id}`) ? `rowFix.${fix.id}` : `parse.${fix.id}.${fix.status}`)}
            </span>
          </li>
        ))}
      </ul>
      <Accordion title={t('showAll')} className="border-t">
        <ul>
          {result.checks.map((check) => (
            <li key={check.id} className={line}>
              <Chip {...words[check.status]}>{t(`status.${check.status}`)}</Chip>
              <div className="min-w-0 flex-1">
                <p className="font-bold">{say(`names.${check.id}`)}</p>
                {check.status !== 'pass' && (
                  <p className="text-text-2">
                    {check.params.pages?.length ? `${t('onPages', values(check))}. ` : ''}
                    {say(`parse.${check.id}.${check.status}`, values(check))}
                  </p>
                )}
              </div>
            </li>
          ))}
        </ul>
      </Accordion>
    </Card>
  );
}

function JobResults({ title, match }: { title: string; match: CvJobMatch }) {
  const t = useTranslations('cvCheck');
  return (
    <Card as="section" aria-labelledby="job-match" contentClassName="flex flex-col">
      <h2 id="job-match" className="font-display text-section tracking-tight">
        {t('jobHeading', { job: title })}
      </h2>
      <div className={`${line} mt-3 flex-col gap-1`}>
        <p className="flex flex-wrap items-center gap-x-3">
          <span className="font-bold">{t('aid', { score: match.aid })}</span>
          <ValueBasis basis="observed" label={t('observed')} />
        </p>
        <p className="text-meta text-text-2">{t('aidNote')}</p>
      </div>
      <div className="border-t border-border py-3.5">
        <h3 className="font-bold">{t('missingTitle')}</h3>
        {match.missing.length ? (
          <>
            <ul className="flex flex-wrap gap-2 py-2">
              {match.missing.map((word) => (
                <li key={word}>
                  <Chip>{word}</Chip>
                </li>
              ))}
            </ul>
            <p className="text-meta text-text-2">{t('missingNote')}</p>
          </>
        ) : (
          <p className="text-text-2">{t('missingNone')}</p>
        )}
      </div>
      <div className="border-t border-border pt-3.5">
        <h3 className="font-bold">{t('writingTitle')}</h3>
        {!match.writing?.length ? (
          <p className="text-text-2">{t(match.writing ? 'writingNone' : 'writingUnread')}</p>
        ) : (
          <ul>
            {match.writing.map(({ rule, excerpt, word, count }, i) => (
              <li key={`${i}-${rule}`} className="flex flex-col gap-0.5 py-2">
                <p className="font-bold">{t(`finding.${rule}`, { word: word ?? '', count: count ?? 0 })}</p>
                <q className="break-words text-text-2">{excerpt}</q>
                <p className="text-meta text-text-2">{t(`writing.${rule}`)}</p>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Card>
  );
}

export function CvCheck({ jobs, job, onJob, file, state, onFile, onRun }: CvCheckModel) {
  const t = useTranslations('cvCheck');
  const files = useTranslations('files');
  const running = state.phase === 'running';
  const chosen = jobs.find(({ slug }) => slug === job);
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t('title')} description={t('intro')} />
      <Card as="section" aria-label={t('yourCv')} contentClassName="flex flex-wrap items-end justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-1.5">
          <span className="text-label font-bold">{t('yourCv')}</span>
          <FilePicker
            label={t('upload')}
            hint={files('limits.cv')}
            accept={acceptFor('cv')}
            disabled={running}
            selected={
              file && {
                name: file.name,
                size: size(file.size),
                removeText: t('remove'),
                removeLabel: t('removeNamed', { name: file.name }),
                onRemove: () => onFile(null),
              }
            }
            onSelect={([next]) => next && onFile(next)}
          />
        </div>
        {chosen && (
          <div className="flex min-w-0 max-w-sm flex-[1_1_260px] flex-col gap-1.5">
            <Label htmlFor="cv-job">{t('checkAgainst')}</Label>
            <Select id="cv-job" value={chosen.slug} disabled={running} onChange={(event) => onJob(event.target.value)}>
              {jobs.map(({ slug, title }) => (
                <option key={slug} value={slug}>
                  {title}
                </option>
              ))}
            </Select>
          </div>
        )}
        <Button variant="primary" disabled={!file || file.size > CV_MAX_BYTES || running} onClick={() => void onRun()}>
          {t('run')}
        </Button>
      </Card>
      {state.phase !== 'done' && <p className="text-text-2">{t('privacy')}</p>}
      <output className="block text-text-2 empty:hidden">{running ? t('running') : null}</output>
      {state.phase === 'error' && (
        <p role="alert" className="font-bold text-err-text">
          {state.error === 'tooLarge' ? files('limits.cv') : t(`errors.${state.error}`)}
        </p>
      )}
      {state.phase === 'done' && (
        <div className="flex flex-wrap items-start gap-6">
          <div className="min-w-0 flex-[1_1_340px]">
            <Results result={state.result} />
          </div>
          {chosen && (
            <div className="min-w-0 flex-[1.4_1_420px]">
              {state.result.match ? (
                <JobResults title={chosen.title} match={state.result.match} />
              ) : (
                <p className="text-text-2">{t('unavailable')}</p>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
