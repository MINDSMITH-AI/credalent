import { describe, expect, it } from 'vitest';
import { CATALOGUE_V1 } from '../infrastructure/catalogue-v1.fixture.ts';
import { roleLabel } from './catalogue.ts';
import { changedDetails, JobError, validSeniority } from './job.ts';
import { SENIORITY_LEVELS, seniorityWords } from './seniority.ts';

// AIV-P1-556: two seniority ladders, a role in its family, and an existing job type read as a role.
describe('seniority tracks', () => {
  it('keeps individual contributor and management as separate ladders', () => {
    expect(SENIORITY_LEVELS.individual).toEqual(['entry', 'junior', 'mid', 'senior', 'staff', 'principal']);
    expect(SENIORITY_LEVELS.management).toEqual(['lead', 'manager', 'senior_manager', 'director']);
  });

  it.each([
    [{ track: 'individual', level: 'staff' }, true],
    [{ track: 'management', level: 'senior_manager' }, true],
    [{ track: 'individual', level: 'manager' }, false],
    [{ track: 'management', level: 'principal' }, false],
    [{ track: 'contractor', level: 'senior' }, false],
    [{ track: 'individual' }, false],
  ])('validSeniority(%j) accepts only a level of its own track: %s', (value, ok) => {
    if (ok) expect(validSeniority(value)).toEqual(value);
    else expect(() => validSeniority(value)).toThrow(JobError);
  });

  it('reads null as not set', () => {
    expect(validSeniority(null)).toBeNull();
  });

  it('words a seniority for the draft prompt, never as years', () => {
    expect(seniorityWords({ track: 'management', level: 'senior_manager' })).toBe('Senior manager (management)');
    expect(seniorityWords({ track: 'individual', level: 'entry' })).toBe('Entry (individual contributor)');
  });

  it('names a seniority change only when it differs, and never when left out', () => {
    const job = { title: 'T', description: 'D', location: null, seniority: null };
    const senior = { track: 'individual', level: 'senior' } as const;
    expect(changedDetails(job, { ...job, seniority: senior })).toEqual(['seniority']);
    expect(changedDetails({ ...job, seniority: senior }, { ...job, seniority: { ...senior } })).toEqual([]);
    const { seniority: _left, ...withoutSeniority } = job;
    expect(changedDetails({ ...job, seniority: senior }, withoutSeniority)).toEqual([]);
  });
});

describe('roleLabel: an existing job type reads as a role in its family', () => {
  it('prefixes the family', () => {
    expect(roleLabel(CATALOGUE_V1, 'qa_test_automation')).toBe('Software engineering · QA and test automation');
  });

  it('shows the role alone when it has no family, and the key for an unknown one', () => {
    const unplaced = {
      ...CATALOGUE_V1,
      jobTypes: CATALOGUE_V1.jobTypes.map((t) => (t.key === 'sales' ? { ...t, family: null } : t)),
    };
    expect(roleLabel(unplaced, 'sales')).toBe('Sales');
    expect(roleLabel(CATALOGUE_V1, 'unknown_role')).toBe('unknown_role');
  });

  it('keeps an archived family on an older job', () => {
    const archived = {
      ...CATALOGUE_V1,
      families: CATALOGUE_V1.families.map((f) => (f.key === 'engineering' ? { ...f, state: 'archived' as const } : f)),
    };
    expect(roleLabel(archived, 'devops_sre')).toBe('Software engineering · DevOps and SRE');
  });

  it('names a role once when it shares its family’s name', () => {
    expect(roleLabel(CATALOGUE_V1, 'data_ml')).toBe('Data and machine learning');
  });
});
