import { describe, expect, it } from 'vitest';
import { check, emptyCompetency, hasProblems, initialTemplate, toInput, type TemplateValues } from './templateForm.ts';

// AIV-P1-559: the job template form's values, what it sends, and what to fix first. Synthetic text only.

const valid: TemplateValues = {
  name: 'Applied AI engineer, Senior',
  seniority: 'individual:senior',
  competencies: [{ ref: 'platform|ai_llm|rag design', levelNeeded: 4, weightPercent: '20', type: 'mandatory' }],
  skills: [{ ref: 'workspace|northwind_scoring', levelNeeded: 3 }],
};

describe('A job template form', () => {
  it('sends the entries it names by source, pack and key, with the weight as a number', () => {
    expect(toInput('0190d4a2-0000-7000-8000-00000000f559', valid)).toMatchObject({
      id: '0190d4a2-0000-7000-8000-00000000f559',
      seniority: { track: 'individual', level: 'senior' },
      competencies: [{ source: 'platform', packKey: 'ai_llm', key: 'rag design', levelNeeded: 4, weightPercent: 20 }],
      skills: [{ source: 'workspace', key: 'northwind_scoring', levelNeeded: 3 }],
    });
    expect(hasProblems(check(valid))).toBe(false);
  });

  it('needs a name and one competency, and names the rows to fix', () => {
    expect(check({ ...valid, name: ' ', competencies: [] })).toMatchObject({ name: true, competencies: true });
    const row = check({ ...valid, competencies: [emptyCompetency()], skills: [{ ref: '', levelNeeded: 3 }] });
    expect(row.rows).toMatchObject({ 'competencies.0.key': true, 'skills.0.key': true });
    expect(
      check({
        ...valid,
        competencies: [
          {
            ...valid.competencies[0],
            ref: valid.competencies[0]?.ref ?? '',
            levelNeeded: 4,
            type: 'mandatory' as const,
            weightPercent: '150',
          },
        ],
      }).rows,
    ).toEqual({
      'competencies.0.weightPercent': true,
    });
  });

  it('opens a stored template as it was saved, and an empty one for a new template', () => {
    expect(initialTemplate(null)).toEqual({ name: '', seniority: '', competencies: [], skills: [] });
    const stored = initialTemplate({
      id: 'x',
      name: valid.name,
      seniority: { track: 'individual', level: 'senior' },
      competencies: [
        {
          source: 'platform',
          packKey: 'ai_llm',
          key: 'rag design',
          levelNeeded: 4,
          weightPercent: 20,
          type: 'mandatory',
        },
      ],
      skills: [{ source: 'workspace', key: 'northwind_scoring', levelNeeded: 3 }],
      updatedAt: new Date(),
    });
    expect(stored).toEqual(valid);
  });
});
