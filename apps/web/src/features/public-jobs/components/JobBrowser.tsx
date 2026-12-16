import { useTranslations } from '@credalent/i18n/react';
import { Button, buttonClassName, Card, LevelMeter } from '@credalent/ui';
import { Bookmark, BriefcaseBusiness } from 'lucide-react';
import Link from 'next/link';
import type { JobCardData } from '../domain/jobs-list.ts';
import { candidateEvidenceText } from '../domain/jobs-list.ts';
import { JobCard } from './JobCard.tsx';

export type BrowseProps = {
  visible: JobCardData[];
  selected: JobCardData | undefined;
  saved: string[];
  onlySaved: boolean;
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
  onSave,
  onFilterSaved,
  pending,
}: BrowseProps & { pending: boolean }) {
  const t = useTranslations();
  const count = visible.filter((j) => saved.includes(j.slug)).length;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap gap-2">
        <Button
          variant={onlySaved ? 'ghost' : 'secondary'}
          aria-pressed={!onlySaved}
          onClick={() => onFilterSaved(false)}
        >
          {t('candidate.jobs.browse')}
        </Button>
        <Button
          variant={onlySaved ? 'secondary' : 'ghost'}
          aria-pressed={onlySaved}
          onClick={() => onFilterSaved(true)}
        >
          <Bookmark size={16} aria-hidden />
          {t('candidate.jobs.saved', { count })}
        </Button>
      </div>
      {!selected ? (
        <output>{t('candidate.jobs.nothingSaved')}</output>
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
              <h2 className="text-title">{selected.title}</h2>
              {selected.pay && <p className="font-bold">{selected.pay}</p>}
              <Link className={buttonClassName('secondary')} href={`/jobs/${selected.slug}`}>
                {t('candidate.jobs.viewJob')}
              </Link>
              {selected.preview?.description && (
                <p className="line-clamp-4 text-text-2">{selected.preview.description}</p>
              )}
              <h3 className="text-section">{t('candidate.job.needsTitle')}</h3>
              {selected.preview?.competencies.map((skill, i) => (
                <details key={i} className="border-t border-border">
                  <summary className="min-h-11 cursor-pointer py-3 font-bold">{skill.name}</summary>
                  <LevelMeter
                    level={skill.levelNeeded}
                    label={t('candidate.job.level', { level: skill.levelNeeded })}
                  />
                  <p className="mt-2 text-text-2">
                    {candidateEvidenceText(skill, (name) => t('candidate.job.evidenceFallback', { name }))}
                  </p>
                </details>
              ))}
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}
