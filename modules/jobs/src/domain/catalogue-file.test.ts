import { describe, expect, it } from 'vitest';
import type { CatalogueVersion } from './catalogue.ts';
import { catalogueFile, catalogueFileSchema, fileProblem } from './catalogue-file.ts';

// AIV-P1-567: the catalogue as a file. Synthetic catalogue text only.
const LEVELS = { 1: 'Follows a guide', 2: 'Works with help', 3: 'Works alone', 4: 'Leads others', 5: 'Sets the bar' };
const published: CatalogueVersion = {
  version: 14,
  status: 'published',
  publishedAt: new Date('2026-12-20T09:00:00.000Z'),
  publishedBy: '0190d4a2-0000-7000-8000-00000000a001',
  reason: 'Synthetic publish reason',
  families: [{ key: 'engineering', label: { en: 'Engineering', ar: 'الهندسة' }, state: 'published' }],
  jobTypes: [
    {
      key: 'backend_engineering',
      label: { en: 'Backend engineering' },
      evidence: { en: 'Services shipped' },
      starterCompetencies: ['API design'],
      defaults: [{ competency: 'api_design', weightPercent: 100, levelNeeded: 3, type: 'mandatory' }],
      codeAnchors: {},
      state: 'published',
      family: 'engineering',
    },
  ],
  regions: [{ key: 'uae', label: { en: 'UAE' }, state: 'published' }],
  packs: [],
  competencies: [
    {
      key: 'api_design',
      name: 'API design',
      meaning: 'Designs clear service contracts.',
      evidence: 'API specifications',
      levels: LEVELS,
      indicators: [],
      negativeIndicators: [],
      state: 'published',
    },
  ],
  skills: [],
};

describe('catalogueFile', () => {
  it('Scenario Outline: states the version and holds only the scope asked for', () => {
    expect(catalogueFile(published, 'all')).toMatchObject({ kind: 'credalent.catalogue', version: 14, scope: 'all' });
    expect(Object.keys(catalogueFile(published, 'all'))).toEqual(
      expect.arrayContaining(['families', 'competencies', 'jobTypes', 'skills', 'regions', 'packs']),
    );
    expect(catalogueFile(published, 'jobTypes')).toEqual({
      kind: 'credalent.catalogue',
      version: 14,
      scope: 'jobTypes',
      jobTypes: [
        {
          key: 'backend_engineering',
          label: 'Backend engineering',
          evidence: 'Services shipped',
          family: 'engineering',
          defaults: [{ competency: 'api_design', weightPercent: 100, levelNeeded: 3, type: 'mandatory' }],
          state: 'published',
        },
      ],
    });
  });

  it('Scenario: carries definitions only: not who published the version, why, or when', () => {
    const text = JSON.stringify(catalogueFile(published, 'all'));
    for (const header of ['0190d4a2-0000-7000-8000-00000000a001', 'Synthetic publish reason', '2026-12-20'])
      expect(text).not.toContain(header);
  });
});

describe('catalogueFileSchema', () => {
  it('reads its own export back unchanged, and drops anything else a file carries', () => {
    const file = catalogueFile(published, 'all');
    expect(catalogueFileSchema.parse(JSON.parse(JSON.stringify(file)))).toEqual(file);
    const padded = {
      ...file,
      workspace: 'Meridian Talent',
      families: [{ ...file.families?.[0], jobTitle: 'Engineer' }],
    };
    expect(catalogueFileSchema.parse(padded)).toEqual(file);
  });

  it('says where a file fails, by path, never by value', () => {
    const refused = catalogueFileSchema.safeParse({
      kind: 'credalent.catalogue',
      version: 14,
      scope: 'families',
      families: [
        { key: 'engineering', label: 'Engineering', state: 'published' },
        { key: 'sales', state: 'published' },
      ],
    });
    expect(refused.success).toBe(false);
    if (!refused.success) expect(fileProblem(refused.error)).toMatch(/^families\[1\]\.label: /);
    const other = catalogueFileSchema.safeParse({ kind: 'something else', version: 1, scope: 'all' });
    if (!other.success) expect(fileProblem(other.error)).toMatch(/^kind: /);
  });
});
