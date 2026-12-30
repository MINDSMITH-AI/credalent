// Skill tags under a competency (AIV-P1-670, Pilot-Review artboard "Proof we look for" chips). Deviations: the artboard draws
// the chips only; the remove button on each tag and "Add a skill" are the ticket's (owner, 18 Dec 2026). "Add a skill" is a
// text box that suggests the catalogue's skills as you type (a native datalist): a name the catalogue lacks is filed for the
// operator's review and shows as a tag marked "not in the catalogue", which the scoring guide does not hold until it is a skill.
// AIV-P1-696: each competency's group also offers suggested skills, not in the description, as "+ name" buttons; nothing is
// added until the recruiter picks one (AGENTS.md 1.5). A competency with no skill yet says so.
// AIV-P1-698 (artboard 3.2c): the suggestions fold to one line with a count; a competency with no skill shows them open, with
// "Add all". The description's words behind a tag are listed in the open row (CompetencyItem), not under each chip.
import { useTranslations } from '@credalent/i18n/react';
import { ButtonRow, Button, Chip, IconButton, Input } from '@credalent/ui';
import { Plus, TriangleAlert, X } from 'lucide-react';
import { useId, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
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
  const [unfolded, setUnfolded] = useState(false);
  const empty = kept.length === 0;
  const picks = useId();
  const add = useRef<HTMLButtonElement>(null);
  // The box leaves with its focus: "Add a skill", drawn again, takes it.
  const close = () => {
    flushSync(() => setAdding(false));
    add.current?.focus();
  };
  // The picked button leaves: the list stays open and the next suggestion, else "Add a skill", takes its focus.
  const pick = (name: string, button: HTMLElement) => {
    const item = button.closest('li');
    const next = (item?.nextElementSibling ?? item?.previousElementSibling)?.querySelector('button');
    (next ?? add.current)?.focus();
    setUnfolded(true);
    onPick(name);
  };
  return (
    <div
      className={
        empty
          ? 'flex flex-col items-start gap-2 rounded-control border border-warn-border bg-warn-bg p-3'
          : 'flex flex-col items-start gap-2'
      }
    >
      {empty && (
        <p className="flex items-center gap-2 text-meta font-bold text-warn-text">
          <TriangleAlert aria-hidden="true" className="size-3.5 shrink-0" />
          {t(offered.length > 0 ? 'noneSuggested' : 'none')}
        </p>
      )}
      {kept.length > 0 && (
        <ul aria-label={t('listLabel', { competency })} className="flex flex-wrap gap-2">
          {kept.map((tag) => (
            <li key={tag.name}>
              <Chip className="max-w-full">
                <span className="min-w-0 whitespace-normal">{tag.name}</span>
                {tag.key === null && <span className="text-text-2">{t('forReview')}</span>}
                <IconButton
                  variant="ghost"
                  label={t('remove', { name: tag.name })}
                  icon={<X aria-hidden="true" className="size-3.5" />}
                  className="-my-2 -me-2"
                  onClick={() => onRemove(tag.name)}
                />
              </Chip>
            </li>
          ))}
        </ul>
      )}
      {offered.length > 0 && !empty && (
        <Button
          size="compact"
          variant="ghost"
          aria-expanded={unfolded}
          aria-controls={picks}
          aria-label={t('suggestedCountFor', { count: offered.length, competency })}
          onClick={() => setUnfolded((now) => !now)}
        >
          {t('suggestedCount', { count: offered.length })}
        </Button>
      )}
      {offered.length > 0 && (empty || unfolded) && (
        <div id={picks} className="flex flex-wrap items-center gap-2">
          <ul aria-label={t('suggestedLabel', { competency })} className="flex flex-wrap gap-2">
            {offered.map((tag) => (
              <li key={tag.name}>
                <Button
                  size="wrap"
                  aria-label={t('pick', { name: tag.name, competency })}
                  onClick={(e) => pick(tag.name, e.currentTarget)}
                >
                  <Plus aria-hidden="true" className="size-3.5 shrink-0" />
                  {tag.name}
                </Button>
              </li>
            ))}
          </ul>
          {empty && offered.length > 1 && (
            <Button
              size="compact"
              aria-label={t('addAllTo', { count: offered.length, competency })}
              onClick={() => {
                add.current?.focus();
                offered.forEach((tag) => onPick(tag.name));
              }}
            >
              {t('addAll', { count: offered.length })}
            </Button>
          )}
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
            close();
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
          <ButtonRow
            className="ms-auto"
            cancel={
              <Button size="compact" onClick={close}>
                {t('cancel')}
              </Button>
            }
            main={
              <Button type="submit" size="compact">
                {t('add')}
              </Button>
            }
          />
        </form>
      ) : (
        <Button ref={add} size="compact" aria-label={t('addTo', { competency })} onClick={() => setAdding(true)}>
          <Plus aria-hidden="true" className="size-3.5" />
          {t('addSkill')}
        </Button>
      )}
    </div>
  );
}
