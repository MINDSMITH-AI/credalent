import { describe, expect, it } from 'vitest';
import { CATALOGUE_V1 } from '@/test/catalogue-v1.ts';
import { companyFromEmail, parseCreateWorkspaceForm, workspaceName } from './signup';

const form = (fields: Record<string, string>) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
};

describe('parseCreateWorkspaceForm', () => {
  it('keeps a trimmed company and a known hiring focus', () => {
    expect(
      parseCreateWorkspaceForm(form({ company: '  Demo Hiring Co ', hiringFocus: 'ai_llm_engineering' }), CATALOGUE_V1),
    ).toEqual({
      company: 'Demo Hiring Co',
      hiringFocus: 'ai_llm_engineering',
    });
  });

  it('accepts an empty or missing company (Company is optional)', () => {
    expect(parseCreateWorkspaceForm(form({ hiringFocus: 'sales' }), CATALOGUE_V1)).toEqual({
      company: '',
      hiringFocus: 'sales',
    });
  });

  // AIV-P1-691: "Something else" already says it.
  it('never takes the fallback job type as a focus, offered or not', () => {
    const [first] = CATALOGUE_V1.jobTypes;
    if (!first) throw new Error('version 1 holds job types');
    const offered = { ...CATALOGUE_V1, jobTypes: [...CATALOGUE_V1.jobTypes, { ...first, key: 'other_role' }] };
    expect(parseCreateWorkspaceForm(form({ hiringFocus: 'other_role' }), offered)).toBeNull();
  });

  it('takes the catch-alls, and refuses a job type the published catalogue retired', () => {
    expect(parseCreateWorkspaceForm(form({ hiringFocus: 'several' }), CATALOGUE_V1)).toEqual({
      company: '',
      hiringFocus: 'several',
    });
    const retired = {
      ...CATALOGUE_V1,
      jobTypes: CATALOGUE_V1.jobTypes.map((t) => ({ ...t, state: 'archived' as const })),
    };
    expect(parseCreateWorkspaceForm(form({ hiringFocus: 'sales' }), retired)).toBeNull();
  });

  // AIV-P1-165 "Creating a workspace asks only what it needs".
  it('accepts a blank or missing hiring focus ("What do you hire for most?" is optional)', () => {
    expect(parseCreateWorkspaceForm(form({ hiringFocus: '' }), CATALOGUE_V1)).toEqual({ company: '', hiringFocus: '' });
    expect(parseCreateWorkspaceForm(form({}), CATALOGUE_V1)).toEqual({ company: '', hiringFocus: '' });
  });

  // AIV-P1-060 "Say what else I hire for".
  it('keeps the trimmed "Something else" text only for the focus "other", and nothing when it is blank', () => {
    expect(
      parseCreateWorkspaceForm(form({ hiringFocus: 'other', hiringFocusOther: '  Clinical research  ' }), CATALOGUE_V1),
    ).toEqual({
      company: '',
      hiringFocus: 'other',
      hiringFocusOther: 'Clinical research',
    });
    expect(parseCreateWorkspaceForm(form({ hiringFocus: 'other', hiringFocusOther: '  ' }), CATALOGUE_V1)).toEqual({
      company: '',
      hiringFocus: 'other',
    });
    expect(
      parseCreateWorkspaceForm(form({ hiringFocus: 'sales', hiringFocusOther: 'Clinical research' }), CATALOGUE_V1),
    ).toEqual({
      company: '',
      hiringFocus: 'sales',
    });
  });

  it.each([
    { hiringFocus: 'astrology' },
    { hiringFocus: 'other', hiringFocusOther: 'x'.repeat(201) },
    { hiringFocus: 'sales', company: 'x'.repeat(201) },
  ])('refuses %o', (fields) => {
    expect(parseCreateWorkspaceForm(form(fields), CATALOGUE_V1)).toBeNull();
  });
});

describe('companyFromEmail (AIV-P1-165: pre-filled only from a work email)', () => {
  it.each([
    ['ap@meridian.ae', 'Meridian'],
    ['Omar@Gulf-Talent.COM', 'Gulf-talent'],
    ['ap@example.com', ''],
    ['nadia@gmail.com', ''],
    ['huda@outlook.com', ''],
    ['x@jobs.credalent.example', ''],
    ['not-an-email', ''],
  ])('%s -> "%s"', (email, company) => {
    expect(companyFromEmail(email)).toBe(company);
  });
});

describe('workspaceName (Scenario: A solo recruiter signs up with no company)', () => {
  it('is the company, or the person when there is none', () => {
    expect(workspaceName('Demo Hiring Co', 'Alex Recruiter')).toBe('Demo Hiring Co');
    expect(workspaceName('', 'Nadia Freelance')).toBe('Nadia Freelance');
  });
});
