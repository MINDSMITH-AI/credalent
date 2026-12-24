'use client';

import { useTranslations } from '@credalent/i18n/react';
import { IMPORTANCE_LEVELS, LINK_ROLES } from '@credalent/jobs';
import { Button, FieldError, IconButton, Select, ToolbarSearch } from '@credalent/ui';
import { Plus, X } from 'lucide-react';
import { useRef, useState, type ReactNode } from 'react';
import type { DraftModel } from '../domain/catalogueEditor.ts';
import { linkableSkills, type LinkedSkillValue } from '../domain/catalogueForm.ts';
import { FormSection, InfoTip, TableFrame, dense, td, th } from './CatalogueFormParts.tsx';

/**
 * The "Linked skills" card of a competency editor (AIV-P1-683), shared by the platform competency and the industry kit
 * competency (AIV-P1-686): search the catalogue's skills, set Core or Supporting and importance 1 to 5, remove.
 */
export function LinkedSkillsCard({
  draft,
  skills,
  onChange,
  error,
}: {
  draft: DraftModel;
  skills: LinkedSkillValue[];
  onChange: (skills: LinkedSkillValue[]) => void;
  error?: ReactNode;
}) {
  const t = useTranslations('ops.catalogue.editor');
  const searchRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const nameOf = (key: string) => draft.skillEntries.find((k) => k.key === key)?.name ?? key;
  const matches = query.trim() ? linkableSkills(draft, skills, query).slice(0, 8) : [];
  const setSkill = (i: number, patch: Partial<LinkedSkillValue>) =>
    onChange(skills.map((s, j) => (j === i ? { ...s, ...patch } : s)));
  return (
    <FormSection
      title={t('cards.linkedSkills.title')}
      lead={t('cards.linkedSkills.lead')}
      action={
        <Button onClick={() => searchRef.current?.focus()}>
          <Plus aria-hidden="true" className="size-4" />
          {t('linkedSkills.link')}
        </Button>
      }
    >
      <div className="flex flex-col gap-2">
        <ToolbarSearch
          label={t('linkedSkills.search')}
          ref={searchRef}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        {query.trim() &&
          (matches.length === 0 ? (
            <p className="text-meta text-text-2">{t('linkedSkills.noMatch')}</p>
          ) : (
            <ul aria-label={t('linkedSkills.matches')} className="flex flex-col gap-1">
              {matches.map((skill) => (
                <li key={skill.key}>
                  <Button
                    variant="ghost"
                    className="w-full justify-start"
                    onClick={() => {
                      onChange([...skills, { skill: skill.key, importance: 3, role: 'supporting' }]);
                      setQuery('');
                      searchRef.current?.focus();
                    }}
                  >
                    <Plus aria-hidden="true" className="size-4" />
                    {t('linkedSkills.add', { name: skill.name })}
                  </Button>
                </li>
              ))}
            </ul>
          ))}
      </div>
      <TableFrame>
        <table className="w-full text-text" {...dense}>
          <caption className="sr-only">{t('cards.linkedSkills.title')}</caption>
          <thead>
            <tr>
              <th scope="col" className={th}>
                {t('table.skill')}
              </th>
              <th scope="col" className={th}>
                {t('table.role')}
                <InfoTip text={t('table.roleTip')} />
              </th>
              <th scope="col" className={th}>
                {t('table.importance')}
                <InfoTip text={t('table.importanceTip')} />
              </th>
              <th scope="col" className={`${th} w-px`}>
                <span className="sr-only">{t('table.actions')}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {skills.length === 0 && (
              <tr>
                <td colSpan={4} className={`${td} text-text-2`}>
                  {t('linkedSkills.none')}
                </td>
              </tr>
            )}
            {skills.map((link, i) => {
              const name = nameOf(link.skill);
              return (
                <tr key={link.skill}>
                  <td className={`${td} font-bold`}>{name}</td>
                  <td className={`${td} py-2`}>
                    <Select
                      aria-label={t('linkedSkills.roleOf', { name })}
                      className="min-w-36"
                      value={link.role}
                      onChange={(event) =>
                        setSkill(i, {
                          role: event.target.value === 'fundamental' ? 'fundamental' : 'supporting',
                        })
                      }
                    >
                      {LINK_ROLES.map((role) => (
                        <option key={role} value={role}>
                          {t(`role.${role}`)}
                        </option>
                      ))}
                    </Select>
                  </td>
                  <td className={`${td} py-2`}>
                    <Select
                      aria-label={t('linkedSkills.importanceOf', { name })}
                      className="min-w-20"
                      value={String(link.importance)}
                      onChange={(event) => setSkill(i, { importance: Number(event.target.value) })}
                    >
                      {IMPORTANCE_LEVELS.map((level) => (
                        <option key={level} value={level}>
                          {level}
                        </option>
                      ))}
                    </Select>
                  </td>
                  <td className={`${td} py-2`}>
                    <span className="flex justify-end">
                      <IconButton
                        label={t('fields.remove', { value: name })}
                        icon={<X aria-hidden="true" className="size-4" />}
                        onClick={() => {
                          onChange(skills.filter((_, j) => j !== i));
                          searchRef.current?.focus();
                        }}
                      />
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </TableFrame>
      {error && <FieldError id="linked-skills-error">{error}</FieldError>}
    </FormSection>
  );
}
