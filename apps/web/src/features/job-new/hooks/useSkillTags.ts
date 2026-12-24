import { nameKey } from '@credalent/jobs';
import { useState } from 'react';
import type { SkillOption, SkillTag } from '../domain/draft.ts';
import { fileSkillForReview } from '../services/fileSkill.ts';

/**
 * The skills under each competency (AIV-P1-560, AIV-P1-670): the description's, then the recruiter's additions and
 * removals, and the suggestions to pick (AIV-P1-696).
 */
export function useSkillTags(skillOptions: readonly SkillOption[]) {
  const [tags, setTags] = useState<SkillTag[]>([]);
  return {
    tags,
    set: setTags,
    view: {
      forRow: (rowId: string) => tags.filter((tag) => tag.rowId === rowId),
      onRemove: (rowId: string, name: string) =>
        setTags((now) => now.filter((tag) => !(tag.rowId === rowId && tag.name === name))),
      /** A name the catalogue has becomes its skill; any other is filed for the operator's review and shown as a tag. */
      onAdd: (rowId: string, entered: string) => {
        const name = entered.trim();
        if (!name || tags.some((tag) => tag.rowId === rowId && !tag.suggested && nameKey(tag.name) === nameKey(name)))
          return;
        // The same name offered as a suggestion here is that pick.
        setTags((now) => now.filter((tag) => !(tag.rowId === rowId && nameKey(tag.name) === nameKey(name))));
        const known = skillOptions.find((skill) => skill.names.some((n) => nameKey(n) === nameKey(name)));
        if (known) return setTags((now) => [...now, { rowId, key: known.key, source: 'platform', name: known.name }]);
        setTags((now) => [...now, { rowId, key: null, source: 'platform', name }]);
        void fileSkillForReview(name).catch(() => undefined);
      },
      /** A suggested skill the recruiter picks joins the competency's group (AIV-P1-696); one the catalogue lacks is filed for review. */
      onPick: (rowId: string, name: string) => {
        const picked = tags.find((tag) => tag.rowId === rowId && tag.suggested && tag.name === name);
        if (!picked) return;
        const { suggested: _offered, ...kept } = picked;
        setTags((now) => now.map((tag) => (tag === picked ? kept : tag)));
        if (picked.key === null) void fileSkillForReview(name).catch(() => undefined);
      },
    },
  };
}
