// Skill tags under a competency (AIV-P1-670, Pilot-Review artboard "Proof we look for" chips). Deviations: the artboard draws
// the chips only; the remove button on each tag and "Add a skill" are the ticket's (owner, 18 Dec 2026). "Add a skill" is a
// text box that suggests the catalogue's skills as you type (a native datalist): a name the catalogue lacks is filed for the
// operator's review and shows as a tag marked "not in the catalogue", which the scoring guide does not hold until it is a skill.
// AIV-P1-696: each competency's group also offers suggested skills, not in the description, as "+ name" buttons; nothing is
// added until the recruiter picks one (AGENTS.md 1.5). A competency with no skill yet says so.
import { useTranslations } from '@credalent/i18n/react';
import { Button, Chip, IconButton, Input } from '@credalent/ui';
import { Plus, X } from 'lucide-react';
import { useId, useState } from 'react';
import type { SkillTag } from '../domain/draft.ts';

const focusOnMount = (el: HTMLElement | null) => el?.focus();

type Props = {
  competency: string;
  tags: readonly SkillTag[];
  /** The catalogue's skill names the box suggests. */
  options: readonly string[];
  onAdd: (name: string) => void;
  onRemove: (name: string) => void;
  /** A suggested skill picked into the group. */
  onPick: (name: string) => void;
};

export function SkillTags({ competency, tags, options, onAdd, onRemove, onPick }: Props) {
  const t = useTranslations('jobDraft.skills');
  const [adding, setAdding] = useState(false);
  const list = useId();
  const kept = tags.filter((tag) => !tag.suggested);
  const offered = tags.filter((tag) => tag.suggested);
  return (
    <div className="flex flex-col items-start gap-1.5">
      {kept.length === 0 && <p className="text-meta text-text-2">{t(offered.length > 0 ? 'noneSuggested' : 'none')}</p>}
      {kept.length > 0 && (
        <ul aria-label={t('listLabel', { competency })} className="flex flex-wrap gap-1.5">
          {kept.map((tag) => (
            <li key={tag.name} className="flex flex-col items-start gap-0.5">
              <Chip>
                {tag.name}
                {tag.key === null && <span className="text-text-2">{t('forReview')}</span>}
                <IconButton
                  variant="ghost"
                  label={t('remove', { name: tag.name })}
                  icon={<X aria-hidden="true" className="size-3.5" />}
                  className="-my-1.5 -me-2"
                  onClick={() => onRemove(tag.name)}
                />
              </Chip>
              {tag.quote && <span className="text-meta text-text-2">{t('from', { quote: tag.quote })}</span>}
            </li>
          ))}
        </ul>
      )}
      {offered.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-meta text-text-2">{t('suggested')}</span>
          <ul aria-label={t('suggestedLabel', { competency })} className="flex flex-wrap gap-1.5">
            {offered.map((tag) => (
              <li key={tag.name}>
                <Button
                  size="compact"
                  aria-label={t('pick', { name: tag.name, competency })}
                  onClick={() => onPick(tag.name)}
                >
                  <Plus aria-hidden="true" className="size-3.5" />
                  {tag.name}
                </Button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {adding ? (
        <form
          className="flex flex-wrap items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            const field = e.currentTarget.elements.namedItem('skill') as HTMLInputElement;
            onAdd(field.value);
            field.value = '';
            setAdding(false);
          }}
        >
          <Input
            name="skill"
            list={list}
            maxLength={120}
            aria-label={t('addLabel', { competency })}
            ref={focusOnMount}
          />
          <datalist id={list}>
            {options.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </datalist>
          <Button type="submit" size="compact">
            {t('add')}
          </Button>
          <Button size="compact" onClick={() => setAdding(false)}>
            {t('cancel')}
          </Button>
        </form>
      ) : (
        <Button size="compact" aria-label={t('addTo', { competency })} onClick={() => setAdding(true)}>
          <Plus aria-hidden="true" className="size-3.5" />
          {t('addSkill')}
        </Button>
      )}
    </div>
  );
}
