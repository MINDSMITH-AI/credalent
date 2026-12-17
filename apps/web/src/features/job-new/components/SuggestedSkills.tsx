import { useTranslations } from '@credalent/i18n/react';
import { Card, Checkbox, Chip } from '@credalent/ui';
import type { SuggestedSkill } from '../domain/draft.ts';

type Props = {
  skills: readonly (SuggestedSkill & { ticked: boolean })[];
  /** Names the description states that the catalogue lacks, filed for the operator's review (AIV-P1-558). */
  forReview: number;
  onToggle: (key: string) => void;
};

/**
 * Add a job: the skills the description states (AIV-P1-560). Deviation: the RoleNew artboard draws no skills; this is a
 * plain list under the competencies. Each starts unticked (nothing is added until the recruiter ticks it), and a ticked
 * one is saved as desirable at "Proficient (3 of 5)" under the competency named, for the scoring guide to change.
 */
export function SuggestedSkills({ skills, forReview, onToggle }: Props) {
  const t = useTranslations('jobDraft.skills');
  if (skills.length === 0 && forReview === 0) return null;
  return (
    <Card as="section" aria-labelledby="job-draft-skills" contentClassName="flex flex-col gap-3">
      <h2 id="job-draft-skills" className="font-display text-section text-text">
        {t('heading')}
      </h2>
      {skills.length > 0 && <p className="text-body text-text-2">{t('note')}</p>}
      <ul className="flex flex-col gap-1">
        {skills.map((skill) => (
          <li key={skill.key} className="flex flex-wrap items-center gap-x-3">
            <Checkbox
              checked={skill.ticked}
              onChange={() => onToggle(skill.key)}
              label={t('row', { name: skill.name, competency: skill.competency })}
            />
            {skill.source === 'workspace' && <Chip>{t('private')}</Chip>}
          </li>
        ))}
      </ul>
      {forReview > 0 && <p className="text-body text-text">{t('review', { count: forReview })}</p>}
    </Card>
  );
}
