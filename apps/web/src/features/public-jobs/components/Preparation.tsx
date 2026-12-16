import { useTranslations } from '@credalent/i18n/react';
import { Button, Card, Label, Textarea } from '@credalent/ui';
import { LockKeyhole } from 'lucide-react';
import { checkWording } from '../domain/cv-check.ts';
import type { Ref } from 'react';
import type { JobDetailProps } from './JobDetail.tsx';

export type PreparationProps = {
  matches: string[][] | null;
  tasks: number[];
  input: Ref<HTMLTextAreaElement>;
  reset: () => void;
  runCheck: () => void;
  onToggle: (i: number) => void;
};
export function Preparation({
  competencies,
  profile,
  matches,
  input,
  reset,
  runCheck,
}: Pick<JobDetailProps, 'competencies' | 'profile'> & PreparationProps) {
  const t = useTranslations('candidate.job.prepare');
  const profileTerms = profile ? [...new Set(checkWording(profile, competencies).flat())] : [];
  const found = matches?.filter((row) => row.length > 0).length ?? 0;
  return (
    <Card as="section" aria-labelledby="prepare" contentClassName="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="prepare" className="text-section">
          {t('title')}
        </h2>
      </div>
      {profile && (
        <div className="rounded-control bg-brand-subtle p-4">
          <p className="text-meta font-bold text-brand-text">{t('profile')}</p>
          <p className="text-card wrap-anywhere">{profile}</p>
          <p className="mt-1 text-meta">
            {profileTerms.length ? t('overlap', { terms: profileTerms.join(', ') }) : t('noOverlap')}
          </p>
        </div>
      )}
      <p className="text-text-2">{t('intro')}</p>
      <div className="flex gap-2 text-meta text-text-2">
        <LockKeyhole aria-hidden className="size-4 shrink-0" />
        {t('privacy')}
      </div>
      {matches ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-control bg-brand-subtle p-4">
          <div aria-live="polite">
            <strong>{t('coverage', { found, total: competencies.length })}</strong>
            <p className="text-meta">{t('limit')}</p>
          </div>
          <Button onClick={reset}>{t('reset')}</Button>
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          <Label htmlFor="private-check">{t('paste')}</Label>
          <Textarea
            ref={input}
            id="private-check"
            autoComplete="off"
            spellCheck={false}
            maxLength={50000}
            rows={3}
            placeholder={t('hint')}
          />
          <Button className="self-start" onClick={runCheck}>
            {t('run')}
          </Button>
        </div>
      )}
    </Card>
  );
}
