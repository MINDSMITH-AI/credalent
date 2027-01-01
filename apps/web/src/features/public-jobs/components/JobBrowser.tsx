import { useTranslations } from '@credalent/i18n/react';
import { Button, buttonClassName, Card, LevelMeter, SegmentedControl } from '@credalent/ui';
import { Bookmark, BriefcaseBusiness } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import type { JobCardData } from '../domain/jobs-list.ts';
import { candidateEvidenceText } from '../domain/jobs-list.ts';
import { JobCard } from './JobCard.tsx';

export type BrowseProps = {
  visible: JobCardData[];
  selected: JobCardData | undefined;
  saved: string[];
  onlySaved: boolean;
  /** The saved jobs' cards are asked from the server after a page load. */
  savedLoad: 'loading' | 'failed' | 'ready';
  onSelect: (slug: string) => void;
  onSave: (slug: string) => void;
  onFilterSaved: (only: boolean) => void;
};
export function JobBrowser({
  visible,
  selected,
  onSelect,
  saved,
  onlySaved,
  savedLoad,
  onSave,
  onFilterSaved,
  pending,
  empty,
}: BrowseProps & { pending: boolean; empty: ReactNode }) {
  const t = useTranslations();
  return (
    <div className="flex flex-col gap-4">
      <SegmentedControl
        legend={<span className="sr-only">{t('candidate.jobs.show')}</span>}
        value={onlySaved ? 'saved' : 'all'}
        onValueChange={(value) => onFilterSaved(value === 'saved')}
        options={[
          { value: 'all', label: t('candidate.jobs.browse') },
          {
            value: 'saved',
            label: (
              <>
                <Bookmark size={16} aria-hidden />
                {t('candidate.jobs.saved', { count: saved.length })}
              </>
            ),
          },
        ]}
      />
      {/* Saved cards the page already holds still show while the rest are asked for, or did not come. */}
      {onlySaved && selected && savedLoad !== 'ready' && <output>{t(`candidate.jobs.${savedLoad}`)}</output>}
      {!selected ? (
        onlySaved ? (
          <output>
            {t(
              saved.length === 0 || savedLoad === 'ready'
                ? 'candidate.jobs.nothingSaved'
                : `candidate.jobs.${savedLoad}`,
            )}
          </output>
        ) : (
          empty
        )
      ) : (
        <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
          <ul aria-busy={pending || undefined} className="grid gap-3">
            {visible.map((job) => {
              const marked = saved.includes(job.slug);
              return (
                <li key={job.slug} className={selected.slug === job.slug ? 'rounded-card ring-action lg:ring-2' : ''}>
                  <JobCard job={job} />
                  <div className="flex justify-between gap-2 px-2">
                    <Button
                      className="max-lg:hidden"
                      variant="ghost"
                      aria-label={t('candidate.jobs.preview', { title: job.title })}
                      aria-pressed={selected.slug === job.slug}
                      onClick={() => onSelect(job.slug)}
                    >
                      {t('candidate.jobs.previewLabel')}
                    </Button>
                    <Button
                      variant="ghost"
                      size="iconOnly"
                      aria-label={t(marked ? 'candidate.jobs.remove' : 'candidate.jobs.save', { title: job.title })}
                      aria-pressed={marked}
                      onClick={() => onSave(job.slug)}
                    >
                      <Bookmark size={18} fill={marked ? 'currentColor' : 'none'} aria-hidden />
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
          <div
            key={selected.slug}
            aria-live="polite"
            className="hidden lg:sticky lg:top-6 lg:block lg:max-h-[calc(100dvh-3rem)] lg:overflow-y-auto"
          >
            <Card contentClassName="flex flex-col gap-4">
              <p className="flex items-center gap-2 text-text-2">
                <BriefcaseBusiness aria-hidden size={18} />
                {[selected.descriptor, selected.location].filter(Boolean).join(' · ')}
              </p>
              <h2 className="font-display text-section">{selected.title}</h2>
              {selected.pay && <p className="font-bold">{selected.pay}</p>}
              <Link className={buttonClassName('secondary')} href={`/jobs/${selected.slug}`}>
                {t('candidate.jobs.viewJob')}
              </Link>
              {selected.preview?.description && (
                <p className="line-clamp-4 whitespace-pre-line text-text-2">{selected.preview.description}</p>
              )}
              <h3 className="font-display text-card">{t('candidate.job.needsTitle')}</h3>
              {selected.preview?.competencies.some((skill) => !candidateEvidenceText(skill)) && (
                <p className="text-text-2">{t('candidate.job.evidenceGeneral')}</p>
              )}
              {selected.preview?.competencies.map((skill, i) => (
                <details key={i} className="border-t border-border">
                  <summary className="min-h-11 cursor-pointer py-3 font-bold">{skill.name}</summary>
                  <LevelMeter level={skill.levelNeeded} label={t('proficiency.level', { level: skill.levelNeeded })} />
                  {candidateEvidenceText(skill) && <p className="mt-2 text-text-2">{candidateEvidenceText(skill)}</p>}
                </details>
              ))}
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}
